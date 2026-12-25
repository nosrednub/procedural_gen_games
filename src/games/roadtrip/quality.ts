// How much the frame draws: a governor that keeps the frames on time on any device, phone or desktop.
//
// Two ladders, each a step at a time:
// - the picture's (GPU) ladder: the world's render resolution, its antialiasing, the sun's shadow map,
//   how far the grass reaches and how thick it stands;
// - the work's (CPU) ladder: how many trees are whole 3D trees rather than painted cards, and how much
//   of each frame may go to building the land ahead.
// Each second it looks at the last frames. Frames missing the display's beat step a ladder down: the
// work's when the frame's own work (the script's ms) explains the lateness, the picture's when it
// doesn't (the GPU is behind). Frames comfortably on time for a good while step back up, the picture
// first; a step up that had to come back down waits three times as long before it's tried again, so
// it settles and never pumps.
//
// ?quality=high | med | low (or the same on the tablet, remembered) fixes the level; ?quality=auto (the default) lets the governor choose.
// On battery and running low (where the browser says so), it keeps to the middle rungs.
// The tests' ?manual pages draw only when stepped, so they stay at high unless asked otherwise.

/** One rung of the picture's ladder. */
export interface Picture {
  /** The world's render resolution, as a fraction of the screen's. */
  scale: number;
  /** Antialiasing samples for the world (leaves and grass use alpha-to-coverage). */
  msaa: number;
  /** ...and for the child's arm (its three layers: a phone's GPU feels these). */
  armMsaa: number;
  /** ...and its lower cabin's layer in half floats (else 8 bits: a dither step off here and there, less memory). */
  lowerFloat: boolean;
  /** The sun's shadow map (px a side). */
  shadow: number;
  /** Grass: the share of clumps drawn, and where the blades fade (m). */
  grass: number;
  grassFade: [number, number];
}

/** One rung of the work's ladder. */
export interface Work {
  /** At most this many whole 3D trees and shrubs (the rest are painted cards). */
  trees: number;
  shrubs: number;
  /** ms of each frame the land may spend building (more when the near ground is behind). */
  build: number;
}

export const PICTURE: Picture[] = [
  { scale: 0.5, msaa: 0, armMsaa: 2, lowerFloat: false, shadow: 1024, grass: 0.45, grassFade: [22, 36] },
  { scale: 0.62, msaa: 0, armMsaa: 2, lowerFloat: false, shadow: 1024, grass: 0.6, grassFade: [28, 44] },
  { scale: 0.75, msaa: 2, armMsaa: 4, lowerFloat: false, shadow: 1024, grass: 0.75, grassFade: [32, 52] },
  { scale: 0.87, msaa: 4, armMsaa: 4, lowerFloat: true, shadow: 2048, grass: 0.9, grassFade: [38, 60] },
  { scale: 1, msaa: 4, armMsaa: 4, lowerFloat: true, shadow: 2048, grass: 1, grassFade: [42, 68] },
];
export const WORK: Work[] = [
  { trees: 200, shrubs: 160, build: 2 },
  { trees: 350, shrubs: 300, build: 3 },
  { trees: 550, shrubs: 480, build: 4 },
  { trees: 800, shrubs: 700, build: 6 },
];
const TOP_P = PICTURE.length - 1;
const TOP_W = WORK.length - 1;

/** The named levels ?quality= can fix: [picture, work]. */
export const NAMED: Record<string, [number, number]> = { high: [TOP_P, TOP_W], med: [2, 2], low: [1, 1], lowest: [0, 0] };

/** What a frame cost: its interval (ms, from the display) and the script's own work in it (ms). */
export interface FrameSample {
  interval: number;
  work: number;
}

export interface QualityState {
  mode: 'auto' | 'fixed';
  picture: number;
  work: number;
  /** The display's beat as measured (ms), and the target the frames are held to. */
  beat: number;
  /** Share of late frames over the last two seconds, and the script's median work (ms). */
  late: number;
  workMs: number;
  /** Changes so far (each a step on a ladder). */
  changes: number;
  /** Why the last change was made. */
  last: string;
}

