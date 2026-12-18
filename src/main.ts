/**
 * Reverb-TTS demo page: pick a preset voice or clone your own, then speak text in it.
 * The model runs on this machine's GPU through ruNNtime (WebGPU).
 */

import type { Voice } from 'runntime/zoo';

import { backdrop } from './backdrop';
import { clickBursts } from './clickBurst';
import { SAMPLE_RATE, type Language, type Preset } from './backend';
import { liveWave } from './liveWave';
import { DOWNLOAD, player } from './player';
import { backend, DEFAULT_SIZE, SIZES, type Size } from './runntime';
import { ASR_RATE, loadTranscriber, transcribe, type Progress } from './transcribe';
import { detectLanguage } from './language';
import { prepareText, preload } from './verbalize';

const LANGUAGES: Record<Language, string> = {
  en: 'English',
  de: 'German',
  fr: 'French',
  es: 'Spanish',
  it: 'Italian',
  pl: 'Polish',
  pt: 'Portuguese',
};
// Preset voices, named <language>_<gender>_<style>[_<n>]: the files in public/voices/, the same ones the package uses.
const PRESETS = [
  'en_female_narrator', 'en_female_whisper', 'en_male_angry', 'en_male_narrator_1', 'en_male_narrator_2',
  'de_female_standard', 'de_male_standard',
  'fr_female_standard', 'fr_male_standard',
  'es_male_standard_1', 'es_male_standard_2',
  'it_male_expressive', 'it_male_standard',
  'pl_male_standard',
  'pt_female_standard', 'pt_male_standard',
];
// The text box's first sentence in each language; picking a voice swaps it while it's untouched.
const SAMPLES: Record<Language, string> = {
  en: "Hello! I'm Reverb. Give me ten seconds of your voice, and I'll read anything you like.",
  de: 'Hallo! Ich bin Reverb. Gib mir zehn Sekunden deiner Stimme, und ich lese dir alles vor, was du möchtest.',
  fr: 'Bonjour ! Je suis Reverb. Donne-moi dix secondes de ta voix, et je lirai tout ce que tu veux.',
  es: 'Hola, soy Reverb. Dame diez segundos de tu voz y leeré lo que quieras.',
  it: 'Ciao! Sono Reverb. Dammi dieci secondi della tua voce e leggerò tutto quello che vuoi.',
  pl: 'Cześć! Jestem Reverb. Daj mi dziesięć sekund swojego głosu, a przeczytam wszystko, co zechcesz.',
  pt: 'Olá! Eu sou o Reverb. Dê-me dez segundos da sua voz e eu leio o que você quiser.',
};
const SUN =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7 0h2v3H7zM7 13h2v3H7zM0 7h3v2H0zM13 7h3v2h-3zM8 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8z"/></svg>';
const MOON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 1a7 7 0 1 0 5 11.5A6 6 0 0 1 10 1z"/></svg>';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>('status');
const speak = $<HTMLButtonElement>('speak');
const textBox = $<HTMLTextAreaElement>('text');
let voiceLanguage: Language = 'en'; // the voice's language: what a text too short to tell is read as
const yourVoice = $<HTMLButtonElement>('your-voice');
const own = $<HTMLElement>('own');
const output = player($('output'), { download: 'reverb.wav' });
const reference = player($('reference'));

const alertBox = $<HTMLElement>('alert');
let alertTimer = 0;

/** Reports progress in take.wav's status line; an error pops up in error.app at the top instead, where you'll see it.
 *  A `lasting` error (the page can't run at all) stays until you close it. */
function say(message: string, tone: 'info' | 'error' = 'info', lasting = false) {
  status.textContent = tone === 'error' ? '' : message;
  if (tone !== 'error') return;
  $('alert-text').textContent = message;
  alertBox.hidden = false;
  alertBox.classList.remove('arrive');
  void alertBox.offsetWidth; // restart the slide for a new error
  alertBox.classList.add('arrive');
  clearTimeout(alertTimer);
  if (!lasting) alertTimer = setTimeout(() => (alertBox.hidden = true), 8000);
}
$<HTMLButtonElement>('close-alert').onclick = () => (alertBox.hidden = true);

