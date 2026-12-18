/**
 * The page's audio player: a play button, the waveform as the progress bar (bars on a centre line, the played part in
 * full ink), the time, and an optional download link. Click the waveform to seek.
 */

import { SAMPLE_RATE } from './backend';

const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.5v11l9-5.5z"/></svg>';
const PAUSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z"/></svg>';
export const DOWNLOAD = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7 1h2v7h2v2h-2v2h-2v-2h-2v-2h2zM2 13h12v2h-12z"/></svg>';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const colour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name);

export interface Player {
  /** Shows a take: its samples (at SAMPLE_RATE) for the waveform, and a URL the browser can play. */
  load(samples: Float32Array, url: string, autoplay?: boolean): void;
  /** The element that plays the take. */
  readonly audio: HTMLAudioElement;
}

export function player(root: HTMLElement, { download }: { download?: string } = {}): Player {
  root.classList.add('player');
  root.innerHTML = `<button type="button" class="play" aria-label="Play">${PLAY}</button>
    <canvas class="wave" height="56" aria-hidden="true"></canvas>
    <span class="time">0:00</span>
    ${download ? `<a class="download" download="${download}" aria-label="Download the take">${DOWNLOAD}</a>` : ''}`;
  const button = root.querySelector<HTMLButtonElement>('.play')!;
  const canvas = root.querySelector<HTMLCanvasElement>('.wave')!;
  const time = root.querySelector<HTMLSpanElement>('.time')!;
  const link = root.querySelector<HTMLAnchorElement>('.download');
  const audio = new Audio();
  let samples: Float32Array | undefined;
  let peaks: number[] = [];
  let length = 0;

  const BAR = 2; // CSS pixels per bar, with a 1-pixel gap
  const scale = () => window.devicePixelRatio || 1;

  function measure() {
    if (!samples) return;
    canvas.width = Math.round(canvas.clientWidth * scale());
    canvas.height = Math.round(canvas.clientHeight * scale());
    const cols = Math.floor(canvas.clientWidth / (BAR + 1));
    const per = samples.length / cols;
    peaks = Array.from({ length: cols }, (_, c) => {
      let peak = 0;
      for (let i = Math.floor(c * per); i < Math.floor((c + 1) * per); i++) peak = Math.max(peak, Math.abs(samples![i]!));
      return peak;
    });
    const top = Math.max(1e-6, ...peaks);
    peaks = peaks.map((p) => Math.sqrt(p / top)); // a softer curve, so quiet syllables still show
  }

  function draw() {
    const k = scale();
    const g = canvas.getContext('2d')!;
    const mid = canvas.height / 2;
    const played = length ? audio.currentTime / length : 0;
    const ink = colour('--ink');
    const rest = colour('--muted');
    g.clearRect(0, 0, canvas.width, canvas.height);
    // The centre line joins the bars, so silence still reads as part of the take.
    const split = played * canvas.width;
    g.fillStyle = ink;
    g.fillRect(0, mid - k / 2, split, k);
    g.fillStyle = rest;
    g.fillRect(split, mid - k / 2, canvas.width - split, k);
    peaks.forEach((peak, c) => {
      const height = Math.max(k, peak * (canvas.height - 4 * k));
      g.fillStyle = (c + 0.5) / peaks.length <= played ? ink : rest;
      g.fillRect(Math.round(c * (BAR + 1) * k), Math.round(mid - height / 2), Math.round(BAR * k), Math.round(height));
    });
    time.textContent = `${clock(audio.currentTime)} / ${clock(length)}`;
  }

  function tick() {
    draw();
    if (!audio.paused) requestAnimationFrame(tick);
  }

  audio.onplay = () => {
    button.innerHTML = PAUSE;
    button.setAttribute('aria-label', 'Pause');
    tick();
  };
  audio.onpause = audio.onended = () => {
    button.innerHTML = PLAY;
    button.setAttribute('aria-label', 'Play');
    draw();
  };
  button.onclick = () => (audio.paused ? void audio.play() : audio.pause());
  canvas.onclick = (event) => {
    audio.currentTime = (event.offsetX / canvas.clientWidth) * length;
    draw();
  };
  // The ink changes with the light or dark theme, and the width with the window: draw again.
  document.addEventListener('themechange', draw);
  new ResizeObserver(() => {
    if (samples && canvas.width !== Math.round(canvas.clientWidth * scale())) {
      measure();
      draw();
    }
  }).observe(canvas);

  return {
    audio,
    load(take, url, autoplay = false) {
      samples = take;
      length = take.length / SAMPLE_RATE;
      audio.src = url;
      if (link) link.href = url;
      root.hidden = false;
      measure();
      draw();
      if (autoplay) void audio.play();
    },
  };
}
