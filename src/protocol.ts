/**
 * What the pages and the dev server send each other (vite.config.ts relays and keeps it):
 * - `showcase:do`: a Command, control → stage.
 * - `showcase:state`: the stage's State, stage → control.
 * - `showcase:takes`: the takes, in order, server → every page; `showcase:takes:get` asks for them.
 * - `showcase:takes:add` ({ take, wav (base64), after? }), `showcase:takes:delete` ({ file }) and
 *   `showcase:takes:move` ({ file, by }): changes to the takes, to the server, which checks them (takesStore.ts).
 * - `showcase:claim` ({ armed }): a stage asks to be the one that acts, when it loads (false) and when it's armed (true).
 * - `showcase:problem` (a message): the server tells the page whose message failed what went wrong.
 */

export type Phase = 'idle' | 'recording' | 'cloning' | 'playing';

/** A take: a file in takes/, what it says, how long it is, and the voice it's in. */
export interface TakeInfo {
  file: string;
  text: string;
  seconds: number;
  voice: string;
  /** The speaking pace it was made at, 1 by default. */
  speed?: number;
}

export type Command =
  | { action: 'hello' } // asks for the state
  | { action: 'record' }
  | { action: 'stop' } // stops recording, then the voice is "cloned"
  | { action: 'play'; file: string }
  | { action: 'halt' } // stops the take playing; the player stays open
  | { action: 'close' } // closes the player
  | { action: 'generate'; text: string; count: number; after?: string; speed?: number } // `count` takes, off screen
  // The voice for takes, made off screen: recorded with the stage's microphone or uploaded, transcribed by Whisper, the
  // transcript fixed on the phone, then encoded and kept.
  | { action: 'voice:record' }
  | { action: 'voice:stop' }
  | { action: 'voice:upload'; data: string } // the audio file, base64
  | { action: 'voice:save'; transcript: string; name: string }
  | { action: 'voice:cancel' };

/** The voice being made for takes, step by step. */
export interface VoiceDraft {
  step: 'recording' | 'transcribing' | 'ready' | 'encoding';
  seconds: number;
  /** What Whisper heard, once it has. */
  transcript?: string;
}

export interface State {
  phase: Phase;
  /** The stage had its click, so it can play sound. */
  armed: boolean;
  /** It has the microphone, so it can record. */
  mic: boolean;
  /** The take playing. */
  playing?: string;
  /** The player window is up: Play plays in it at once, without the intro. */
  open: boolean;
  /** The voice new takes are generated in. */
  voice: string;
  /** A voice for takes being made, if one is. */
  voiceDraft?: VoiceDraft;
  /** The take being generated, and how many are waiting, this one included. */
  generating?: { text: string; left: number };
  /** The last thing that went wrong on the stage, if any. */
  problem?: string;
}
