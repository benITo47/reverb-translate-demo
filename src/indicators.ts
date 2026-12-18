/**
 * The indicators gallery (/indicators.html): each stage window on its own, looping, with sliders for the look in
 * stage.ts. A slider changes LOOK on this page only; copy the numbers into stage.ts to keep them.
 */
import type { TakeInfo } from './protocol';
import { takeLevel, type Level } from './liveWave';
import { createStage, LOOK } from './stage';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const DEFAULTS = { ...LOOK };
const RATE = 24_000;

const recording = createStage($('recording'), true);
const cloning = createStage($('cloning'), true);
const playing = createStage($('playing'), true);
const playingShort = createStage($('playing-short'), true);

/** Speech, roughly: syllables about four times a second, in phrases with pauses between, never quite the same. */
function voiceLike(): Level {
  const start = performance.now();
  return {
    read() {
      const t = (performance.now() - start) / 1000;
      const syllable = Math.max(0, Math.sin(t * Math.PI * 2 * 4.2)) ** 1.5;
      const phrase = (Math.sin(t * Math.PI * 2 * 0.3) + 1) / 2 > 0.22 ? 1 : 0.04;
      return (0.1 + 0.5 * Math.random()) * syllable * phrase;
    },
    elapsed: () => (performance.now() - start) / 1000,
  };
}

/** A clock that runs once to `seconds` and stays there, standing in for an audio element playing a take. */
function onceClock(seconds: number) {
  const start = performance.now();
  return {
    get currentTime() {
      return Math.min(seconds, (performance.now() - start) / 1000);
    },
  };
}

let take: { samples: Float32Array; seconds: number } | undefined;
let cloneTimer = 0;
let recordTimer = 0;
const playTimers = new Map<object, number[]>();
const SHORT_SECONDS = 1.2; // the short take: small enough that its wave drifts and fades rather than travels out
const RECORDING_SECONDS = 6; // how long the gallery records before "voice detected" comes again

/** Shows every window again with the current LOOK. */
function run() {
  const record = () =>
    recording.detect(() => {
      recording.show('recording', 'microphone.live', 'Recording');
      recording.draw(voiceLike());
    });
  record();
  clearInterval(recordTimer);
  recordTimer = window.setInterval(record, (LOOK.alertSeconds + RECORDING_SECONDS) * 1000);

  const loop = () => cloning.show('cloning', 'your_voice.app', 'Cloning your voice…');
  loop();
  clearInterval(cloneTimer);
  cloneTimer = window.setInterval(loop, (LOOK.cloneSeconds + 1) * 1000);

  // The players: a take plays once after the intro, then the window rests, and its wave clears away; then again.
  const long = take ? repeat(take.samples, 3) : undefined; // about ten seconds: its wave travels out of view
  const short = take?.samples.slice(0, Math.round(SHORT_SECONDS * RATE)); // its wave drifts a little and fades
  player(playing, 'Cześć! Tak brzmi Reverb, kiedy czyta tekst Twoim głosem.', long);
  player(playingShort, 'Cześć!', short);
}

const repeat = (samples: Float32Array, times: number) => {
  const out = new Float32Array(samples.length * times);
  for (let i = 0; i < times; i++) out.set(samples, i * samples.length);
  return out;
};

/** Plays `samples` (or a simulated voice) in `stage` once, rests it, and starts over after a pause. */
function player(stage: ReturnType<typeof createStage>, caption: string, samples?: Float32Array) {
  for (const t of playTimers.get(stage) ?? []) clearTimeout(t);
  const seconds = samples ? samples.length / RATE : 6;
  const timers: number[] = [];
  playTimers.set(stage, timers);
  stage.show('playing', 'take.wav', caption);
  stage.reveal(() => {
    stage.draw(samples ? takeLevel(samples, RATE, onceClock(seconds)) : voiceLike(), seconds);
    timers.push(window.setTimeout(() => stage.rest(), seconds * 1000));
    timers.push(window.setTimeout(() => player(stage, caption, samples), (seconds + 2.5) * 1000)); // a pause, then again
  });
}

// Sliders
const sliders = {
  bar: 'bar', gain: 'gain', height: 'height', cloneSeconds: 'clone', ripple: 'ripple', shake: 'shake', alertSeconds: 'alert',
  introSeconds: 'intro',
} as const;
function showLook() {
  for (const [key, id] of Object.entries(sliders) as [keyof typeof LOOK, string][]) {
    $<HTMLInputElement>(id).value = String(LOOK[key]);
    $(`${id}-out`).textContent = String(LOOK[key]);
  }
  $('code').textContent = `export const LOOK = {\n${Object.entries(LOOK).map(([k, v]) => `  ${k}: ${v},`).join('\n')}\n};`;
}
for (const [key, id] of Object.entries(sliders) as [keyof typeof LOOK, string][]) {
  $<HTMLInputElement>(id).oninput = (event) => {
    LOOK[key] = Number((event.target as HTMLInputElement).value);
    showLook();
    run();
  };
}
$('reset').onclick = () => {
  Object.assign(LOOK, DEFAULTS);
  showLook();
  run();
};
$('copy').onclick = () => void navigator.clipboard.writeText($('code').textContent!);
$('theme').onclick = () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
};
if (localStorage.getItem('theme')) document.documentElement.dataset.theme = localStorage.getItem('theme')!;

showLook();
run();

// The playing window draws a real take: the first one Reverb made, else the first there is.
(async () => {
  const list: TakeInfo[] = await fetch('/takes/takes.json').then((r) => (r.ok ? r.json() : []), () => []);
  const pick = list.find((t) => !t.voice.includes('placeholder')) ?? list[0];
  if (!pick) return;
  const bytes = await fetch(`/takes/${pick.file}`).then((r) => r.arrayBuffer());
  const decoded = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
  take = { samples: decoded.getChannelData(0), seconds: decoded.duration };
  $('take-name').textContent = `“${pick.text}”`;
  run();
})().catch(() => {});