function explain(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && err.code === 'UNSUPPORTED_DEVICE') {
    return 'This browser has no WebGPU. Try Chrome or Edge on a desktop.';
  }
  const message = err instanceof Error ? err.message : String(err);
  return message.replace(/^\w+: /, ''); // ruNNtime names the function first ("fromRecording: …")
}

// Light or dark: the system's choice until the switch picks one, which is remembered.
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const themeButton = $<HTMLButtonElement>('theme');

function applyTheme(theme: string | null) {
  if (theme) document.documentElement.dataset.theme = theme;
  const dark = theme ? theme === 'dark' : systemDark.matches;
  themeButton.innerHTML = dark ? `${SUN} Light` : `${MOON} Dark`;
  themeButton.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  document.dispatchEvent(new Event('themechange'));
}

themeButton.onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' || (!localStorage.getItem('theme') && systemDark.matches)
    ? 'light'
    : 'dark';
  localStorage.setItem('theme', next);
  applyTheme(next);
};
systemDark.addEventListener('change', () => applyTheme(localStorage.getItem('theme')));
applyTheme(localStorage.getItem('theme'));

$<HTMLSelectElement>('reference-language').append(...Object.entries(LANGUAGES).map(([code, name]) => new Option(name, code)));
// the text's language is read from the text itself (language.ts); its rules load as you type, so speaking never waits
textBox.addEventListener('input', () => void preload(detectLanguage(textBox.value, voiceLanguage)).catch(() => {}));
void preload('en').catch(() => {});

// Voices: a column of languages, then that language's presets. Presets are ready-encoded codec codes.
let voice: Voice | undefined;
let voiceLabel = ''; // the voice in use, as a take's label names it
const capital = (word: string) => word[0]!.toUpperCase() + word.slice(1);

/** Loads a preset as the voice in use; what a click on it does, besides closing your_voice.app. */
const usePreset = new Map<HTMLButtonElement, () => Promise<void>>();

const presetButtons = PRESETS.map((name) => {
  const [language, gender, style, n] = name.split('_') as [Language, string, string, string?];
  const button = document.createElement('button');
  button.type = 'button';
  button.role = 'radio';
  button.dataset.language = language;
  button.textContent = `${capital(gender)} · ${style}${n ? ` ${n}` : ''}`;
  usePreset.set(button, async () => {
    const data = await (await fetch(`/voices/${name}.json`)).json();
    const preset: Preset = { kind: 'preset', name, ...data };
    voice = await backend.voice(preset, say);
    followLanguage(language);
    voiceLabel = `${LANGUAGES[language]} · ${button.textContent}`;
    presetVoice = { voice, label: voiceLabel };
    choose(button, `Voice: ${LANGUAGES[language]}, ${button.textContent!.toLowerCase()}.`);
  });
  button.onclick = () => {
    showOwn(false); // back to the presets: the your-voice window closes
    void usePreset.get(button)!();
  };
  $('presets').append(button);
  return button;
});

const languageButtons = (Object.keys(LANGUAGES) as Language[]).map((language) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.role = 'radio';
  button.dataset.language = language;
  button.textContent = LANGUAGES[language];
  button.onclick = () => {
    showVoices(language);
    presetButtons.find((b) => b.dataset.language === language)!.click(); // a language picks its first voice
  };
  $('voice-languages').append(button);
  return button;
});

/** Shows one language's voices, or 'yours': the voices you made this visit. */
function showVoices(language: Language | 'yours') {
  for (const b of [yourVoice, ...languageButtons]) b.setAttribute('aria-checked', String(b.dataset.language === language));
  for (const b of $('presets').children as HTMLCollectionOf<HTMLElement>) {
    if (b.dataset.language) b.hidden = b.dataset.language !== language; // the column's label stays
  }
}

/** Marks `button` as the voice in use, among the presets and your own voices. */
function choose(button: HTMLButtonElement, message: string) {
  for (const b of $('presets').querySelectorAll('[role=radio]')) b.setAttribute('aria-checked', String(b === button));
  say(message);
}

