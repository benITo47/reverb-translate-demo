/**
 * The Product Fest page (/translate.html): a visitor says a sentence, and the laptop says it back in the six other
 * languages, one after another, in the visitor's own voice. The one recording is both what gets translated and the
 * voice that speaks it: Whisper small hears it, versorMT-EU10 translates it, Reverb clones the voice and speaks. All
 * of it runs on this machine's GPU through ruNNtime.
 *
 * The page talks in the visitor's language (translateCopy.ts). Keys for the crew: Space records and stops, 1-7 play a
 * language, N forgets the visitor's voice. A click on the transcript fixes what Whisper misheard; Enter re-runs it.
 * Nothing is saved: the voice lives in this page's memory until N or a reload.
 */

import logoSvg from './assets/logo_layered.svg?raw';
import { createTranslation, models, type Translation, type Voice } from 'runntime/zoo';

import { backdrop } from './backdrop';
import type { Language } from './backend';
import { micLevel, takeLevel, wave, type Stopper } from './liveWave';
import { backend, ready } from './runntime';
import { ASR_RATE, loadTranscriber, transcribe } from './transcribe';
import { COPY, GREETINGS, languageName } from './translateCopy';
import { prepareText, preload } from './verbalize';

const RATE = 24_000;
const MIN_S = 2; // shorter clips clone poorly
const MAX_S = 12; // the recording stops by itself here
const QUIET = 0.004; // a recording's loudness below which nobody spoke into the microphone
const GAP_MS = 700; // between one language and the next in the tour

const LANGS: { id: Language; flag: string }[] = [
  { id: 'pl', flag: '🇵🇱' },
  { id: 'en', flag: '🇬🇧' },
  { id: 'de', flag: '🇩🇪' },
  { id: 'fr', flag: '🇫🇷' },
  { id: 'es', flag: '🇪🇸' },
  { id: 'it', flag: '🇮🇹' },
  { id: 'pt', flag: '🇵🇹' },
];
const flag = (id: Language) => LANGS.find((l) => l.id === id)!.flag;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const heardEl = $('heard');
const saidEl = $('said');
const micSelect = $<HTMLSelectElement>('mic');

backdrop();
$('brand-logo').innerHTML = logoSvg;
$('speaker-logo').innerHTML = logoSvg;

let from: Language = 'pl';
const copy = () => COPY[from];
type State = 'loading' | 'idle' | 'recording' | 'result';
const setState = (s: State) => (document.body.dataset.state = s);
const state = () => document.body.dataset.state as State;

// ---- words on the page, in the visitor's language ----

