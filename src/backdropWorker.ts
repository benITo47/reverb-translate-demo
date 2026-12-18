/**
 * Draws the backdrop on the CPU, off the page's main thread: the GPU belongs to the model, and a frame queued behind
 * its work would stutter. One canvas pixel is one dither cell; the page scales the canvas with hard edges.
 *
 * The field is self-warped value noise (domain warping), sampled every STEP cells and blended in between; each cell
 * then goes through a 4x4 Bayer threshold. Wide areas get a light haze, ribbons along two contours get denser dots.
 */

const FPS = 15; // the flow drifts slowly, so 15 frames a second look the same as 60
const STEP = 4; // cells between samples of the field
const CELL = 3; // CSS pixels per cell, so the flow's scale is in CSS pixels
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

type Rgb = [number, number, number];
let canvas: OffscreenCanvas | undefined;
let g: OffscreenCanvasRenderingContext2D | null = null;
let haze: Rgb = [0, 0, 0];
let ribbon: Rgb = [0, 0, 0];
let still = false;

const fract = (x: number) => x - Math.floor(x);
const hash = (x: number, y: number) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);

function noise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), e = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + e) * ux * uy;
}

/** Four octaves of noise, each turned a little. */
function fbm(x: number, y: number): number {
  let sum = 0, weight = 0.5;
  for (let i = 0; i < 4; i++) {
    sum += weight * noise(x, y);
    [x, y] = [1.6 * x - 1.2 * y, 1.2 * x + 1.6 * y];
    weight *= 0.5;
  }
  return sum / 0.9375;
}

/** The field at a cell, at time t. */
function field(cx: number, cy: number, t: number): number {
  const u = cx * CELL * 0.0022, v = cy * CELL * 0.0022;
  const wx = fbm(u, v + t * 0.025);
  const wy = fbm(u + 5.2 - t * 0.02, v + 1.3);
  return fbm(u + 1.7 * wx + t * 0.01, v + 1.7 * wy - t * 0.008);
}

function draw(t: number) {
  if (!canvas || !g) return;
  const w = canvas.width, h = canvas.height;
  const gw = Math.ceil(w / STEP) + 1, gh = Math.ceil(h / STEP) + 1;
  const grid = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) grid[j * gw + i] = field(i * STEP, j * STEP, t);

  const image = g.createImageData(w, h);
  const px = image.data;
  for (let y = 0; y < h; y++) {
    const j = Math.floor(y / STEP), fy = (y % STEP) / STEP;
    for (let x = 0; x < w; x++) {
      const i = Math.floor(x / STEP), fx = (x % STEP) / STEP;
      const k = j * gw + i;
      const top = grid[k]! + (grid[k + 1]! - grid[k]!) * fx;
      const bottom = grid[k + gw]! + (grid[k + gw + 1]! - grid[k + gw]!) * fx;
      const f = top + (bottom - top) * fy;
      const threshold = BAYER[(y % 4) * 4 + (x % 4)]!;
      const r = Math.min(Math.max(Math.max(1 - Math.abs(f - 0.47) * 22, 1 - Math.abs(f - 0.66) * 30), 0), 1) * 0.42;
      const s = Math.min(Math.max((f - 0.52) / 0.26, 0), 1);
      const hz = s * s * (3 - 2 * s) * 0.17; // smoothstep, as in the shader it replaces
      const colour = r > threshold ? ribbon : hz > threshold ? haze : null;
      if (colour) {
        const o = (y * w + x) * 4;
        px[o] = colour[0];
        px[o + 1] = colour[1];
        px[o + 2] = colour[2];
        px[o + 3] = 255;
      }
    }
  }
  g.putImageData(image, 0, 0);
}

let clock = 0;
let last = performance.now();
function tick() {
  const now = performance.now();
  clock += Math.min(now - last, 200) / 1000;
  last = now;
  draw(clock);
  if (!still) setTimeout(tick, 1000 / FPS);
}

onmessage = (event: MessageEvent) => {
  const m = event.data;
  if (m.canvas) {
    canvas = m.canvas as OffscreenCanvas;
    g = canvas.getContext('2d');
    still = m.still;
  }
  if (m.width) {
    canvas!.width = m.width;
    canvas!.height = m.height;
  }
  if (m.ink) {
    const mix = (a: Rgb, b: Rgb, f: number) => a.map((v, i) => Math.round(v + (b[i]! - v) * f)) as Rgb;
    haze = mix(m.paper, m.ink, 0.22); // tints, not full ink: 22% of the way from paper to ink for the haze
    ribbon = mix(m.paper, m.ink, 0.45); // and 45% for the ribbons
  }
  if (m.canvas) tick();
  else draw(clock);
};
