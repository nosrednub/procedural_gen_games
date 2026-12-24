// On the moon: what it sounds like. On the mountain an evening wind; it thins as the ramp goes up through the
// cloud, and then it is quiet: the car heard only from inside, a soft thud through the wheels where it comes down
// off a crest, now and then a few far radio beeps. What the hand touches rings. In the canyon the crystals hum to
// themselves; the town has its train and its rockets, felt more than heard; and on the far side there is the slow
// breath of great wings. All of it is made here (soundscape-synth.ts).
import { Synth, type Loop, type Rig } from './soundscape-synth';
import { env } from './env';
import type { CarView } from './land';
import { DOWN, type MoonPlan } from './trip-moon-plan';
import type { Touched } from './trip-moon-touch';
import type { Townfolk } from './trip-moon-town';
import type { Luna } from './trip-moon-far';

type Audio = { scapeRig(): Rig | null; setBedMuffle(closed: number, hush: number, echo?: number): void };
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** Notes that sit in the trip's music (trips.ts, D lydian and its neighbours) whatever it is playing. */
const NOTES = [587.33, 659.25, 739.99, 880, 987.77, 1174.66, 1318.5, 1479.98];

export class MoonSound {
  private syn: Synth | null = null;
  /** Through the car's body: dull. And what is near the window. */
  private body!: BiquadFilterNode;
  private near!: GainNode;
  private beds: Record<string, Loop> = {};
  private mixAt = 0;
  private next: Record<string, number> = {};
  private prevWin = 0;
  private motor: { hz: AudioParam; g: GainNode } | null = null;
  /** How often each thing has sounded, and the beds' levels (for the tests). */
  readonly heard: Record<string, number> = {};
  readonly levels: Record<string, number> = {};
  constructor(private plan: MoonPlan, private town: Townfolk, private luna: Luna) {}

  private get audio(): Audio | undefined {
    return (window as unknown as { __rt?: { audio?: Audio } }).__rt?.audio;
  }
  private build(rig: Rig): void {
    const S = (this.syn = new Synth(rig));
    this.body = S.filter('lowpass', 420, 0.6);
    this.body.connect(rig.out);
    this.near = S.gain(1);
    this.near.connect(rig.out);
    this.beds = {
      wind: S.loop('bandpass', 520, 0.5, this.near, 0.4, 0.4),
      hum: S.loop('lowpass', 95, 0.7, this.body, 0),
      fire: S.loop('lowpass', 180, 0.6, this.body, 0.4, 0.4),
      dust: S.loop('highpass', 3200, 0.5, this.near, 0.7, 0.4),
    };
    const o = rig.ctx.createOscillator();
    o.type = 'sawtooth';
    const g = S.gain(0);
    o.connect(S.filter('lowpass', 420, 1)).connect(g).connect(this.near);
    o.start();
    this.motor = { hz: o.frequency, g };
  }
  private set(k: string, v: number): void {
    this.levels[k] = v;
    this.beds[k].g.gain.setTargetAtTime(v, this.syn!.now, 0.3);
  }
  private note(k: string): void {
    this.heard[k] = (this.heard[k] ?? 0) + 1;
  }
  private due(k: string, perSec: number): boolean {
    const now = this.syn!.now;
    if (perSec <= 0) return false;
    if (this.next[k] === undefined) this.next[k] = now + rand(0.2, 1) / perSec;
    if (now < this.next[k]) return false;
    this.next[k] = now + rand(0.5, 1.6) / perSec;
    this.note(k);
    return true;
  }
  /** A struck crystal: a clear note and two that aren't quite in tune with it, dying slowly. */
  private bell(f: number, peak: number, pan: number, delay = 0, long = 1): void {
    for (const [m, a, d] of [[1, 1, 3.4], [2.76, 0.32, 1.7], [5.4, 0.12, 0.7], [1.004, 0.6, 3]]) this.syn!.tone({ freq: f * m, dur: d * long, attack: 0.004, peak: peak * a, pan, delay, to: this.near });
  }

