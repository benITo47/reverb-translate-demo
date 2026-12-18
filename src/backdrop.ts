/**
 * The page's backdrop: one-ink ordered dither over a slowly flowing field, behind the windows. A worker draws it on
 * the CPU (backdropWorker.ts), so it never waits for the GPU while the model generates, and never slows the model.
 * Without OffscreenCanvas the page keeps its plain dotted background.
 */

const CELL = 3; // CSS pixels per dither cell, as in the waveform and the release graphics

/** A page colour variable as RGB in 0..255 (the colours are #rrggbb hex in both themes). */
function rgb(name: string): [number, number, number] {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(name).trim().replace('#', '');
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

export function backdrop() {
  const canvas = document.createElement('canvas');
  if (!('transferControlToOffscreen' in canvas)) return;
  canvas.className = 'backdrop';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);

  const worker = new Worker(new URL('./backdropWorker.ts', import.meta.url), { type: 'module' });
  const size = () => ({ width: Math.ceil(innerWidth / CELL), height: Math.ceil(innerHeight / CELL) });
  const colours = () => ({ ink: rgb('--ink'), paper: rgb('--paper') });
  const offscreen = canvas.transferControlToOffscreen();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  worker.postMessage({ canvas: offscreen, still, ...size(), ...colours() }, [offscreen]);

  addEventListener('resize', () => worker.postMessage(size()));
  document.addEventListener('themechange', () => worker.postMessage(colours()));
}
