/**
 * Splits long text into chunks Reverb speaks one at a time, as react-native-executorch's reverbPartitioner.ts does.
 */
import type { Voice } from 'runntime/zoo';

/** Longest chunk, in seconds of speech. */
export const MAX_CHUNK_SECONDS = 20;
const FRAME_RATE = 25;

const CLOSERS = /["'”’»)\]}]+$/u; // closing quotes and brackets after a word's punctuation
const EOS_PATTERN = /[.?!;…|।॥¿¡。．！？；]/;
const PAUSE_PATTERN = /[,:—«»、，：〜～]/;

// ruNNtime's estimateFrames (zoo/reverb/text.ts), which it doesn't export: a character's spoken weight by its Unicode
// category, at the reference's rate of weight per frame, with short targets stretched.
const charWeight = (ch: string) =>
  /\p{Z}/u.test(ch) ? 0.2 : /\p{M}/u.test(ch) ? 0 : /[\p{P}\p{S}]/u.test(ch) ? 0.5 : /\p{N}/u.test(ch) ? 3.5 : 1;
const weightOf = (s: string) => [...s].reduce((sum, ch) => sum + charWeight(ch), 0);

/** Seconds of speech ruNNtime gives `text` in `voice` at `speed`. */
export function estimateSeconds(text: string, voice: Voice, speed = 1): number {
  const pace = voice.speechFrames === undefined ? voice.frames : Math.max(1, Math.min(voice.speechFrames, voice.frames));
  let frames = weightOf(text) / (weightOf(voice.transcript) / pace);
  if (frames < 50) frames = 50 * (frames / 50) ** (1 / 3);
  return Math.max(1, Math.floor(frames)) / speed / FRAME_RATE;
}

// Splits words into runs, each ending at a word whose final mark (past closers) matches `boundary`.
function splitAfter(words: readonly string[], boundary: RegExp): string[][] {
  const runs: string[][] = [[]];
  for (const word of words) {
    runs[runs.length - 1]!.push(word);
    if (boundary.test(word.replace(CLOSERS, '').slice(-1))) runs.push([]);
  }
  return runs.filter((run) => run.length > 0);
}

/**
 * Splits text into chunks of at most `maxDuration` seconds each. Greedy, coarsest boundary first: whole sentences,
 * then other punctuation, then words. A single word that doesn't fit is a chunk of its own. The chunks, joined with
 * spaces, give back the text.
 */
export function partition(text: string, duration: (chunk: string) => number, maxDuration = MAX_CHUNK_SECONDS): string[] {
  if (!(maxDuration > 0)) throw new Error('partition: maxDuration must be positive.');
  const fits = (words: readonly string[]) => duration(words.join(' ')) <= maxDuration;

  // A unit too long on its own is replaced by its pieces at the next finer boundary.
  const boundaries = [EOS_PATTERN, PAUSE_PATTERN];
  const queue = splitAfter(text.split(/\s+/).filter(Boolean), EOS_PATTERN).map((words) => ({ words, level: 0 }));
  const chunks: string[] = [];
  let current: string[] = [];

  while (queue.length > 0) {
    const unit = queue.shift()!;
    if (fits([...current, ...unit.words])) {
      current = [...current, ...unit.words];
    } else if (current.length > 0) {
      chunks.push(current.join(' '));
      current = [];
      queue.unshift(unit);
    } else if (unit.words.length === 1) {
      chunks.push(unit.words[0]!);
    } else {
      let level = unit.level + 1;
      let pieces = level < boundaries.length ? splitAfter(unit.words, boundaries[level]!) : [];
      if (pieces.length < 2) {
        level = boundaries.length;
        pieces = unit.words.map((word) => [word]);
      }
      queue.unshift(...pieces.map((words) => ({ words, level })));
    }
  }
  if (current.length > 0) chunks.push(current.join(' '));
  return chunks;
}
