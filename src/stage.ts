/**
 * The stage window: the large window the showcase shows while recording, cloning and playing, and the look settings
 * it draws with. showcase.ts puts one over the page; the indicators gallery (indicators.ts) shows each mode on its own.
 */

import logoSvg from './assets/logo_layered.svg?raw';
import { wave, type Level, type Stopper } from './liveWave';
import type { Phase } from './protocol';

/** The look: tune it in the indicators gallery (/indicators.html), then copy the numbers here. */
export const LOOK = {
  bar: 2, // CSS pixels per bar of the waveform, as in the app's own
  gain: 0.8, // on the level: lower leaves loud speech clear of the edges
  height: 26, // the waveform's height, in % of the window's height
  cloneSeconds: 3, // how long "Cloning your voice…" shows
  ripple: 2, // bars (40 ms each) between one sound arc of the logo and the next, outward
  shake: 2, // how far the logo's speaker shakes at full loudness, in the logo's pixels
  alertSeconds: 1, // how long "voice detected" shows before it morphs into the recording window
  introSeconds: 1.4, // the playing intro: the R pops in at the centre, slides left, the speaker comes out from behind it
};

export interface Stage {
  root: HTMLElement;
  /** Shows the window in `mode`, with its title bar and caption, and stops the waveform drawn before. */
  show(mode: Phase, heading: string, caption: string): void;
  /** Pops up "voice detected" for LOOK.alertSeconds, then morphs it into this window and calls `then`, which shows
   *  it. Anything shown or hidden meanwhile cancels the morph. */
  detect(then: () => void): void;
  /** In playing mode: the logo's intro (LOOK.introSeconds), then `then`, which starts the take. Anything shown or
   *  hidden meanwhile cancels it. */
  reveal(then: () => void): void;
  /** Changes only the caption: the next take in the open player. */
  caption(text: string): void;
  /** Between takes: the waveform moves on at its pace and fades out, the logo goes still, and the window stays open. */
  rest(): void;
  /** Starts drawing `level` (see liveWave.ts), with `limit` seconds as the time's end if given; stops the one before. */
  draw(level: Level, limit?: number): void;
  hide(): void;
}

let stages = 0; // each stage's morph needs a view-transition-name of its own

/** A stage window, in `parent`: over the page (fixed, centred) unless `inline`. The player's title bar has a close
 *  button, which calls `onClose`. */