function drawCopy() {
  const c = copy();
  document.documentElement.lang = from;
  $('hint').innerHTML = c.hint.replace(/(spację|space|Leertaste|espace|espacio|spazio|espaço)/i, '<kbd class="key">$1</kbd>');
  $('rec-text').textContent = c.listening;
  $('heard-tag').textContent = `${flag(from)} ${c.original}`;
  heardEl.title = c.edit;
  $('tour-title').textContent = c.tour;
  $('from-tag').textContent = c.myLanguage;
  micSelect.title = micSelect.ariaLabel = c.mic;
  $('next').textContent = `✕ ${c.next} (N)`;
  for (const [id, key] of [['n-asr', 'asr'], ['n-mt', 'mt'], ['n-tts', 'tts']] as const)
    $(id).querySelector('span')!.textContent = c[key];
  $('from').replaceChildren(
    ...LANGS.map((l) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${l.flag} ${l.id.toUpperCase()}`;
      b.title = languageName(l.id, l.id);
      b.setAttribute('aria-checked', String(l.id === from));
      b.onclick = () => pickFrom(l.id);
      return b;
    }),
  );
  drawTour();
}

function pickFrom(id: Language) {
  if (state() === 'recording') return;
  from = id;
  if (state() === 'result') nextPerson(false);
  drawCopy();
}

let statusTimer = 0;
function status(text: string, ms = 3500) {
  const el = $('status');
  el.textContent = text;
  el.classList.toggle('show', !!text);
  clearTimeout(statusTimer);
  if (text) statusTimer = window.setTimeout(() => el.classList.remove('show'), ms);
}

// ---- the attract screen: the greeting types itself out in every language ----

(async function greet() {
  let i = 0;
  const el = $('hello-text');
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  for (;;) {
    const text = GREETINGS[LANGS[i++ % LANGS.length]!.id];
    for (let n = 1; n <= text.length; n++) {
      el.textContent = text.slice(0, n);
      await wait(70);
    }
    await wait(1800);
    for (let n = text.length; n >= 0; n--) {
      el.textContent = text.slice(0, n);
      await wait(28);
    }
    await wait(250);
  }
})();

// ---- the pipeline: which model is working, and for how long ----

type Node = 'asr' | 'mt' | 'tts';
const started: Partial<Record<Node, number>> = {};
const fmt = (ms: number) => `${(ms / 1000).toFixed(2).replace('.', from === 'en' ? '.' : ',')} s`;

function begin(node: Node) {
  started[node] = performance.now();
  $(`n-${node}`).classList.add('active');
}
function end(node: Node): number {
  const ms = performance.now() - (started[node] ?? performance.now());
  delete started[node];
  const el = $(`n-${node}`);
  el.classList.remove('active');
  el.querySelector('i')!.textContent = fmt(ms);
  return ms;
}
function resetPipeline() {
  for (const node of ['asr', 'mt', 'tts'] as const) {
    delete started[node];
    $(`n-${node}`).classList.remove('active');
    $(`n-${node}`).querySelector('i')!.textContent = '–';
  }
}
(function tick() {
  for (const [node, t] of Object.entries(started)) $(`n-${node}`).querySelector('i')!.textContent = fmt(performance.now() - t);
  requestAnimationFrame(tick);
})();

// ---- the microphone ----

let mic: MediaStream | undefined;
let recorder: MediaRecorder | undefined;
let recWave: Stopper | undefined;
let stopTimer = 0;

async function openMic() {
  mic?.getTracks().forEach((t) => t.stop());
  const deviceId = micSelect.value || undefined;
  // No processing: the clone should hear the voice as it is, not the browser's noise suppression.
  mic = await navigator.mediaDevices.getUserMedia({
    audio: { deviceId, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
  const current = mic.getAudioTracks()[0]?.getSettings().deviceId;
  micSelect.replaceChildren(...inputs.map((d) => new Option(d.label || 'mic', d.deviceId, false, d.deviceId === current)));
}
micSelect.onchange = () => void openMic().catch((e) => status(String(e.message)));
// The list before the microphone opens: names show once the page has had the permission, as at the stand after the
// first visitor; until then, one entry for the default microphone.
void navigator.mediaDevices.enumerateDevices().then((devices) => {
  if (mic) return;
  const inputs = devices.filter((d) => d.kind === 'audioinput' && d.label);
  micSelect.replaceChildren(...(inputs.length ? inputs.map((d) => new Option(d.label, d.deviceId)) : [new Option('🎙', '')]));
});

async function decode(blob: Blob, rate: number): Promise<Float32Array> {
  const decoded = await new OfflineAudioContext(1, 1, rate).decodeAudioData(await blob.arrayBuffer());
  const mix = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const source = mix.createBufferSource();
  source.buffer = decoded;
  source.connect(mix.destination);
  source.start();
  return (await mix.startRendering()).getChannelData(0);
}

function rms(audio: Float32Array): number {
  let energy = 0;
  for (let i = 0; i < audio.length; i++) energy += audio[i]! * audio[i]!;
  return Math.sqrt(energy / Math.max(1, audio.length));
}

/** Whisper's placeholders for non-speech ("[BLANK_AUDIO]", "(music)") out. On silence or noise Whisper also loops one
 *  phrase ("że jest to, że jest to, …"), so a transcript whose words are mostly repeats counts as nothing said. */
function clean(text: string): string {
  const stripped = text.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim();
  const words = stripped.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length > 12 && new Set(words).size < words.length / 4) return '';
  return words.length ? stripped : '';
}

async function record() {
  if (recorder) return recorder.stop();
  if (!loaded) return;
  if (!mic) await openMic();
  nextPerson(false);
  const chunks: Blob[] = [];
  const startedAt = performance.now();
  recorder = new MediaRecorder(mic!);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    clearTimeout(stopTimer);
    recWave?.();
    const type = recorder!.mimeType;
    recorder = undefined;
    void finish(new Blob(chunks, { type }), (performance.now() - startedAt) / 1000);
  };
  recorder.start();
  stopTimer = window.setTimeout(() => recorder?.stop(), MAX_S * 1000);
  setState('recording');
  recWave = wave(micLevel(mic!), $<HTMLCanvasElement>('rec-wave'), $('rec-time'), { limit: MAX_S, bar: 4, gain: 1.6 });
}

// ---- one visitor: what they said, their voice, and their sentence in every other language ----

interface Take {
  lang: Language;
  state: 'wait' | 'gen' | 'ready' | 'playing' | 'played';
  text?: string;
  audio?: Float32Array;
}

let run = 0; // each visitor (and each corrected transcript) counts up, so the work for the one before stops
let heard = '';
let recording24: Float32Array | undefined; // kept so a corrected transcript can clone the voice again
let voice: Promise<Voice> | undefined;
let tour: Take[] = [];
let autoplay = true; // the tour plays itself until the crew picks a language
let wanted: Language | undefined; // picked before it was ready: plays as soon as it is

async function finish(blob: Blob, seconds: number) {
  if (seconds < MIN_S) return back(copy().tooShort);
  const mine = ++run;
  const [audio24, audio16] = await Promise.all([decode(blob, RATE), decode(blob, ASR_RATE)]);
  if (rms(audio16) < QUIET) return back(copy().nothing);
  setState('result');
  heardEl.textContent = '…';
  saidEl.textContent = '';
  resetPipeline();
  begin('asr');
  const text = clean(await transcribe(audio16, from));
  end('asr');
  if (mine !== run) return;
  if (!text) return back(copy().nothing);
  recording24 = audio24;
  void typeOut(heardEl, text);
  start(text, mine);
}

/** Back to the attract screen with a message. */
function back(message: string) {
  setState('idle');
  status(message);
}

/** Starts the tour for `text`: clones the voice and makes every other language, the first one first. */
function start(text: string, mine: number) {
  heard = text;
  voice = backend.voice({ kind: 'recording', audio: recording24!, transcript: text, language: from }, () => {});
  voice.catch(() => {});
  autoplay = true;
  wanted = undefined;
  const others = LANGS.map((l) => l.id).filter((l) => l !== from);
  const first: Language = from === 'en' ? 'pl' : 'en';
  tour = [first, ...others.filter((l) => l !== first)].map((lang) => ({ lang, state: 'wait' as const }));
  drawTour();
  void produce(mine);
}

async function produce(mine: number) {
  for (const take of tour) {
    if (mine !== run || !translator) return;
    take.state = 'gen';
    drawTour();
    try {
      begin('mt');
      take.text = await translator.translate(heard, { from, to: take.lang });
      end('mt');
      if (mine !== run) return;
      drawTour();
      const made = await voice!;
      begin('tts');
      const { audio } = await backend.speak(await prepareText(take.text, take.lang), made, take.lang);
      end('tts');
      if (mine !== run) return;
      take.audio = audio;
      take.state = 'ready';
      drawTour();
      kick();
    } catch (e) {
      if (mine !== run) return;
      resetPipeline();
      status(e instanceof Error ? e.message : String(e), 8000);
      return;
    }
  }
}

function drawTour() {
  $('tour').replaceChildren(
    ...tour.map((take) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      card.dataset.state = take.state;
      const key = LANGS.findIndex((l) => l.id === take.lang) + 1;
      card.innerHTML = `<span class="bar"><span class="name">${flag(take.lang)} ${languageName(take.lang, from)} · ${key}</span></span>
        <p></p><span class="state"><b></b></span>`;
      card.querySelector('p')!.textContent = take.text ?? '';
      card.onclick = () => choose(take.lang);
      return card;
    }),
  );
}

/** The crew picked a language: it plays now, or as soon as it's made, and the tour stops playing by itself. */
function choose(lang: Language) {
  const take = tour.find((t) => t.lang === lang);
  if (!take) return;
  autoplay = false;
  if (take.audio) void play(take);
  else wanted = lang;
}

// ---- playing: the sentence decodes into the language, then lights up word by word as the voice says it ----

let ctx: AudioContext | undefined;
let source: AudioBufferSourceNode | undefined;
let playWave: Stopper | undefined;
let playing: Take | undefined;
let karaoke = 0;
let nextTimer = 0;

function kick() {
  if (playing) return;
  if (wanted) {
    const take = tour.find((t) => t.lang === wanted && t.audio);
    if (take) {
      wanted = undefined;
      void play(take);
      return;
    }
  }
  if (!autoplay) return;
  const next = tour.find((t) => t.state === 'ready');
  if (next) void play(next);
}

function stopPlaying() {
  clearTimeout(nextTimer);
  cancelAnimationFrame(karaoke);
  if (source) {
    source.onended = null;
    try {
      source.stop();
    } catch {}
  }
  source = undefined;
  playWave?.();
  playWave = undefined;
  if (playing) playing.state = 'played';
  playing = undefined;
  still();
}

// Reverb speaks at about -30 dBFS RMS, some 14 dB under YouTube: each take is raised to TARGET_RMS, and a limiter keeps
// the raised peaks from clipping.
const TARGET_RMS = 0.16; // about -16 dBFS
const MAX_GAIN = 10;
let limiter: DynamicsCompressorNode | undefined;
function loud(audio: AudioContext, samples: Float32Array): AudioNode {
  if (!limiter) {
    limiter = audio.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.1;
    limiter.connect(audio.destination);
  }
  let sum = 0;
  for (const x of samples) sum += x * x;
  const rms = Math.sqrt(sum / Math.max(1, samples.length));
  const gain = audio.createGain();
  gain.gain.value = Math.min(MAX_GAIN, TARGET_RMS / Math.max(rms, 1e-4));
  gain.connect(limiter);
  return gain;
}

async function play(take: Take) {
  stopPlaying();
  playing = take;
  take.state = 'playing';
  drawTour();
  await scramble(take.text!, flag(take.lang));
  if (playing !== take) return;
  ctx ??= new AudioContext();
  const audio = take.audio!;
  const buffer = ctx.createBuffer(1, audio.length, RATE);
  buffer.copyToChannel(audio as Float32Array<ArrayBuffer>, 0);
  const node = (source = ctx.createBufferSource());
  node.buffer = buffer;
  node.connect(loud(ctx, audio));
  const t0 = ctx.currentTime;
  const clock = { get currentTime() { return ctx!.currentTime - t0; } };
  node.onended = () => {
    if (source !== node) return;
    playWave?.finish();
    playWave = undefined;
    cancelAnimationFrame(karaoke);
    saidEl.querySelectorAll('.w').forEach((w) => {
      w.classList.remove('now');
      w.classList.add('on');
    });
    take.state = 'played';
    playing = undefined;
    source = undefined;
    still();
    drawTour();
    nextTimer = window.setTimeout(kick, GAP_MS);
  };
  node.start();
  playWave = wave(takeLevel(audio, RATE, clock), $<HTMLCanvasElement>('play-wave'), $('play-time'), {
    bar: 3,
    gain: 1.2,
    direction: 'out',
    onBar: light,
  });
  follow(audio, clock);
}

/** The sentence settles out of random letters, left to right, then sits as words for the karaoke. */
function scramble(text: string, mark: string): Promise<void> {
  const glyphs = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzĄĘŁŃÓŚŻŹäöüßéèçñ0123456789#%&*+=<>';
  const ms = 650;
  const startAt = performance.now();
  saidEl.classList.add('scrambling');
  return new Promise((resolve) => {
    const step = () => {
      const t = Math.min(1, (performance.now() - startAt) / ms);
      const settled = Math.floor(t * text.length);
      let out = text.slice(0, settled);
      for (let i = settled; i < text.length; i++) out += text[i] === ' ' ? ' ' : glyphs[(Math.random() * glyphs.length) | 0];
      saidEl.textContent = `${mark} ${out}`;
      if (t < 1) {
        requestAnimationFrame(step);
        return;
      }
      saidEl.classList.remove('scrambling');
      saidEl.innerHTML = `<span class="flag">${mark}</span>`;
      for (const part of text.split(/(\s+)/)) {
        if (/^\s+$/.test(part)) saidEl.append(part);
        else if (part) {
          const w = document.createElement('span');
          w.className = 'w';
          w.textContent = part;
          saidEl.append(w);
        }
      }
      resolve();
    };
    requestAnimationFrame(step);
  });
}

/** Lights each word while the voice says it. The words share the speech between them by their length, longer after a
 *  comma or full stop: close enough to read along. */
// ponytail: estimated word timings, not aligned ones; Whisper's word timestamps on the take if the drift shows.
function follow(audio: Float32Array, clock: { currentTime: number }) {
  const words = [...saidEl.querySelectorAll<HTMLElement>('.w')];
  const loud = (i: number) => Math.abs(audio[i]!) > 0.02;
  let a = 0;
  let b = audio.length - 1;
  while (a < b && !loud(a)) a++;
  while (b > a && !loud(b)) b--;
  const weights = words.map((w) => (w.textContent ?? '').length + 2 + (/[,.;:!?]$/.test(w.textContent ?? '') ? 4 : 0));
  const total = weights.reduce((s, w) => s + w, 0);
  const ends: number[] = [];
  weights.reduce((sum, w) => (ends.push((a + ((sum + w) / total) * (b - a)) / RATE), sum + w), 0);
  const step = () => {
    const t = clock.currentTime;
    words.forEach((w, i) => {
      const begun = t >= (i ? ends[i - 1]! : a / RATE);
      w.classList.toggle('now', begun && t < ends[i]!);
      w.classList.toggle('on', t >= ends[i]!);
    });
    karaoke = requestAnimationFrame(step);
  };
  karaoke = requestAnimationFrame(step);
}

// The speaker in the logo shakes and its arcs light with the voice, as on the showcase's stage.
const arcs = [1, 2, 3].map((k) => $('speaker-logo').querySelector<SVGGElement>(`.logo-arc${k}`)!);
const speaker = $('speaker-logo').querySelector<SVGGElement>('.logo-speaker')!;
let recent: number[] = [];
function light(peak: number) {
  const jolt = () => Math.round((Math.random() * 2 - 1) * peak * 2);
  speaker.setAttribute('transform', `translate(${jolt()} ${jolt()})`);
  recent = [peak, ...recent].slice(0, 7);
  arcs.forEach((arc, i) => (arc.style.opacity = String(0.12 + 0.88 * Math.min(1, (recent[i * 2] ?? 0) * 1.25))));
}
function still() {
  recent = [];
  for (const arc of arcs) arc.style.opacity = '0.12';
  speaker.removeAttribute('transform');
}
still();

/** Types `text` into `el`, a few letters a frame. */
function typeOut(el: HTMLElement, text: string): Promise<void> {
  let n = 0;
  return new Promise((resolve) => {
    const step = () => {
      n = Math.min(text.length, n + 2);
      el.textContent = text.slice(0, n);
      if (n < text.length) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

// ---- the crew's controls ----

/** Forgets the visitor: their voice, their recording, their tour. */
function nextPerson(announce = true) {
  if (recorder) return;
  run++;
  stopPlaying();
  heard = '';
  voice = undefined;
  recording24 = undefined;
  tour = [];
  heardEl.textContent = saidEl.textContent = '';
  resetPipeline();
  drawTour();
  if (state() !== 'loading') setState('idle');
  if (announce) status(copy().deleted);
}

// The transcript is editable: Enter translates the fixed text and clones the voice again from it, since Reverb clones
// best from the recording's exact words.
heardEl.contentEditable = 'plaintext-only';
heardEl.spellcheck = false;
heardEl.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    heardEl.textContent = heard;
    heardEl.blur();
  }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  heardEl.blur();
  const fixed = (heardEl.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!fixed || fixed === heard || !recording24) return;
  stopPlaying();
  start(fixed, ++run);
});

$('next').onclick = () => nextPerson();
document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLSelectElement || (e.target as HTMLElement).isContentEditable || e.repeat) return;
  if (e.code === 'Space') {
    e.preventDefault();
    void record().catch((err) => back(String(err.message)));
  } else if (e.key.toLowerCase() === 'n') nextPerson();
  else if (/^[1-7]$/.test(e.key)) choose(LANGS[Number(e.key) - 1]!.id);
});

drawCopy();

// Rehearsal and tests without a microphone: in `npm run dev`, __feed(url) runs a recording file through the demo.
if (import.meta.env.DEV) {
  (window as any).__feed = async (url: string) => {
    nextPerson(false);
    const blob = await (await fetch(url)).blob();
    await finish(blob, (await decode(blob, RATE)).length / RATE);
  };
}

// ---- loading: everything at once, from the cache after the first visit ----

let translator: Translation | undefined;
let loaded = false;
(async () => {
  const cache = await ready;
  const sizes = await backend.sizes();
  const size = sizes[sizes.length - 1]!; // the best this GPU runs
  const progress: Record<string, [number, number]> = {};
  const show = () => {
    const [done, total] = Object.values(progress).reduce(([d, t], [a, b]) => [d + a, t + b], [0, 0]);
    const pct = total ? Math.round((100 * done) / total) : 0;
    $('progress').querySelector('b')!.style.width = `${pct}%`;
    $('progress-text').textContent = `${copy().loading} · ${pct}%`;
  };
  const track = (name: string) => (done: number, total: number) => {
    progress[name] = [done, total];
    show();
  };
  show();
  await Promise.all([
    backend.start(size, () => {}),
    backend.loadEncoder(track('encoder')),
    loadTranscriber(track('whisper')),
    createTranslation(models.translation.VERSORMT.EU10.DEFAULT, {
      cache,
      onProgress: (_name, done, total) => track('versormt')(done, total),
    }).then((t) => (translator = t)),
    ...LANGS.map((l) => preload(l.id)),
  ]);
  loaded = true;
  setState('idle');
})().catch((e) => status(`${e instanceof Error ? e.message : String(e)} · Chrome + WebGPU`, 60_000));
