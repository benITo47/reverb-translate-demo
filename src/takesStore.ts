/**
 * The takes list's rules, apart from the disk and the network so they can be checked (scripts/check_takes.ts): what a
 * take and a takes.json look like, and how a take is added, moved or deleted. vite.config.ts applies them to takes/.
 * Every message that changes the list comes from the local network, so each is checked here before it's used.
 */
import type { TakeInfo } from './protocol';

/** A take's file name: letters, digits, dots, dashes and underscores, ending in .wav; never a path. */
export const FILE_NAME = /^[\w.-]+\.wav$/;
/** The largest take a page may send: 40 MB of base64, about 10 minutes of 24 kHz 16-bit audio. */
export const MAX_WAV_BASE64 = 40 * 1024 * 1024;
const MAX_TEXT = 2000;
/** The speaking paces a take may be made at, as the Space offers them. */
export const MIN_SPEED = 0.5;
export const MAX_SPEED = 2;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** Throws unless `x` is a take: a valid file name, a non-empty text, a positive length, and a voice. */
export function checkTake(x: unknown): TakeInfo {
  if (!isObject(x)) throw new Error('a take must be an object');
  const { file, text, seconds, voice, speed } = x;
  if (typeof file !== 'string' || !FILE_NAME.test(file)) throw new Error(`bad take file name: ${String(file)}`);
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) throw new Error(`bad text for ${file}`);
  if (typeof seconds !== 'number' || !(seconds > 0) || !Number.isFinite(seconds)) throw new Error(`bad length for ${file}`);
  if (typeof voice !== 'string') throw new Error(`bad voice for ${file}`);
  if (speed !== undefined && !(typeof speed === 'number' && speed >= MIN_SPEED && speed <= MAX_SPEED)) {
    throw new Error(`bad speed for ${file}`);
  }
  return { file, text, seconds, voice, ...(speed !== undefined ? { speed } : {}) };
}

/** The takes in a takes.json file; throws, rather than guess, if any of it is malformed. */
export function parseList(json: string): TakeInfo[] {
  const list: unknown = JSON.parse(json);
  if (!Array.isArray(list)) throw new Error('takes.json must hold a list');
  return list.map(checkTake);
}

/** `take` added right after the take `after`, its original, or at the end. */
export function insertAfter(list: readonly TakeInfo[], take: TakeInfo, after?: unknown): TakeInfo[] {
  const at = list.findIndex((t) => t.file === after);
  const next = [...list];
  next.splice(at < 0 ? next.length : at + 1, 0, take);
  return next;
}

/** The list with `file` moved one place up (by -1) or down (by 1); the same list if it can't move. */
export function move(list: readonly TakeInfo[], file: unknown, by: unknown): TakeInfo[] {
  if (by !== -1 && by !== 1) throw new Error(`a take moves by -1 or 1, not ${String(by)}`);
  const i = list.findIndex((t) => t.file === file);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return [...list];
  const next = [...list];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

/** The list without `file`; throws for a name that can't be a take's. */
export function remove(list: readonly TakeInfo[], file: unknown): TakeInfo[] {
  if (typeof file !== 'string' || !FILE_NAME.test(file)) throw new Error(`bad take file name: ${String(file)}`);
  return list.filter((t) => t.file !== file);
}

/** Throws unless `x` is a new take as a page sends it: its text, length and voice, the WAV in base64, and optionally
 *  the take it goes after. */
export function checkAdd(x: unknown): { take: Omit<TakeInfo, 'file'>; wav: string; after?: string } {
  if (!isObject(x) || !isObject(x.take)) throw new Error('a new take must carry its details');
  const { text, seconds, voice, speed } = checkTake({ ...x.take, file: 'new.wav' });
  const { wav, after } = x;
  if (typeof wav !== 'string' || !wav || wav.length > MAX_WAV_BASE64) throw new Error('a new take needs its WAV');
  if (after !== undefined && typeof after !== 'string') throw new Error('`after` must be a take file name');
  return { take: { text, seconds, voice, ...(speed !== undefined ? { speed } : {}) }, wav, after };
}