/** Speaks in the voice's language, and swaps the sample sentence if it's still a sample. */
function followLanguage(language: Language) {
  if (Object.values(SAMPLES).includes(textBox.value)) textBox.value = SAMPLES[language];
  voiceLanguage = language;
  void preload(language).catch(() => {});
}

// Your own voices: "Yours" in the languages, your_voice.app to make one.
yourVoice.onclick = () => {
  showVoices('yours');
  const first = $('presets').querySelector<HTMLButtonElement>('.own-voice [role=radio]');
  if (first) first.click(); // like a language: picks your first voice
  else openOwn(); // nothing made yet: straight to making one
};
$<HTMLButtonElement>('new-voice').onclick = openOwn;

// What your_voice.app is waiting for, shown inside it with a meter: a download, or the step under way.
const share = [0, 0]; // how much of the transcriber [0] and the voice encoder [1] has loaded, 0 to 1
let busy: '' | 'transcribing' | 'encoding' = '';

function showOwnStatus() {
  const [heard, encoder] = share as [number, number];
  const percent = (f: number) => `${Math.round(100 * f)}%`;
  let text = '';
  let fill: number | undefined; // undefined: no known end, so the meter sweeps
  if (busy === 'transcribing' && heard < 1) [text, fill] = [`Loading the transcriber… ${percent(heard)}, then it transcribes your recording.`, heard];
  else if (busy === 'encoding' && encoder < 1) [text, fill] = [`Loading the voice encoder… ${percent(encoder)}, then it encodes your voice.`, encoder];
  else if (busy === 'transcribing') text = 'Transcribing your recording…';
  else if (busy === 'encoding') text = 'Encoding your voice…';
  else if (heard < 1 || encoder < 1) [text, fill] = [`Loading the transcriber and the voice encoder… ${percent((heard + encoder) / 2)}`, (heard + encoder) / 2];
  $('own-status').hidden = !text;
  $('own-status-text').textContent = text;
  const meter = $('own-meter');
  meter.classList.toggle('busy', fill === undefined);
  meter.style.width = fill === undefined ? '' : `${100 * fill}%`;
}

function setBusy(step: typeof busy) {
  busy = step;
  showOwnStatus();
}

let toolsLoading: Promise<unknown> | undefined;

function openOwn() {
  showOwn(true);
  loadTools();
}

/** Loads Whisper and the voice encoder, once: the showcase starts it with the page, so both are ready before anyone
 *  records. */
function loadTools() {
  if (toolsLoading) return;
  const follow = (i: number): Progress => (done, total) => {
    share[i] = Math.max(share[i]!, total ? done / total : 0); // never runs backwards
    showOwnStatus();
  };
  const loaded = (i: number) => () => {
    share[i] = 1;
    showOwnStatus();
  };
  showOwnStatus();
  toolsLoading = Promise.all([
    loadTranscriber(follow(0)).then(loaded(0)),
    backend.loadEncoder(follow(1)).then(loaded(1)),
  ]).catch((err) => {
    toolsLoading = undefined; // opening the window again retries
    share.fill(0);
    $('own-status').hidden = true;
    say(explain(err), 'error');
  });
}

$<HTMLButtonElement>('close-own').onclick = () => showOwn(false);

const still = matchMedia('(prefers-reduced-motion: reduce)');
let shade: Animation | undefined;

// your_voice.app floats over the dimmed desk, so opening it moves nothing; a click on the dimmed desk or Escape closes it.
const scrim = document.createElement('div');
scrim.className = 'scrim';
scrim.hidden = true;
scrim.onclick = () => showOwn(false);
document.body.append(scrim);
document.addEventListener('keydown', (event) => event.key === 'Escape' && !own.hidden && showOwn(false));

