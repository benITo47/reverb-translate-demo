/**
 * The stage: this page, on the screen being filmed, driven by the control page (control.html) through the dev server.
 * Recording draws the microphone large across the screen; Stop shows the voice being cloned and adds it to "Yours";
 * Play shows a take made earlier (takes/) as if it had just been generated, and draws it large as it plays. New takes
 * are generated here off screen, in the voice main.ts keeps for them, and saved to takes/ by the dev server.
 */

import type { Language } from './backend';
import { detectLanguage } from './language';
import { micLevel, takeLevel } from './liveWave';
import { decode, keepTakeVoice, output, showTake, showVoice, takeVoice, wavBlob } from './main';
import type { Command, Phase, State, TakeInfo, VoiceDraft } from './protocol';
import { backend } from './runntime';
import { createStage, LOOK } from './stage';
import { ASR_RATE, transcribe } from './transcribe';
import { prepareText } from './verbalize';

const RATE = 24_000;

const hot = import.meta.hot!; // the dev server's WebSocket: the showcase runs on `npm run dev` only

const stage = createStage(document.body, false, () => close());

// Chrome plays sound and opens the microphone only after a click on the page, so one click arms the stage.
const arm = document.createElement('button');
arm.type = 'button';
arm.className = 'arm';
arm.textContent = 'Click to arm the showcase';
document.body.append(arm);

let mic: MediaStream | undefined;
const loaded = new Map<string, Promise<{ audio: Float32Array; blob: Blob }>>(); // by file, decoded ahead of Play
let takes: TakeInfo[] = [];
let phase: Phase = 'idle';
let playing: string | undefined;
let open = false; // the player window is up: the next take plays in it, without the intro
let revealed = false; // the player's intro has finished
let startNext: (() => void) | undefined; // the take the intro starts when it finishes
let recorder: MediaRecorder | undefined;
let problem: string | undefined;
const queue: { text: string; after?: string; speed: number }[] = [];
let generating: State['generating'];

const report = () =>
  hot.send('showcase:state', {
    phase,
    armed,
    mic: !!mic,
    playing,
    open,
    voice: takeVoice()?.label ?? 'none yet: the model is loading',
    generating,
    voiceDraft,
    problem,
  } satisfies State);

function show(mode: Phase, heading: string, caption: string) {
  phase = mode;
  stage.show(mode, heading, caption);
  report();
}

function hide() {
  stage.hide();
  phase = 'idle';
  playing = undefined;
  open = false;
  report();
}

/** Closes the player: by its close button, by control, or when Record takes the screen. */
function close() {
  output.audio.pause();
  hide();
}

/** The take ended or was stopped: the player stays open, still, for the next one. */
function rest() {
  if (phase !== 'playing') return;
  stage.rest();
  phase = 'idle';
  playing = undefined;
  report();
}

// The click itself is what unlocks sound, so the button goes either way; without a microphone only Record is off.
let armed = false;
arm.onclick = async () => {
  armed = true;
  arm.remove();
  hot.send('showcase:claim', { armed: true }); // the stage armed last is the one that acts
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    problem = undefined;
  } catch {
    problem = "The stage has no microphone, so Record is off: allow it in the MacBook's address bar, then reload the stage.";
  }
  report();
};

function record() {
  if (!mic || phase !== 'idle' || voiceRecorder) return; // not while the voice for takes is being recorded
  if (open) close(); // Record takes the screen from the player
  const chunks: Blob[] = [];
  const started = performance.now();
  recorder = new MediaRecorder(mic);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    const blob = new Blob(chunks, { type: recorder!.mimeType });
    const seconds = (performance.now() - started) / 1000;
    show('cloning', 'your_voice.app', 'Cloning your voice…');
    setTimeout(() => {
      hide();
      showVoice(URL.createObjectURL(blob), seconds);
    }, LOOK.cloneSeconds * 1000);
  };
  recorder.start(); // from the tap: "voice detected" plays over the start of the recording, not before it
  phase = 'recording';
  report();
  const stream = mic;
  stage.detect(() => {
    show('recording', 'microphone.live', 'Recording');
    stage.draw(micLevel(stream));
  });
}

