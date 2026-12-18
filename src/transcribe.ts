/**
 * Transcribes your reference recording, so you don't have to type what it says: Reverb clones from the recording and its
 * exact transcript. Whisper small on ruNNtime, on the same GPU device as Reverb, downloaded the first time someone opens
 * their own voice (the f16 file, 484 MB, then cached): it matches the original Whisper's transcripts exactly, where the
 * int8 file (298 MB) differs on about 1 clip in 8.
 */

import { createSpeechToText, models, type SpeechToText } from 'runntime/zoo';

import type { Language } from './backend';
import { ready } from './runntime';

export const ASR_RATE = 16_000; // Whisper hears 16 kHz audio

let loading: Promise<SpeechToText> | undefined;

/** Bytes loaded so far and in all, as a download goes. */
export type Progress = (done: number, total: number) => void;

/** Starts loading Whisper (once); `progress` follows the first load. */
export function loadTranscriber(progress?: Progress): Promise<SpeechToText> {
  loading ??= (async () => {
    const cache = await ready;
    return createSpeechToText(models.speechToText.WHISPER.SMALL.F16, {
      cache,
      onProgress: (_name, done, total) => progress?.(done, total),
    });
  })();
  loading.catch(() => (loading = undefined)); // a failed load can be retried
  return loading;
}

/** What the recording (mono, ASR_RATE) says, as Whisper hears it in `language`. */
export async function transcribe(audio: Float32Array, language: Language): Promise<string> {
  const stt = await loadTranscriber();
  return (await stt.transcribe(audio, { language })).trim();
}