/** Opens or closes your_voice.app: it rises into place as the desk dims, and sinks away as it clears. */
function showOwn(open: boolean) {
  if (open === !own.hidden && !shade) return;
  shade?.cancel();
  own.hidden = scrim.hidden = false;
  const done = () => {
    own.hidden = scrim.hidden = !open;
    shade = undefined;
  };
  if (still.matches) return done();
  const timing = { duration: open ? 280 : 200, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' };
  const away = { opacity: 0, transform: 'translate(-50%, -47%) scale(0.97)' };
  const here = { opacity: 1, transform: 'translate(-50%, -50%)' };
  scrim.animate([{ opacity: 0 }, { opacity: 1 }], { ...timing, direction: open ? 'normal' : 'reverse' });
  shade = own.animate(open ? [away, here] : [here, away], timing);
  shade.onfinish = done;
}

/** Any audio file the browser can play, as mono floats at `rate`, through its own decoder and resampler. */
async function decode(blob: Blob, rate = SAMPLE_RATE): Promise<Float32Array> {
  const decoded = await new OfflineAudioContext(1, 1, rate).decodeAudioData(await blob.arrayBuffer());
  const mix = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const source = mix.createBufferSource();
  source.buffer = decoded;
  source.connect(mix.destination);
  source.start();
  return (await mix.startRendering()).getChannelData(0);
}

let recording: Float32Array | undefined;
let recordingUrl = '';

const transcriptBox = $<HTMLInputElement>('transcript');
const referenceLanguage = $<HTMLSelectElement>('reference-language');
let heard: Float32Array | undefined; // the recording at Whisper's 16 kHz

/** Fills in the transcript from the recording, in the language picked for it. */
async function fillTranscript() {
  const audio = heard;
  if (!audio) return;
  transcriptBox.value = '';
  transcriptBox.placeholder = 'Transcribing… or type what you said';
  $('transcript-label').hidden = false;
  setBusy('transcribing');
  try {
    const text = await transcribe(audio, referenceLanguage.value as Language);
    if (heard !== audio) return; // a newer recording, or the voice was already made from this one
    if (!transcriptBox.value) transcriptBox.value = text; // keep what you typed meanwhile
  } finally {
    if (heard === audio || !heard) {
      transcriptBox.placeholder = '';
      setBusy('');
    }
  }
}
referenceLanguage.onchange = () => fillTranscript().catch((err) => say(explain(err), 'error'));

const SHORTEST = 3; // seconds: Reverb needs at least this much of your voice

async function useRecording(blob: Blob) {
  const audio = await decode(blob);
  recordingUrl = URL.createObjectURL(blob);
  reference.load(audio, recordingUrl); // you can play it back either way
  const seconds = audio.length / SAMPLE_RATE;
  if (seconds < SHORTEST) {
    recording = heard = undefined;
    throw new Error(`Your recording is ${seconds.toFixed(1)} s; Reverb needs at least ${SHORTEST} s. Record a little longer.`);
  }
  recording = audio;
  heard = await decode(blob, ASR_RATE);
  await fillTranscript();
}

$<HTMLInputElement>('upload').onchange = async (event) => {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (file) await useRecording(file).catch((err) => ownProblem(explain(err)));
};

let recorder: MediaRecorder | undefined;
const MAX_RECORDING = 15; // seconds: references over 15 s make worse takes, so recording stops there
const recordingView = $<HTMLElement>('recording');

/** A problem with your recording: the pop-up shows it. */
const ownProblem = (message: string) => say(message, 'error');

$<HTMLButtonElement>('record').onclick = async (event) => {
  const button = event.target as HTMLButtonElement;
  if (recorder?.state === 'recording') return recorder.stop();
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    return ownProblem(
      name === 'NotFoundError'
        ? 'No microphone found. Plug one in, or upload a file.'
        : 'The microphone is blocked. Allow it in the address bar (or open this page in its own tab), or upload a file.',
    );
  }
  const chunks: Blob[] = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const stopWave = liveWave(stream, recordingView.querySelector('canvas')!, $('rec-time'), MAX_RECORDING);
  const limit = setTimeout(() => recorder?.state === 'recording' && recorder.stop(), MAX_RECORDING * 1000);
  recorder.onstop = async () => {
    clearTimeout(limit);
    stopWave();
    stream.getTracks().forEach((track) => track.stop());
    recordingView.hidden = true;
    button.textContent = '● Record';
    await useRecording(new Blob(chunks, { type: recorder!.mimeType })).catch((err) => ownProblem(explain(err)));
  };
  recorder.start();
  recordingView.hidden = false;
  $('reference').hidden = true;
  button.textContent = '■ Stop';
  say('Recording… press Stop when you finish.');
};