const N = 240;

export class Quality {
  picture: number;
  work: number;
  mode: 'auto' | 'fixed';
  /** Called with the new settings whenever a level changes (and once at the start). */
  onChange: (p: Picture, w: Work) => void = () => {};
  private iv = new Float32Array(N);
  private wk = new Float32Array(N);
  private n = 0;
  private head = 0;
  /** Seconds of frames since the last change (none counted for a moment after one: things settle). */
  private since = 0;
  private tick = 0;
  /** Seconds the frames have been comfortably on time. */
  private calm = 0;
  /** How long to wait before trying each rung again after it failed (s), per ladder. */
  private waitP = new Float32Array(PICTURE.length).fill(30);
  private waitW = new Float32Array(WORK.length).fill(30);
  /** Seconds in a row the frames have been too late (one bad second, a hitch, isn't enough). */
  private behind = 0;
  /** When each rung was last left for being too slow (s on the governor's clock), per ladder. */
  private failP = new Float32Array(PICTURE.length).fill(-1e9);
  private failW = new Float32Array(WORK.length).fill(-1e9);
  /** The last step up, to tell if it failed. */
  private rose: { ladder: 'p' | 'w'; at: number } | null = null;
  private clock = 0;
  private beat = 16.7;
  private lateK = 0;
  private workMed = 0;
  private changes = 0;
  private last = 'start';
  private sorted = new Float32Array(N);

  constructor(private opts: { level?: string | null; coarse: boolean; manual: boolean }) {
    [this.mode, this.picture, this.work] = this.start(opts.level);
  }

  private start(level?: string | null): ['auto' | 'fixed', number, number] {
    const { manual, coarse } = this.opts;
    const named = level && NAMED[level];
    return [named || (manual && level !== 'auto') ? 'fixed' : 'auto', ...(named || (manual || !coarse ? NAMED.high : ([3, 2] as [number, number])))];
  }

  /** The player chose a level (one of NAMED), or '' to leave it to the governor: at once. */
  choose(level: string): void {
    const [mode, p, w] = this.start(level || 'auto');
    this.mode = mode;
    this.behind = this.calm = 0;
    this.rose = null;
    this.set(mode === 'auto' ? Math.min(p, this.capP) : p, mode === 'auto' ? Math.min(w, this.capW) : w, 'chosen');
  }

  get settings(): [Picture, Work] {
    return [PICTURE[this.picture], WORK[this.work]];
  }

  get state(): QualityState {
    return { mode: this.mode, picture: this.picture, work: this.work, beat: +this.beat.toFixed(2), late: +this.lateK.toFixed(3), workMs: +this.workMed.toFixed(2), changes: this.changes, last: this.last };
  }

  /** The highest rungs it may climb to (lower while saving the battery). */
  private capP = TOP_P;
  private capW = TOP_W;
  /** Saving the battery (on battery and low): keep to the middle rungs. (Not when the level was fixed by ?quality=.) */
  saver(on: boolean): void {
    this.capP = on ? NAMED.med[0] : TOP_P;
    this.capW = on ? NAMED.med[1] : TOP_W;
    if (this.mode !== 'auto') return;
    if (this.picture > this.capP || this.work > this.capW) this.set(Math.min(this.picture, this.capP), Math.min(this.work, this.capW), 'saving the battery');
  }

  /** Set the levels outright (the tests; a fixed ?quality=). */
  set(picture: number, work: number, why = 'set'): void {
    picture = Math.max(0, Math.min(TOP_P, picture));
    work = Math.max(0, Math.min(TOP_W, work));
    if (picture === this.picture && work === this.work) return;
    this.picture = picture;
    this.work = work;
    this.changed(why);
  }

  private changed(why: string): void {
    this.changes++;
    this.last = why;
    this.since = 0;
    this.calm = 0;
    this.n = 0;
    this.onChange(PICTURE[this.picture], WORK[this.work]);
  }

