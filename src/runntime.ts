/**
 * The ruNNtime backend: Reverb-TTS on this machine's GPU through WebGPU, with its weights fetched from Hugging Face.
 */

import {
  createOpfsCache,
  createTextToSpeech,
  createVoiceMaker,
  initRunntime,
  type TextToSpeech,
  type TextToSpeechModel,
  type Voice,
} from 'runntime/zoo';
import tgpu from 'typegpu';

import { estimateSeconds, partition } from './partition';
import { SAMPLE_RATE, type Language, type Preset, type Recording, type Say } from './backend';

const HUB = 'https://huggingface.co/software-mansion';
const REVERB = `${HUB}/Reverb-TTS/resolve/main/model`;
// The Higgs Audio v2 codec as Reverb uses it: the encoder and the acoustic decoder in int8, in one file. The voice
// encoder and the decoder read the same file, so it downloads once.
const CODEC = `${HUB}/higgs-audio-v2-tokenizer-Reverb/resolve/main/combined/safetensors/d8e8/model.safetensors`;

/** The sizes of Reverb you can pick, smallest first. f16 needs a GPU with shader-f16. */
export const SIZES = {
  int4: { label: 'int4 · 191 MB', path: 'runntime/int4', f16Only: false },
  int8: { label: 'int8 · 307 MB', path: 'runntime/int8', f16Only: false },
  fp16: { label: 'fp16 · 595 MB', path: 'safetensors/fp16', f16Only: true },
} as const;
export type Size = keyof typeof SIZES;
export const DEFAULT_SIZE: Size = 'int4';

const model = (size: Size): TextToSpeechModel => ({
  modelPath: `${REVERB}/${SIZES[size].path}/model.safetensors`,
  codecPath: CODEC,
  tokenizerPath: `${REVERB}/tokenizer.json`,
  ...(size === 'fp16' ? { dtype: 'f16' as const } : {}),
});

let tts: TextToSpeech | undefined;
let loaded: Size | undefined;
let cache: Awaited<ReturnType<typeof createOpfsCache>> | undefined;
let f16 = false;

/** ruNNtime on this page's GPU, with a weight cache that keeps downloads between visits: set up once, shared by Reverb
 *  and the transcriber (transcribe.ts). */
export const ready = (async () => {
  const root = await tgpu.init({ device: { optionalFeatures: ['subgroups', 'shader-f16'] } });
  f16 = root.device.features.has('shader-f16');
  initRunntime(root);
  cache = await createOpfsCache('reverb-tts').catch(() => undefined);
  return cache;
})();

let encoder: ReturnType<typeof createVoiceMaker> | undefined;

export const backend = {
  /** The sizes this GPU can run. */
  async sizes(): Promise<Size[]> {
    await ready;
    return (Object.keys(SIZES) as Size[]).filter((s) => f16 || !SIZES[s].f16Only);
  },

  /** Starts loading the voice encoder (once) and keeps it for every voice you make; `progress` follows the first load.
   *  It reads only the codec, so it's the same for every size of Reverb. */
  loadEncoder(progress?: (done: number, total: number) => void) {
    encoder ??= ready.then(() =>
      createVoiceMaker(model(DEFAULT_SIZE), { cache, onProgress: (_name, done, total) => progress?.(done, total) }),
    );
    encoder.catch(() => (encoder = undefined)); // a failed load can be retried
    return encoder;
  },

  /** Loads Reverb at `size`, freeing the size loaded before; `say` reports progress. Aborting `signal` stops the load
   *  (after the step under way) and rejects. */
  async start(size: Size, say: Say, signal?: AbortSignal) {
    await ready;
    if (loaded === size && tts) return;
    tts?.dispose();
    tts = undefined;
    loaded = undefined;
    const next = await createTextToSpeech(model(size), {
      cache,
      signal,
      onProgress: (_name, done, total) =>
        signal?.aborted || say(`Loading Reverb (${size}) onto your GPU… ${Math.round((100 * done) / total)}%`),
    });
    if (signal?.aborted) {
      next.dispose(); // it finished just as a new size was picked
      throw signal.reason;
    }
    tts = next;
    loaded = size;
  },

  /** A preset as it is, or a recording encoded into codec codes. */
  async voice(source: Preset | Recording, say: Say): Promise<Voice> {
    if (source.kind === 'preset') {
      const { codes, frames, transcript, language } = source;
      return { codes: Int32Array.from(codes), frames, transcript, language } satisfies Voice;
    }
    const maker = await backend.loadEncoder(); // usually loaded already, when your_voice.app opened
    say('Encoding your voice…');
    const { audio, transcript, language } = source;
    const voice = await maker.fromRecording(audio, { sampleRate: SAMPLE_RATE, transcript, language });
    return voice;
  },

  /** Speaks `text` in `voice`, in chunks of at most MAX_CHUNK_SECONDS joined into one clip; `seconds` is the time the
   *  model took. */
  async speak(text: string, voice: Voice, language: Language, speed = 1) {
    if (!tts) throw new Error('Reverb is still loading.');
    const start = performance.now();
    // The prompt takes the text's language, so a voice can speak any of the seven, as in the Python package.
    const said = { ...voice, language };
    const seed = Math.floor(Math.random() * 2 ** 31);
    const chunks = partition(text, (chunk) => estimateSeconds(chunk, said, speed));
    const parts: Float32Array[] = [];
    // ponytail: runntime 0.5.0 has no `speed`, so takes come out at the model's own pace; the control page's pace now
    // only sizes the chunks. Bring it back with the patch in patches/ if a filmed take needs it.
    for (const [i, chunk] of chunks.entries()) parts.push(await tts.synthesize(chunk, said, { seed: seed + i }));
    const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => (audio.set(p, at), at + p.length), 0);
    return { audio, seconds: (performance.now() - start) / 1000 };
  },
};