$<HTMLButtonElement>('make-voice').onclick = async (event) => {
  const button = event.target as HTMLButtonElement;
  const transcript = $<HTMLInputElement>('transcript').value.trim();
  if (!recording) return say('Record or upload a reference first.', 'error');
  if (!transcript && busy === 'transcribing') return say("The transcript isn't ready yet: wait a moment, or type what the recording says.", 'error');
  if (!transcript) return say('The transcript is empty: type what the recording says.', 'error');
  if (!$<HTMLInputElement>('consent').checked) return say('Confirm that you may use this voice.', 'error');
  button.disabled = true;
  try {
    const language = $<HTMLSelectElement>('reference-language').value as Language;
    setBusy('encoding');
    const said = await prepareText(transcript, language); // as the package does for a reference's transcript
    const made = await backend.voice({ kind: 'recording', audio: recording, transcript: said, language }, () => {});
    keepTakeVoice(made);
    addOwnVoice(made, language, recording.length / SAMPLE_RATE, recordingUrl);
    resetOwn();
  } catch (err) {
    say(explain(err), 'error');
  } finally {
    setBusy('');
    button.disabled = false;
  }
};

let ownVoices = 0;

/** Adds a voice you made to "Yours" and picks it: a play button for its recording, and the voice itself. */
function addOwnVoice(made: Voice, language: Language, seconds: number, url: string) {
  const row = document.createElement('div');
  row.className = 'own-voice fresh';
  row.dataset.language = 'yours';
  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'mini-play';
  const name = `Recording ${++ownVoices}`;
  play.setAttribute('aria-label', `Play ${name}`);
  const audio = new Audio(url);
  play.onclick = () => (audio.paused ? audio.play() : audio.pause());
  audio.onplay = () => play.classList.add('playing');
  audio.onpause = audio.onended = () => play.classList.remove('playing');
  const pick = document.createElement('button');
  pick.type = 'button';
  pick.role = 'radio';
  pick.innerHTML = `${name}<small>${LANGUAGES[language]} · ${seconds.toFixed(1)} s</small>`;
  pick.onclick = () => {
    voice = made;
    voiceLabel = name;
    followLanguage(language);
    choose(pick, `Voice: ${name.toLowerCase()}, ${LANGUAGES[language]}, ${seconds.toFixed(1)} s.`);
  };
  row.append(play, pick);
  setTimeout(() => row.classList.remove('fresh'), 2500); // after the slide and the three pulses
  $('presets').insertBefore(row, $('new-voice'));
  showOwn(false);
  showVoices('yours');
  pick.click();
}

/** Clears your_voice.app for the next voice; the language and the consent stay. */
function resetOwn() {
  recording = heard = undefined;
  transcriptBox.value = '';
  $('transcript-label').hidden = true;
  $('reference').hidden = true;
}

/** The take as a 16-bit WAV file, to play and to download. */
function wav(audio: Float32Array): string {
  return URL.createObjectURL(wavBlob(audio));
}

/** The take as a 16-bit WAV file. */
function wavBlob(audio: Float32Array): Blob {
  const data = new DataView(new ArrayBuffer(44 + audio.length * 2));
  const text = (at: number, s: string) => [...s].forEach((ch, i) => data.setUint8(at + i, ch.charCodeAt(0)));
  text(0, 'RIFF'); data.setUint32(4, 36 + audio.length * 2, true); text(8, 'WAVEfmt ');
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 1, true);
  data.setUint32(24, SAMPLE_RATE, true); data.setUint32(28, SAMPLE_RATE * 2, true);
  data.setUint16(32, 2, true); data.setUint16(34, 16, true); text(36, 'data'); data.setUint32(40, audio.length * 2, true);
  audio.forEach((s, i) => data.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Blob([data], { type: 'audio/wav' });
}