  touch(k: Touched, pan: number, n: number): void {
    this.note(k);
    const S = this.syn;
    // (Not every one the hand passes: it is a quiet place, and a note wants room to die away in.)
    if (!S || S.now < (this.next[k] ?? 0)) return;
    this.next[k] = S.now + (k === 'crystal' ? rand(0.9, 1.5) : 0.4);
    this.note(`${k} heard`);
    if (k === 'crystal') {
      const f = NOTES[n % NOTES.length];
      this.bell(f, 0.05, pan);
      // (And the canyon answers, further and further off.)
      for (let i = 1; i < 4; i++) this.bell(f * [1, 1.5, 0.75, 2][i], 0.016 / i, pan * (i % 2 ? -0.7 : 0.8), i * 0.38, 0.7);
    } else if (k === 'lamp') this.bell(NOTES[n % 6] / 2, 0.026, pan, 0, 0.35);
    else {
      S.puff({ type: 'lowpass', freq: 700, freqTo: 240, q: 0.6, dur: 0.12, attack: 0.004, peak: 0.07, pan, to: this.near });
      S.tone({ freq: NOTES[n % 5] / 2, freqTo: NOTES[n % 5] * 0.53, dur: 0.9, attack: 0.02, peak: 0.024, pan, to: this.near });
    }
  }
  /** The cable's lamps, coming on one after another. */
  light(delay: number, n: number): void {
    if (!this.syn || delay > 2.4) return;
    this.syn.tone({ freq: NOTES[n % 6], dur: 0.5, attack: 0.01, peak: 0.009, pan: clamp(0.2 + delay * 0.3), delay, to: this.near });
  }
  /** The car comes down off a crest: felt in the seat. */
  thud(k: number): void {
    this.note('thud');
    const S = this.syn;
    if (!S) return;
    S.tone({ freq: 74, freqTo: 44, dur: 0.34, attack: 0.008, peak: 0.1 * k, pan: 0, to: this.body });
    S.puff({ type: 'lowpass', freq: 260, freqTo: 90, q: 0.5, dur: 0.22, attack: 0.006, peak: 0.07 * k, pan: 0, delay: 0.06, to: this.body });
  }
  /** Something in the town, or she. */
  event(k: 'launch' | 'land' | 'touchdown' | 'train' | 'wake' | 'beat', v = 1): void {
    this.note(k);
    const S = this.syn;
    if (!S) return;
    if (k === 'train') for (const [i, f] of [440, 554.37].entries()) S.tone({ freq: f, dur: 0.7, attack: 0.03, peak: 0.014, pan: 0.6, delay: i * 0.24, to: this.near });
    else if (k === 'touchdown') this.thud(0.7), this.bell(440, 0.012, 0.6, 0.5, 0.6);
    else if (k === 'wake') for (const [i, f] of [146.83, 220, 293.66, 369.99].entries()) S.tone({ freq: f, dur: 6 - i * 0.6, attack: 1.4 + i * 0.4, peak: 0.026, pan: 0.3, delay: i * 0.5, to: this.near });
    else if (k === 'beat' && v > 0.05) S.puff({ type: 'lowpass', freq: 300, freqTo: 110, q: 0.5, dur: 1.7, attack: 0.6, peak: 0.09 * v, pan: 0.3, to: this.near });
  }

  update(dt: number, car: CarView, dusk: number, space: number, trailing: boolean): void {
    if (!this.syn) {
      const rig = this.audio?.scapeRig();
      if (!rig) return;
      this.build(rig);
    }
    const S = this.syn!, now = S.now, closed = env.window;
    const vel = dt > 0 ? (closed - this.prevWin) / dt : 0;
    this.prevWin = closed;
    const p = this.plan.placeAt(car.s);
    if (now >= this.mixAt) {
      this.mixAt = now + 0.1;
      const sp = clamp(car.speed / 12, 0, 1.3);
      this.near.gain.setTargetAtTime(1 - 0.75 * closed, now, 0.2);
      // (Where there is no air the car is heard only through its own floor.)
      this.audio?.setBedMuffle(Math.max(closed, 0.9 * space), 0.6 * space, 0);
      this.set('wind', dusk * (0.02 + 0.03 * sp) * (0.8 + 0.2 * Math.sin(now * 0.7)));
      this.set('hum', space * (0.035 + 0.045 * sp));
      const t = this.town.now;
      this.set('fire', t.town && (t.up || t.down) ? 0.085 : 0);
      this.set('dust', trailing ? 0.012 * sp : 0);
      this.motor!.g.gain.setTargetAtTime(Math.abs(vel) > 0.01 ? 0.02 : 0, now, 0.05);
      this.motor!.hz.setTargetAtTime(vel > 0 ? 165 : 128, now, 0.1);
    }
    if (space < 0.5) return;
    // Somebody's radio, a long way off: three or four small notes, and a breath of its hiss.
    if (this.due('radio', p.kind === 'landing' ? 0.06 : 0.025)) {
      const n = 3 + Math.floor(Math.random() * 3), pan = rand(-0.4, 0.7);
      S.puff({ type: 'bandpass', freq: 2400, q: 1.2, dur: 0.12 * n + 0.4, attack: 0.05, peak: 0.006, pan, to: this.near });
      for (let i = 0; i < n; i++) S.tone({ freq: [1174.66, 1318.5, 1760][Math.floor(Math.random() * 3)], dur: 0.08, attack: 0.008, peak: 0.009, pan, delay: 0.1 + i * 0.14, to: this.near });
    }
    // The crystals, to themselves.
    if (p.kind === 'canyon' && this.due('canyon', 0.3)) this.bell(NOTES[Math.floor(rand(0, 8))] * (Math.random() < 0.4 ? 0.5 : 1), rand(0.004, 0.011), rand(-0.8, 0.9), 0, 1.3);
    if (p.kind === 'far' && car.s > DOWN && !this.luna.on && this.due('star', 0.05)) this.bell(NOTES[5 + Math.floor(rand(0, 3))] * 2, 0.005, rand(-0.5, 0.9));
  }
}
