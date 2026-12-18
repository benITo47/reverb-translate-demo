/**
 * The release video's click: two ink rings spread from the pointer and four ticks fly out, for 0.3 s, with the video's
 * click sound (release_video/typography/desktop.py, CLICKS and `click`). Sizes are the video's grid pixels, which show
 * at about CSS pixel size.
 */

const SVG = 'http://www.w3.org/2000/svg';
const LIFE = 0.3; // seconds
const QUICK = 300; // ms: a press held longer is a press-and-hold, not a click
const STEADY = 6; // px: a pointer that moved further was dragging
const VOLUME = 0.06; // the video mixes it at 0.07 under the voice-over
const DIAGONALS = [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const;

function burst(x: number, y: number) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.classList.add('click-burst');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<circle /><circle />' + '<line />'.repeat(4);
  document.body.append(svg);
  const [ring1, ring2, ...ticks] = svg.children as unknown as SVGElement[];
  const start = performance.now();

  function frame(now: number) {
    const age = (now - start) / 1000;
    if (age >= LIFE) return svg.remove();
    const width = age < 0.15 ? 2 : 1;
    for (const [ring, delay] of [[ring1!, 0], [ring2!, 0.07]] as const) {
      ring.setAttribute('cx', String(x));
      ring.setAttribute('cy', String(y));
      ring.setAttribute('r', String(Math.max(0, 6 + 90 * (age - delay))));
      ring.setAttribute('stroke-width', String(width));
      ring.style.visibility = age >= delay ? 'visible' : 'hidden';
    }
    ticks.forEach((tick, i) => {
      const [dx, dy] = DIAGONALS[i]!;
      const near = 8 + 60 * age;
      const far = 14 + 80 * age;
      tick.setAttribute('x1', String(x + dx * near));
      tick.setAttribute('y1', String(y + dy * near));
      tick.setAttribute('x2', String(x + dx * far));
      tick.setAttribute('y2', String(y + dy * far));
    });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

let audio: AudioContext | undefined;
let sound: AudioBuffer | undefined;

/** The video's click: 50 ms of noise smoothed so it sounds like plastic, not a beep, plus a faint 1500 Hz ping. */
function clickSound(ctx: AudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const n = Math.round(0.05 * rate);
  const width = Math.floor(rate / 2500); // a moving average: a soft low-pass
  const noise = Float32Array.from({ length: n + width }, () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()));
  const buffer = ctx.createBuffer(1, n, rate);
  const out = buffer.getChannelData(0);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = 0; j < width; j++) sum += noise[i + j]!;
    const ping = Math.sin((2 * Math.PI * 1500 * i) / rate) * Math.exp(-i / (0.005 * rate)) * Math.min(1, i / (0.003 * rate));
    out[i] = (sum / width) * Math.exp(-i / (0.004 * rate)) * 3 + 0.25 * ping;
  }
  return buffer;
}

/** Plays the click as the video does: the button going down, then coming up 70 ms later, softer. */
function playClick() {
  audio ??= new AudioContext();
  sound ??= clickSound(audio);
  for (const [delay, gain] of [[0, 1], [0.07, 0.55]] as const) {
    const source = audio.createBufferSource();
    const level = audio.createGain();
    source.buffer = sound;
    level.gain.value = VOLUME * gain;
    source.connect(level).connect(audio.destination);
    source.start(audio.currentTime + delay);
  }
}

/** The burst and the sound on every quick click anywhere on the page; not on press-and-hold or drags. The burst skips
 *  reduced motion; the sound stays. */
export function clickBursts() {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let down: { x: number; y: number; at: number } | undefined;
  document.addEventListener('pointerdown', (event) => {
    down = event.button === 0 ? { x: event.clientX, y: event.clientY, at: performance.now() } : undefined;
  });
  document.addEventListener('pointerup', (event) => {
    if (!down || event.button !== 0) return;
    const quick = performance.now() - down.at < QUICK;
    const steady = Math.hypot(event.clientX - down.x, event.clientY - down.y) < STEADY;
    down = undefined;
    if (!quick || !steady) return;
    playClick();
    if (!still.matches) burst(event.clientX, event.clientY);
  });
}