// take.wav holds the newest take, labelled with its voice and text; the ones before it move to earlier_takes/.
const EARLIER = 4; // with take.wav, the last five takes
const takeLabel = $<HTMLParagraphElement>('take-label');
const earlierList = $<HTMLOListElement>('earlier-list');
let current: { voice: string; text: string; url: string; seconds: number } | undefined;

/** A take's label: the voice, then its text, cut to one line by CSS. */
function label(into: HTMLElement, voice: string, text: string) {
  const b = document.createElement('b');
  b.textContent = voice;
  into.replaceChildren(b, ` “${text}”`);
  into.title = `${voice} · “${text}”`;
}

/** Shows a new take's label, and moves the take before it to the top of earlier_takes/. */
function keepTake(voice: string, text: string, url: string, seconds: number) {
  if (current) earlierList.prepend(earlierRow(current));
  while (earlierList.children.length > EARLIER) {
    const old = earlierList.lastElementChild as HTMLElement;
    URL.revokeObjectURL(old.dataset.url!);
    old.remove();
  }
  $('earlier').hidden = !earlierList.children.length;
  current = { voice, text, url, seconds };
  label(takeLabel, voice, text);
  takeLabel.hidden = false;
}

/** One earlier take on one line: play, its label, its length, download. */
function earlierRow({ voice, text, url, seconds }: NonNullable<typeof current>) {
  const row = document.createElement('li');
  row.dataset.url = url;
  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'mini-play';
  play.setAttribute('aria-label', `Play ${voice}: ${text}`);
  const audio = new Audio(url);
  play.onclick = () => (audio.paused ? audio.play() : audio.pause());
  audio.onplay = () => play.classList.add('playing');
  audio.onpause = audio.onended = () => play.classList.remove('playing');
  const what = document.createElement('span');
  what.className = 'what';
  label(what, voice, text);
  const time = document.createElement('span');
  time.className = 'time';
  time.textContent = `${seconds.toFixed(1)} s`;
  const download = document.createElement('a');
  download.href = url;
  download.download = 'reverb.wav';
  download.className = 'mini-download';
  download.innerHTML = DOWNLOAD;
  download.setAttribute('aria-label', `Download ${voice}: ${text}`);
  row.append(play, what, time, download);
  return row;
}

// Speaking pace: how fast the voice talks in the take (not how fast it generates), as in the React Native app.
const speedPick = $<HTMLSelectElement>('speed-pick');
speedPick.append(...[0.8, 0.9, 1, 1.1, 1.25].map((s) => new Option(`${s}×`, String(s), s === 1, s === 1)));

speak.onclick = async () => {
  if (!textBox.value.trim()) return say('Type something to say.', 'error');
  if (!voice) return say('Pick a voice first.', 'error');
  speak.disabled = true;
  sizeSelect.disabled = true; // a new size can't load mid-take
  const language = detectLanguage(textBox.value, voiceLanguage);
  say(`Generating ${LANGUAGES[language]}…`);
  try {
    // numbers, dates, symbols and abbreviations read out as words, as the Python package does
    const text = await prepareText(textBox.value, language);
    const { audio, seconds } = await backend.speak(text, voice, language, Number(speedPick.value));
    const length = audio.length / SAMPLE_RATE;
    const url = wav(audio);
    keepTake(voiceLabel, textBox.value.trim(), url, length);
    output.load(audio, url, true);
    $('speed-times').textContent = `${(length / seconds).toFixed(1)}×`;
    $('speed-detail').textContent = `real time · ${length.toFixed(1)} s in ${seconds.toFixed(2)} s`;
    $('speed').hidden = false;
    say('');
  } catch (err) {
    say(explain(err), 'error');
  } finally {
    speak.disabled = false;
    sizeSelect.disabled = false;
  }
};

