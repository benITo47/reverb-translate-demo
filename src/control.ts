/**
 * The control page, for the production team's phone: drives the stage (showcase.ts) through the dev server. One main
 * button follows the scene (Record, Stop & clone, Stop the take); a take's row plays it on stage. New lines and the
 * tools for the takes (preview, again, move up, delete) stay out of the way until asked for.
 */
import type { Command, State, TakeInfo } from './protocol';

const hot = import.meta.hot!;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const send = (command: Command) => hot.send('showcase:do', command);

let state: State | undefined;
let takes: TakeInfo[] = [];
let heard = 0; // when the stage last answered
let count = 3; // takes per Generate
/** Speaking paces to generate at, as the Space offers them. */
const PACES = [0.8, 0.9, 1, 1.1, 1.25];
let pace = 1;
let editing = false;
let serverProblem: string | undefined; // what the server last refused, for a few seconds
let problemTimer = 0;

/** Shows `message` as a problem for eight seconds. */
function flash(message: string) {
  serverProblem = message;
  renderState();
  clearTimeout(problemTimer);
  problemTimer = window.setTimeout(() => {
    serverProblem = undefined;
    renderState();
  }, 8000);
}
const seen = new Set<string>(); // takes already listed, so a new one can flash
const stale = () => Date.now() - heard > 5000;

// The main button: what it does follows the scene.
const main = $<HTMLButtonElement>('main');
main.onclick = () => {
  const kind = main.dataset.kind;
  if (kind === 'record') send({ action: 'record' });
  if (kind === 'stop') send({ action: state?.phase === 'recording' ? 'stop' : 'halt' });
};
$('close').onclick = () => send({ action: 'close' });

// New line and Edit, both out of the way until tapped.
$('new').onclick = () => {
  const compose = $('compose');
  compose.hidden = !compose.hidden;
  $('new').textContent = compose.hidden ? '+ New line' : 'Done';
  if (!compose.hidden) $('line').focus();
};
$('edit').onclick = () => {
  editing = !editing;
  $('edit').textContent = editing ? 'Done' : 'Edit';
  if (!editing) preview.pause();
  renderTakes();
};

const line = $<HTMLTextAreaElement>('line');
const showCount = () => ($('count').textContent = `${count} take${count === 1 ? '' : 's'}`);
$('fewer').onclick = () => {
  count = Math.max(1, count - 1);
  showCount();
};
$('more').onclick = () => {
  count = Math.min(5, count + 1);
  showCount();
};
// The pace: one button each, the chosen one filled.
for (const p of PACES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.role = 'radio';
  b.textContent = `${p}×`;
  b.onclick = () => {
    pace = p;
    for (const other of $('pace').children) other.setAttribute('aria-checked', String(other === b));
  };
  b.setAttribute('aria-checked', String(p === pace));
  $('pace').append(b);
}
$('generate').onclick = () => {
  const text = line.value.trim();
  if (!text) return line.focus();
  send({ action: 'generate', text, count, speed: pace });
  line.value = '';
  line.blur(); // the keyboard goes, so the takes show
};

// Previews play on this phone, one at a time.
const preview = new Audio();
let previewing: string | undefined;
preview.onended = preview.onpause = () => {
  previewing = undefined;
  renderTakes();
};

/**
 * Changes what a take says on screen, keeping its audio: the same file is added again with the new text, right after the
 * original, and the original deleted (to takes/deleted/), so it keeps its place. The stage picks the change up from the
 * new list, with no reload.
 */
async function changeText(take: TakeInfo) {
  const text = window.prompt('What the stage shows for this take (the audio stays):', take.text)?.trim();
  if (!text || text === take.text) return;
  try {
    const audio = await fetch(`/takes/${take.file}`).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`${r.status}`))));
    const wav = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(audio);
    });
    const { seconds, voice, speed } = take;
    hot.send('showcase:takes:add', { take: { text, seconds, voice, ...(speed !== undefined ? { speed } : {}) }, wav, after: take.file });
    hot.send('showcase:takes:delete', { file: take.file });
  } catch (err) {
    flash(`Changing the text failed: ${err instanceof Error ? err.message : err}`);
  }
}

/** A file name from a line: its first words, lowercase, letters and digits joined by dashes. */
const slug = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'take';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
}

function tool(label: string, onclick: () => void, className = '') {
  const b = el('button', className, label);
  b.type = 'button';
  b.onclick = onclick;
  return b;
}