  /**
   * A frame was shown: its interval and the script's work in it (ms). Frames after a pause (a hidden
   * tab, a stop to compile) don't count.
   */
  frame(interval: number, work: number): void {
    if (!(interval > 0) || interval > 250) return;
    const dt = interval / 1000;
    this.clock += dt;
    this.since += dt;
    // (A moment to settle after a change: new targets, new shaders, the land catching up.)
    if (this.since < 1.5) return;
    this.iv[this.head] = interval;
    this.wk[this.head] = work;
    this.head = (this.head + 1) % N;
    if (this.n < N) this.n++;
    this.tick += dt;
    if (this.tick < 1) return;
    this.tick = 0;
    this.decide();
  }

  /** The p-th fraction of the last `count` samples of `a`. */
  private pct(a: Float32Array, count: number, p: number): number {
    const m = Math.min(count, this.n);
    if (!m) return 0;
    for (let i = 0; i < m; i++) this.sorted[i] = a[(this.head - 1 - i + N) % N];
    const s = this.sorted.subarray(0, m).sort();
    return s[Math.min(m - 1, Math.floor(m * p))];
  }

  private decide(): void {
    // The beat the frames are held to: 60 a second (a little either side, as the display's own runs).
    // Never faster: on a 120 Hz screen a frame of 16.7 ms is on time, not late; and never slower: a
    // device that only ever manages 30 is behind.
    this.beat = Math.min(17.5, Math.max(15.5, this.pct(this.iv, N, 0.1)));
    const recent = Math.min(this.n, Math.round(2000 / this.beat));
    if (recent < 20) return;
    let late = 0;
    for (let i = 0; i < recent; i++) if (this.iv[(this.head - 1 - i + N) % N] > this.beat * 1.35) late++;
    this.lateK = late / recent;
    this.workMed = this.pct(this.wk, recent, 0.5);
    if (this.mode !== 'auto') return;
    const cpuBound = this.workMed > this.beat * 0.7;
    this.behind = this.lateK > 0.2 ? this.behind + 1 : 0;
    if (this.behind >= 2) {
      this.behind = 0;
      // Too slow: down a step, on the ladder that explains it. (When the script's own work is what makes
      // the frames late, a smaller picture wouldn't help: the picture stays as it is.)
      if (cpuBound && this.work === 0) return;
      const useWork = cpuBound || this.picture === 0;
      if (this.rose && this.clock - this.rose.at < 90) {
        // (The last step up didn't hold: wait three times as long before trying it again.)
        const w = this.rose.ladder === 'p' ? this.waitP : this.waitW;
        const lvl = this.rose.ladder === 'p' ? this.picture : this.work;
        w[lvl] = Math.min(900, w[lvl] * 3);
      }
      this.rose = null;
      if (useWork && this.work > 0) {
        this.failW[this.work] = this.clock;
        this.work--;
        this.changed(`down work: ${Math.round(this.lateK * 100)}% late, script ${this.workMed.toFixed(1)} ms`);
      } else if (this.picture > 0) {
        this.failP[this.picture] = this.clock;
        this.picture--;
        this.changed(`down picture: ${Math.round(this.lateK * 100)}% late, script ${this.workMed.toFixed(1)} ms`);
      }
      return;
    }
    if (this.lateK > 0.2) return;
    // On time with room to spare for a good while: up a step (the picture first), unless that rung
    // failed lately.
    this.calm = this.lateK < 0.03 ? this.calm + 1 : 0;
    if (this.calm < 8) return;
    if (this.picture < this.capP && this.clock - this.failP[this.picture + 1] > this.waitP[this.picture + 1] && this.workMed < this.beat * 0.6) {
      this.picture++;
      this.rose = { ladder: 'p', at: this.clock };
      this.changed('up picture: frames on time');
    } else if (this.work < this.capW && this.clock - this.failW[this.work + 1] > this.waitW[this.work + 1] && this.workMed < this.beat * 0.45) {
      this.work++;
      this.rose = { ladder: 'w', at: this.clock };
      this.changed('up work: frames on time');
    }
  }
}