async function play(file: string) {
  const take = await loaded.get(file);
  const info = takes.find((t) => t.file === file);
  if (!take || !info || phase === 'recording' || phase === 'cloning') return;
  problem = undefined;
  // A link of its own each time: the page's earlier_takes/ list revokes the links of the takes it drops, so a shared one
  // would stop playing after a few plays.
  showTake(info.text, take.audio, URL.createObjectURL(take.blob)); // a take still playing stops here
  playing = file;
  const start = () => {
    if (playing !== file) return; // another take, or Stop, came during the intro
    output.audio.play().catch((err: Error) => {
      if (err.name === 'AbortError') return; // the next take replaced this one before it started
      // Chrome refuses to play before the page has had a click (arm it), and then the take would never end.
      problem = `That take didn't play: ${err.message}`;
      close();
    });
    stage.draw(takeLevel(take.audio, RATE, output.audio), take.audio.length / RATE);
  };
  if (!open) {
    open = true;
    revealed = false;
    startNext = start;
    show('playing', 'take.wav', info.text);
    stage.reveal(() => {
      revealed = true;
      startNext?.();
    });
    return;
  }
  // The player is up: only the caption changes. The take plays at once, or when the intro still running finishes.
  stage.caption(info.text);
  phase = 'playing';
  report();
  if (revealed) start();
  else startNext = start;
}

// Only the end of a take rests the player: changing the take mid-play also fires `pause`, and Stop rests it itself.
output.audio.addEventListener('ended', rest);

/** Generates the queued takes one by one, off screen, and sends each to the dev server, which saves it to takes/. */
async function generate() {
  if (generating) return; // already running: it takes the new ones too
  while (queue.length) {
    const { text, after, speed } = queue.shift()!;
    generating = { text, left: queue.length + 1 };
    report();
    try {
      const chosen = takeVoice();
      if (!chosen) throw new Error('no voice yet: the model is still loading');
      const language = detectLanguage(text, chosen.voice.language as Language);
      const { audio } = await backend.speak(await prepareText(text, language), chosen.voice, language, speed);
      const wav = await base64(wavBlob(audio));
      hot.send('showcase:takes:add', { take: { text, seconds: audio.length / RATE, voice: chosen.label, speed }, wav, after });
    } catch (err) {
      problem = `Generating "${text}" failed: ${err instanceof Error ? err.message : err}`;
    }
  }
  generating = undefined;
  report();
}

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]!);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

// The voice for takes, made off screen from the phone: the stage's microphone (or an uploaded file), up to VOICE_SECONDS
// of it, Whisper's transcript for the phone to fix, then encoded and kept as the voice new takes are made in.
const VOICE_SECONDS = 15; // longer references make worse takes
const MAX_UPLOAD = 30 * 1024 * 1024; // base64 characters: an audio file far longer than a reference needs
let voiceDraft: VoiceDraft | undefined;
let voiceAudio: Float32Array | undefined; // the draft's recording, at Reverb's rate
let voiceRecorder: MediaRecorder | undefined;
let voiceTicker = 0;

async function voiceFrom(blob: Blob) {
  try {
    voiceDraft = { step: 'transcribing', seconds: voiceDraft?.seconds ?? 0 };
    report();
    const audio = (await decode(blob)).slice(0, VOICE_SECONDS * RATE);
    const heard = (await decode(blob, ASR_RATE)).slice(0, VOICE_SECONDS * ASR_RATE);
    if (audio.length < 3 * RATE) throw new Error(`the recording is ${(audio.length / RATE).toFixed(1)} s; it needs at least 3 s`);
    voiceAudio = audio;
    voiceDraft = { step: 'transcribing', seconds: audio.length / RATE };
    report();
    const transcript = await transcribe(heard, 'pl');
    if (!voiceDraft) return; // cancelled meanwhile
    voiceDraft = { step: 'ready', seconds: audio.length / RATE, transcript };
  } catch (err) {
    voiceDraft = undefined;
    voiceAudio = undefined;
    problem = `The voice failed: ${err instanceof Error ? err.message : err}`;
  }
  report();
}