function renderTakes() {
  $('total').textContent = takes.length ? `· ${takes.length}` : '';
  $('edit').hidden = !takes.length;
  const canPlay = !!state?.armed && !stale() && state.phase !== 'recording' && state.phase !== 'cloning';
  const rows: HTMLElement[] = takes.map((take, i) => {
    const item = el('li', 'card take');
    const isPlaying = state?.playing === take.file;
    item.classList.toggle('playing', isPlaying && !editing);
    if (!seen.has(take.file) && seen.size) item.classList.add('fresh');

    const row = el('button', 'row');
    row.type = 'button';
    row.append(el('span', 'icon', editing ? String(i + 1) : isPlaying ? '■' : '▶'), el('span', 'text', take.text),
      el('span', 'len', `${take.seconds.toFixed(1)} s`));
    row.disabled = !editing && !canPlay;
    row.onclick = editing ? null : () => send(isPlaying ? { action: 'halt' } : { action: 'play', file: take.file });
    row.setAttribute('aria-label', `${isPlaying ? 'Stop' : 'Play on stage'}: ${take.text}`);
    item.append(row);

    if (editing) {
      const meta = el('div', 'meta', take.speed && take.speed !== 1 ? `${take.voice} · ${take.speed}×` : take.voice);
      // The take's file as the server keeps it, saved under a name that says what it is.
      const save = el('a', 'save', '⬇ Download .wav');
      save.href = `/takes/${take.file}`;
      save.download = `${i + 1}-${slug(take.text)}.wav`;
      meta.append(save);
      item.append(meta);
      const listen = tool(previewing === take.file ? '■ Stop' : '🎧 Listen', () => {
        if (previewing === take.file) return preview.pause();
        previewing = take.file;
        preview.src = `/takes/${take.file}`;
        void preview.play();
        renderTakes();
      }, `preview${previewing === take.file ? ' on' : ''}`);
      const again = tool('↻ Again', () =>
        send({ action: 'generate', text: take.text, count: 1, after: take.file, speed: take.speed ?? 1 }));
      const up = tool('↑ Up', () => hot.send('showcase:takes:move', { file: take.file, by: -1 }));
      const retext = tool('✎ Text', () => void changeText(take));
      up.disabled = i === 0;
      // Delete asks once more: the first tap arms it for three seconds.
      const del = tool('✕ Delete', () => {
        if (!del.classList.contains('confirm')) {
          del.classList.add('confirm');
          del.textContent = 'Sure?';
          setTimeout(() => {
            del.classList.remove('confirm');
            del.textContent = '✕ Delete';
          }, 3000);
          return;
        }
        if (previewing === take.file) preview.pause();
        hot.send('showcase:takes:delete', { file: take.file });
      }, 'del');
      const tools = el('div', 'tools');
      tools.append(listen, again, retext, up, del);
      item.append(tools);
    }
    return item;
  });

  if (state?.generating && !stale()) {
    const left = state.generating.left;
    const row = el('li', 'card pending');
    row.append(el('span', 'spin'), `Generating “${state.generating.text}”${left > 1 ? ` · ${left} to go` : ''}`);
    rows.push(row);
  }
  if (!rows.length) rows.push(el('li', 'ghost', 'No takes yet. Tap “+ New line” to make some.'));
  $('takes').replaceChildren(...rows);
  for (const take of takes) seen.add(take.file);
}

function renderState() {
  const off = stale() || !state;
  const phase = off ? undefined : state!.phase;
  const [label, tone] = off
    ? ['No stage', '']
    : !state!.armed
      ? ['Not armed', '']
      : ({
          idle: state!.generating ? ['Generating', 'busy'] : state!.open ? ['Player open', 'ok'] : ['Ready', 'ok'],
          recording: ['Recording', 'live'],
          cloning: ['Cloning', 'busy'],
          playing: ['Playing', 'busy'],
        } as const)[phase!];
  $('pill').textContent = label;
  $('pill').dataset.tone = tone;

  // The main button: Record, then Stop & clone while recording, or Stop while a take plays.
  const [kind, text] =
    phase === 'recording' ? ['stop', '■ Stop & clone'] : phase === 'cloning' ? ['busy', 'Cloning…'] : phase === 'playing'
      ? ['stop', '■ Stop the take'] : ['record', '● Record'];
  main.dataset.kind = kind;
  main.textContent = text;
  main.disabled = off || kind === 'busy' || (kind === 'record' && !state!.mic);
  $('close').hidden = off || !state!.open || phase === 'playing';

  const note = $('note');
  note.className = 'note';
  if (off) note.textContent = `Open the stage on the MacBook at http://localhost:${location.port}`;
  else if (!state!.armed) note.textContent = 'On the MacBook, click “Click to arm the showcase”.';
  else if (serverProblem || state!.problem) {
    note.textContent = (serverProblem ?? state!.problem)!;
    note.className = 'note problem';
  } else note.textContent = '';
  renderVoice(off);
}

