/**
 * The shapes the page and the ruNNtime backend share.
 */

export type Language = 'en' | 'de' | 'fr' | 'es' | 'it' | 'pl' | 'pt';

/** A preset voice: the ready-encoded codec codes in public/voices/<name>.json. */
export interface Preset {
  kind: 'preset';
  name: string;
  codes: number[];
  frames: number;
  transcript: string;
  language: Language;
}

/** Your own recording, mono at SAMPLE_RATE, with what it says. */
export interface Recording {
  kind: 'recording';
  audio: Float32Array;
  transcript: string;
  language: Language;
}

export const SAMPLE_RATE = 24_000;

/** Progress and errors, shown on the page. */
export type Say = (message: string) => void;