function voiceCommand(command: Extract<Command, { action: `voice:${string}` }>) {
  if (command.action === 'voice:record') {
    if (!mic) return void ((problem = 'The stage has no microphone: allow it, then reload the stage.'), report());
    if (voiceRecorder || phase === 'recording') return;
    const chunks: Blob[] = [];
    const started = performance.now();
    const recorder = (voiceRecorder = new MediaRecorder(mic));
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = () => {
      clearInterval(voiceTicker);
      voiceRecorder = undefined;
      void voiceFrom(new Blob(chunks, { type: recorder.mimeType }));
    };
    recorder.start();
    problem = undefined;
    voiceDraft = { step: 'recording', seconds: 0 };
    voiceTicker = window.setInterval(() => {
      const seconds = (performance.now() - started) / 1000;
      if (seconds >= VOICE_SECONDS) return recorder.stop();
      voiceDraft = { step: 'recording', seconds };
      report();
    }, 500);
    report();
  }
  if (command.action === 'voice:stop' && voiceRecorder?.state === 'recording') voiceRecorder.stop();
  if (command.action === 'voice:upload') {
    if (typeof command.data !== 'string' || !command.data || command.data.length > MAX_UPLOAD) {
      problem = 'That file is empty or too big for a voice.';
      return report();
    }
    problem = undefined;
    const bytes = Uint8Array.from(atob(command.data), (c) => c.charCodeAt(0));
    void voiceFrom(new Blob([bytes]));
  }
  if (command.action === 'voice:save' && voiceDraft?.step === 'ready' && voiceAudio) {
    const audio = voiceAudio;
    const transcript = String(command.transcript ?? '').trim();
    if (!transcript) return void ((problem = 'The transcript is empty: type what the recording says.'), report());
    voiceDraft = { ...voiceDraft, step: 'encoding' };
    report();
    void (async () => {
      try {
        const said = await prepareText(transcript, 'pl'); // as the package does for a reference's transcript
        const made = await backend.voice({ kind: 'recording', audio, transcript: said, language: 'pl' }, () => {});
        keepTakeVoice(made, String(command.name ?? '').trim() || undefined);
        problem = undefined;
      } catch (err) {
        problem = `Encoding the voice failed: ${err instanceof Error ? err.message : err}`;
      }
      voiceDraft = undefined;
      voiceAudio = undefined;
      report();
    })();
  }
  if (command.action === 'voice:cancel') {
    if (voiceRecorder) {
      voiceRecorder.onstop = null;
      voiceRecorder.stop();
      voiceRecorder = undefined;
      clearInterval(voiceTicker);
    }
    voiceDraft = undefined;
    voiceAudio = undefined;
    report();
  }
}

hot.on('showcase:do', (command: Command) => {
  if (command.action.startsWith('voice:')) return voiceCommand(command as Extract<Command, { action: `voice:${string}` }>);
  if (command.action === 'hello') return report();
  if (command.action === 'record') return record();
  if (command.action === 'stop') return recorder?.state === 'recording' && recorder.stop();
  if (command.action === 'play') return void play(command.file);
  if (command.action === 'halt' && phase === 'playing') {
    output.audio.pause();
    rest();
  }
  if (command.action === 'close' && open) close();
  if (command.action === 'generate') {
    const text = command.text.trim();
    if (!text) return;
    // the pace the Space offers, 0.5 to 2; anything else is the voice's own pace
    const speed = typeof command.speed === 'number' && command.speed >= 0.5 && command.speed <= 2 ? command.speed : 1;
    for (let i = 0; i < Math.min(5, Math.max(1, command.count)); i++) queue.push({ text, after: command.after, speed });
    void generate();
  }
});

// The takes, from the dev server: each new one is fetched and decoded at once, so it plays the moment it's asked for.
hot.on('showcase:takes', (list: TakeInfo[]) => {
  takes = list;
  for (const { file } of list) {
    if (loaded.has(file)) continue;
    const take = fetch(`/takes/${file}`)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`${file}: ${r.status}`))))
      .then(async (blob) => ({ audio: await decode(blob), blob }));
    take.catch(() => loaded.delete(file)); // tried again with the next list
    loaded.set(file, take);
  }
});
hot.send('showcase:takes:get');
hot.send('showcase:claim', { armed: false }); // acts only while no armed stage does (vite.config.ts)