// The voice for takes: recorded with the MacBook's microphone or uploaded, transcribed there, fixed here, then kept.
$('voice-toggle').onclick = () => {
  const card = $('voice-card');
  card.hidden = !card.hidden;
  $('voice-toggle').textContent = card.hidden ? 'Change' : 'Done';
};
$('voice-rec').onclick = () => send({ action: state?.voiceDraft?.step === 'recording' ? 'voice:stop' : 'voice:record' });
$('voice-cancel').onclick = () => send({ action: 'voice:cancel' });
$('voice-save').onclick = () =>
  send({ action: 'voice:save', transcript: $<HTMLTextAreaElement>('voice-transcript').value, name: $<HTMLInputElement>('voice-name').value });
$<HTMLInputElement>('voice-file').onchange = async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = ''; // the same file can be picked again
  if (!file) return;
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  send({ action: 'voice:upload', data });
};

// The voice for takes lives in the stage's browser storage (main.ts, 'showcase-take-voice'), so this page reads it only
// when it's open in that same browser, at localhost on the MacBook.
$('voice-download').onclick = () => {
  const saved = localStorage.getItem('showcase-take-voice');
  if (!saved) {
    return flash(
      location.hostname === 'localhost'
        ? 'No voice made yet: record one above first.'
        : `The voice is kept on the MacBook: open http://localhost:${location.port}/control.html there to download it.`,
    );
  }
  const { label } = JSON.parse(saved) as { label: string };
  const file = new Blob([JSON.stringify({ format: 'reverb-voice', version: 1, ...JSON.parse(saved) })], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = `${slug(label)}.voice.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
};

let shownDraft = ''; // the draft whose transcript is in the box, so an update doesn't overwrite what's being typed
function renderVoice(off: boolean) {
  $('voice-now').innerHTML = '';
  if (!off) {
    const name = document.createElement('b');
    name.textContent = state!.voice;
    $('voice-now').append('Takes are made in: ', name);
  }
  const draft = off ? undefined : state!.voiceDraft;
  const rec = $<HTMLButtonElement>('voice-rec');
  rec.classList.toggle('stop', draft?.step === 'recording');
  rec.textContent = draft?.step === 'recording' ? `■ Stop  ${draft.seconds.toFixed(0)} / 15 s` : '● Record on the MacBook';
  rec.disabled = off || !state!.mic || (!!draft && draft.step !== 'recording');
  $('voice-status').textContent = !draft
    ? ''
    : draft.step === 'recording'
      ? 'Recording on the MacBook… speak now.'
      : draft.step === 'transcribing'
        ? `Got ${draft.seconds.toFixed(1)} s. Whisper is writing down what it says…`
        : draft.step === 'ready'
          ? `${draft.seconds.toFixed(1)} s. Fix any word Whisper got wrong, then use the voice.`
          : 'Encoding the voice…';
  const box = $<HTMLTextAreaElement>('voice-transcript');
  const ready = draft?.step === 'ready' || draft?.step === 'encoding';
  box.hidden = !ready;
  $('voice-confirm').hidden = !ready;
  $<HTMLButtonElement>('voice-save').disabled = draft?.step !== 'ready';
  const key = ready ? `${draft!.seconds}:${draft!.transcript}` : '';
  if (key !== shownDraft) {
    shownDraft = key;
    box.value = draft?.transcript ?? '';
  }
}

// Redraw the takes only when something they show changed, so the list never jumps under a finger.
const shownInList = (s?: State) =>
  JSON.stringify([s?.playing, s?.armed, s?.phase === 'recording' || s?.phase === 'cloning', s?.generating, stale()]);
hot.on('showcase:state', (next: State) => {
  const before = shownInList(state);
  heard = Date.now();
  state = next;
  renderState();
  if (shownInList(state) !== before) renderTakes();
});
// A change to the takes that the server refused, shown for eight seconds.
hot.on('showcase:problem', (message: string) => flash(message));
hot.on('showcase:takes', (list: TakeInfo[]) => {
  takes = list;
  renderTakes();
});

// Ask for the state now and every two seconds, and say so when the stage stops answering.
send({ action: 'hello' });
hot.send('showcase:takes:get');
let wasStale = true;
setInterval(() => {
  send({ action: 'hello' });
  if (stale() !== wasStale) {
    wasStale = stale();
    renderState();
    renderTakes();
  }
}, 2000);
showCount();
renderState();
renderTakes();