export function createStage(parent: HTMLElement = document.body, inline = false, onClose?: () => void): Stage {
  const name = `stage-${++stages}`;
  // "Voice detected": three marks pop in, then the box morphs into the recording window, both under one
  // view-transition-name, so the browser animates one into the other.
  const alertBox = document.createElement('section');
  alertBox.className = `win stage-alert${inline ? ' inline' : ''}`;
  alertBox.hidden = true;
  alertBox.style.viewTransitionName = name;
  alertBox.innerHTML = `<h2 class="bar">voice.detected</h2>
    <div class="body"><p class="marks" aria-label="Voice detected"><b>!</b><b>!</b><b>!</b></p></div>`;
  parent.append(alertBox);

  const root = document.createElement('section');
  root.style.viewTransitionName = name;
  root.className = `win stage${inline ? ' inline' : ''}`;
  root.hidden = true;
  root.innerHTML = `<h2 class="bar"><span class="stage-title"></span><button type="button" class="close" aria-label="Close"></button></h2>
    <div class="body stage-body">
      <p class="stage-caption"><span class="rec-dot" aria-hidden="true"></span><span class="stage-text"></span></p>
      <div class="stage-row">
        <span class="stage-logo">${logoSvg}</span>
        <canvas class="stage-wave" aria-hidden="true"></canvas>
      </div>
      <span class="stage-time"></span>
      <span class="stage-progress" aria-hidden="true"><b></b></span>
    </div>`;
  parent.append(root);
  const [title, text, canvas, time, fill] = ['.stage-title', '.stage-text', '.stage-wave', '.stage-time', '.stage-progress b'].map(
    (s) => root.querySelector<HTMLElement>(s)!,
  ) as [HTMLElement, HTMLElement, HTMLCanvasElement, HTMLElement, HTMLElement];
  let stop: Stopper | undefined; // the wave being drawn, or being cleared away
  const arcs = [1, 2, 3].map((k) => root.querySelector<SVGGElement>(`.logo-arc${k}`)!);
  const logo = root.querySelector<HTMLElement>('.stage-logo')!;
  const speaker = root.querySelector<SVGGElement>('.logo-speaker')!;
  const letter = root.querySelector<SVGGElement>('.logo-r')!;
  const row = root.querySelector<HTMLElement>('.stage-row')!;
  let intro: Animation[] = [];
  root.querySelector<HTMLButtonElement>('.close')!.onclick = () => onClose?.();

  /** The logo at rest: arcs dim, the speaker in its place. */
  function still() {
    recent = [];
    for (const arc of arcs) arc.style.opacity = '0.12';
    speaker.removeAttribute('transform');
  }
  let recent: number[] = []; // the last bars' heights, newest first, for the arcs
  let shown = 0; // counts what the window showed, so a morph still waiting knows when it's out of date
  let timer = 0;

  /** Lights the logo's arcs with the sound: the inner one with the newest bar, each further one LOOK.ripple bars later,
   *  so the sound seems to travel out of the speaker. The speaker shakes with it, by whole pixels so the art stays crisp:
   *  it sits 2 pixels clear of the R, so a small shake never runs into it. */
  function light(peak: number) {
    const jolt = () => Math.round((Math.random() * 2 - 1) * peak * LOOK.shake);
    speaker.setAttribute('transform', `translate(${jolt()} ${jolt()})`);
    recent = [peak, ...recent].slice(0, 3 * LOOK.ripple + 1);
    arcs.forEach((arc, i) => {
      const p = recent[i * LOOK.ripple] ?? 0;
      arc.style.opacity = String(0.12 + 0.88 * Math.min(1, p * 1.25));
    });
  }

  return {
    root,
    show(mode, heading, caption) {
      shown++;
      clearTimeout(timer);
      for (const a of intro) a.cancel();
      intro = [];
      root.classList.remove('revealing');
      alertBox.hidden = true;
      root.classList.remove('from-alert');
      stop?.();
      stop = undefined;
      root.dataset.mode = mode;
      title.textContent = heading;
      text.textContent = caption;
      time.textContent = '';
      canvas.style.height = `${LOOK.height}vh`;
      logo.style.height = `${LOOK.height * 0.8}vh`;
      still();
      // Restarts the cloning bar's fill each time the window shows, at LOOK.cloneSeconds.
      fill.style.animation = 'none';
      void fill.offsetWidth;
      fill.style.animation = '';
      fill.style.animationDuration = `${LOOK.cloneSeconds}s`;
      root.hidden = false;
    },
    detect(then) {
      this.hide();
      const ticket = ++shown;
      // The marks pop in again each time.
      alertBox.classList.remove('pop');
      void alertBox.offsetWidth;
      alertBox.classList.add('pop');
      alertBox.hidden = false;
      timer = window.setTimeout(() => {
        if (ticket !== shown) return;
        const swap = () => {
          then();
          root.classList.add('from-alert'); // the morph is its entrance: no slide-in on top
        };
        if ('startViewTransition' in document) document.startViewTransition(swap);
        else swap();
      }, LOOK.alertSeconds * 1000);
    },
    reveal(then) {
      const ticket = shown;
      const ms = LOOK.introSeconds * 1000;
      const ease = 'cubic-bezier(0.3, 0, 0.2, 1)';
      root.classList.add('revealing'); // the waveform and the time wait for the take
      // How far the logo's centre is from the row's: the R starts there, in the middle of the window.
      const box = row.getBoundingClientRect();
      const at = logo.getBoundingClientRect();
      const centre = box.left + box.width / 2 - (at.left + at.width / 2);
      intro = [
        // 0 to 30 %: the R pops in, at the centre
        letter.animate(
          [{ transform: 'scale(0)' }, { transform: 'scale(1.15)', offset: 0.7 }, { transform: 'scale(1)' }],
          { duration: 0.3 * ms, easing: 'ease-out', fill: 'backwards' },
        ),
        // 35 to 70 %: the logo slides from the centre to its place
        logo.animate(
          [{ transform: `translateX(${centre}px)` }, { transform: `translateX(${centre}px)`, offset: 0.5, easing: ease },
            { transform: 'none' }],
          { duration: 0.7 * ms, fill: 'backwards' },
        ),
        // 65 to 100 %, once the logo has stopped: the speaker comes out from behind the R, to the right
        speaker.animate(
          [{ transform: 'translateX(-45%)', opacity: 0 }, { transform: 'translateX(-45%)', opacity: 0, offset: 0.65 },
            { transform: 'translateX(-35%)', opacity: 1, offset: 0.72, easing: ease }, { transform: 'none', opacity: 1 }],
          { duration: ms, fill: 'backwards' },
        ),
        // 85 to 100 %: the arcs fade in, to their resting light
        ...arcs.map((arc) =>
          arc.animate([{ opacity: 0 }, { opacity: 0, offset: 0.85 }, { opacity: 0.12 }], { duration: ms, fill: 'backwards' }),
        ),
      ];
      Promise.all(intro.map((a) => a.finished))
        .then(() => {
          if (ticket !== shown) return;
          intro = [];
          root.classList.remove('revealing');
          then();
        })
        .catch(() => {}); // cancelled by a newer show or hide
    },
    caption(caption) {
      text.textContent = caption;
    },
    rest() {
      stop?.finish(); // the next draw, show or hide stops it, even mid-way
      still();
    },
    draw(level, limit) {
      stop?.();
      // A take comes out of the logo's speaker, left to right; the microphone's sound goes in, right to left.
      const playing = root.dataset.mode === 'playing';
      stop = wave(level, canvas, time, {
        limit,
        bar: LOOK.bar,
        gain: LOOK.gain,
        direction: playing ? 'out' : 'in',
        onBar: playing ? light : undefined,
      });
    },
    hide() {
      shown++;
      clearTimeout(timer);
      for (const a of intro) a.cancel();
      intro = [];
      root.classList.remove('revealing');
      alertBox.hidden = true;
      stop?.();
      stop = undefined;
      root.hidden = true;
    },
  };
}
