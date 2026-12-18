/**
 * A level drawn like the player's waveform (bars on a centre line), scrolling in from the right, with the time so far:
 * the microphone's while recording, or a playing take's in the showcase.
 */

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const colour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name);

/** What a wave draws: the level now, 0 to 1, and the seconds so far. */
export interface Level {
  read(): number;
  elapsed(): number;
  close?(): void;
}

/** The microphone's level. */
export function micLevel(stream: MediaStream): Level {
  const audio = new AudioContext();
  void audio.resume(); // started by a message, not a click: the page's earlier click allows it
  const analyser = audio.createAnalyser();
  analyser.fftSize = 1024;
  audio.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const start = performance.now();
  return {
    read() {
      analyser.getFloatTimeDomainData(samples);
      let peak = 0;
      for (const s of samples) peak = Math.max(peak, Math.abs(s));
      return peak;
    },
    elapsed: () => (performance.now() - start) / 1000,
    close: () => void audio.close(),
  };
}

/** A take's level where `audio` is playing it, read from its samples, so it needs no audio graph. */
export function takeLevel(samples: Float32Array, rate: number, audio: { currentTime: number }): Level {
  const span = Math.floor(rate * 0.04); // the 40 ms each bar covers
  return {
    read() {
      const at = Math.floor(audio.currentTime * rate);
      let peak = 0;
      for (let i = Math.max(0, at - span); i < Math.min(samples.length, at); i++) peak = Math.max(peak, Math.abs(samples[i]!));
      return peak;
    },
    elapsed: () => audio.currentTime,
  };
}

/** The microphone's level while recording, as your_voice.app shows it. */
export function liveWave(stream: MediaStream, canvas: HTMLCanvasElement, time: HTMLElement, limit?: number): () => void {
  return wave(micLevel(stream), canvas, time, { limit });
}

export interface WaveOptions {
  /** The time's end, in seconds, shown after the time so far. */
  limit?: number;
  /** CSS pixels per bar, with a 1-pixel gap; 2 by default, as in the player. */
  bar?: number;
  /** On the level; 1.4 by default, and a lower one leaves headroom. */
  gain?: number;
  /** `in` (the default): new bars enter at the right and move left, as sound going into a microphone. `out`: they
   *  leave from the left and move right, as sound coming out of a speaker. */
  direction?: 'in' | 'out';
  /** Called with each new bar's height, 0 to 1. */
  onBar?: (peak: number) => void;
}

/** How long a finished wave takes to fade, moving on at the pace it played at. */
const FADE_MS = 800;

/** Stops the wave where it is; `finish()` instead clears it away (see `wave`). */
export type Stopper = (() => void) & { finish(): void };

/** Starts drawing `level` on `canvas` and the time in `time`. Call the result to stop it where it is, or its `finish()`
 *  to clear it away once the sound has ended, so the window is clean for the next one: the wave keeps moving at the pace
 *  it played at and fades out as it goes. */
export function wave(level: Level, canvas: HTMLCanvasElement, time: HTMLElement, options: WaveOptions = {}): Stopper {
  const { limit, bar: BAR = 2, gain = 1.4, direction = 'in', onBar } = options;
  const peaks: number[] = [];
  let running = true;
  let lastBar = 0;
  let ending: number | undefined; // once finished: when the wave began to fade

  function frame(now: number) {
    if (!running) return;
    const k = window.devicePixelRatio || 1;
    canvas.width = Math.round(canvas.clientWidth * k);
    canvas.height = Math.round(canvas.clientHeight * k);
    const bars = Math.floor(canvas.clientWidth / (BAR + 1));
    let shift = 0; // columns the wave has moved on since it finished
    let alpha = 1;
    if (ending !== undefined) {
      const t = Math.min(1, (now - ending) / FADE_MS);
      shift = Math.floor((now - ending) / 40); // a column every 40 ms, the pace it played at
      alpha = 1 - t;
      if (t >= 1) peaks.length = 0;
    } else if (now - lastBar > 40) { // a bar every 40 ms: about 8 s across a 600-pixel line
      peaks.push(Math.min(1, Math.sqrt(level.read()) * gain));
      onBar?.(peaks[peaks.length - 1]!);
      if (peaks.length > bars) peaks.splice(0, peaks.length - bars);
      lastBar = now;
    }
    const g = canvas.getContext('2d')!;
    const mid = canvas.height / 2;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = colour('--muted');
    g.fillRect(0, mid - k / 2, canvas.width, k);
    g.fillStyle = colour('--ink');
    g.globalAlpha = alpha;
    peaks.forEach((p, i) => {
      // `in`: the newest bar at the right edge; `out`: at the left edge. On the way out, each moves on the way it went.
      const column = direction === 'in' ? bars - peaks.length + i - shift : peaks.length - 1 - i + shift;
      const h = Math.max(k, p * (canvas.height - 4 * k));
      g.fillRect(Math.round(column * (BAR + 1) * k), Math.round(mid - h / 2), Math.round(BAR * k), Math.round(h));
    });
    g.globalAlpha = 1;
    if (ending === undefined) {
      const seconds = level.elapsed();
      time.textContent = limit ? `${clock(seconds)} / ${clock(limit)}` : clock(seconds);
    }
    if (ending !== undefined && peaks.length === 0) running = false; // cleared away: nothing left to draw
    if (running) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  const stop = () => {
    running = false;
    level.close?.();
  };
  return Object.assign(stop, {
    finish() {
      if (ending !== undefined || !running) return;
      ending = performance.now();
      level.close?.();
    },
  });
}