// Model size: the sizes this GPU runs, under the voices; the pick is remembered. A new pick frees the size loaded
// before and loads the new one, cancelling a load still under way; Generate waits until it's on the GPU.
const sizeSelect = $<HTMLSelectElement>('size');
let size: Size = DEFAULT_SIZE;
let loading: AbortController | undefined;

/** Loads `next`; resolves false when a newer pick cancelled it. */
async function loadSize(next: Size): Promise<boolean> {
  loading?.abort();
  const load = (loading = new AbortController());
  speak.disabled = true;
  try {
    await backend.start(next, say, load.signal);
    size = next;
    localStorage.setItem('size', next);
    say(`Reverb (${next}) is ready.`);
    return true;
  } catch (err) {
    if (load.signal.aborted) return false;
    sizeSelect.value = size; // a failed load leaves the size that was loaded before
    throw err;
  } finally {
    if (loading === load) {
      loading = undefined;
      speak.disabled = false;
    }
  }
}

sizeSelect.onchange = () => loadSize(sizeSelect.value as Size).catch((err) => say(explain(err), 'error'));

// Start: the backdrop, "Yours" (empty until the voice is cloned) and Polish, then load everything a take needs: the
// model, Whisper and the voice encoder, the Polish rules, and a Polish voice until yours exists. Not awaited at the top
// level, so showcase.ts, which imports this module, starts at once.
backdrop();
clickBursts();
showVoices('yours');
referenceLanguage.value = 'pl';
textBox.value = SAMPLES.pl;
followLanguage('pl');
loadTools();
void (async () => {
  try {
    const sizes = await backend.sizes();
    sizeSelect.append(...sizes.map((s) => new Option(SIZES[s].label, s)));
    const saved = localStorage.getItem('size') as Size | null;
    size = saved && sizes.includes(saved) ? saved : DEFAULT_SIZE;
    sizeSelect.value = size;
    await loadSize(size);
    // A Polish voice, picked quietly while "Yours" stays on screen; a voice you made stays in use.
    if (!voice) await usePreset.get(presetButtons[PRESETS.indexOf('pl_male_standard')]!)!();
    speak.disabled = false;
  } catch (err) {
    say(explain(err), 'error', true); // e.g. no WebGPU: nothing works, so it stays up
  }
})();

// The showcase (showcase.ts) drives the page through these two.

/** Shows a ready take in take.wav, labelled with the voice in use, as if Generate had just made it; the showcase plays
 *  it after the stage's intro. */
export function showTake(text: string, audio: Float32Array, url: string) {
  textBox.value = text;
  keepTake(voiceLabel, text, url, audio.length / SAMPLE_RATE);
  $('speed').hidden = true; // a take made earlier has no speed to show
  output.load(audio, url);
  say('');
}

/** Adds a recording to "Yours" as a voice and picks it. The voice holds no codes: the showcase plays takes made
 *  earlier, so nothing speaks in it. */
export function showVoice(url: string, seconds: number) {
  const unused: Voice = { codes: new Int32Array(0), frames: 0, transcript: '', language: 'pl' };
  addOwnVoice(unused, 'pl', seconds, url);
}

// The voice the showcase generates takes in: the last one made from a recording, kept between visits (the codes are
// small: 8 per frame, 25 frames a second), or else the preset in use.
const TAKE_VOICE = 'showcase-take-voice';
let presetVoice: { voice: Voice; label: string } | undefined;

/** Keeps `made` as the voice new takes are made in, named `name`, or "Your voice" and when it was made. */
export function keepTakeVoice(made: Voice, name?: string) {
  const label = name || `Your voice, ${new Date().toLocaleString()}`;
  localStorage.setItem(TAKE_VOICE, JSON.stringify({ label, voice: { ...made, codes: Array.from(made.codes) } }));
}

/** The voice to generate takes in, and its name, or undefined before any is ready. */
export function takeVoice(): { voice: Voice; label: string } | undefined {
  const saved = localStorage.getItem(TAKE_VOICE);
  if (!saved) return presetVoice;
  const { label, voice: v } = JSON.parse(saved);
  return { label, voice: { ...v, codes: Int32Array.from(v.codes) } };
}

export { decode, output, wavBlob };
