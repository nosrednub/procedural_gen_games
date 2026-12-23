// Under the mountain: what it sounds like. The hollow air of a great space, water falling somewhere (and close
// by, twice), drips with their echoes, the city's murmur and its bells over the water, crystals that hum as they
// go by and ring when touched. All of it is made here (soundscape-synth.ts), through the window like the rest.
import { Synth, type Loop, type Rig } from './soundscape-synth';
import { env } from './env';
import type { CarView } from './land';
import type { CavernPlan } from './trip-cavern-plan';
import type { Piece, Thing } from './trip-cavern-piece';
import { bored } from './trip-cavern-road';
import { falls } from './trip-cavern-wonders';

type Audio = { scapeRig(): Rig | null; setBedMuffle(closed: number, hush: number, echo?: number): void };
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** The crystals' notes: A minor pentatonic, which sits in the trip's music (trips.ts) whatever it is playing. */
const NOTES = [440, 523.25, 587.33, 659.25, 783.99, 880];

export class CavernSound {
  private syn: Synth | null = null;
  private outLp!: BiquadFilterNode;
  private outG!: GainNode;
  private inside!: GainNode;
  private beds: Record<string, Loop> = {};
  private mixAt = 0;
  private next: Record<string, number> = {};
  private prevWin = 0;
  private motor: { hz: AudioParam; g: GainNode } | null = null;
  private hummed = new Set<Thing>();
  /** How often each thing has sounded, and the beds' levels (for the tests). */
  readonly heard: Record<string, number> = {};
  readonly levels: Record<string, number> = {};
  constructor(private plan: CavernPlan, private near: (s: number) => Piece[]) {}

  private get audio(): Audio | undefined {
    return (window as unknown as { __rt?: { audio?: Audio } }).__rt?.audio;
  }
  private build(rig: Rig): void {
    const S = (this.syn = new Synth(rig));
    this.outLp = S.filter('lowpass', 9000, 0.5);
    this.outG = S.gain(1);
    this.outLp.connect(this.outG).connect(rig.out);
    this.inside = S.gain(1);
    this.inside.connect(rig.out);
    this.beds = {
      air: S.loop('lowpass', 170, 0.7, this.outLp, 0),
      draught: S.loop('bandpass', 420, 1.6, this.outLp, 0.7),
      road: S.loop('lowpass', 520, 0.6, this.outLp, 1.1),
      water: S.loop('lowpass', 900, 0.4, this.outLp, 0.3, 0.55),
      spray: S.loop('highpass', 2600, 0.4, this.outLp, 0.5, 0.5),
      murmur: S.loop('bandpass', 380, 1.3, this.outLp, 0.9, 0.35),
    };
    const o = rig.ctx.createOscillator();
    o.type = 'sawtooth';
    const g = S.gain(0);
    o.connect(S.filter('lowpass', 420, 1)).connect(g).connect(this.inside);
    o.start();
    this.motor = { hz: o.frequency, g };
  }
  private set(k: string, v: number): void {
    this.levels[k] = v;
    this.beds[k].g.gain.setTargetAtTime(v, this.syn!.now, 0.35);
  }
  private due(k: string, perSec: number): boolean {
    const now = this.syn!.now;
    if (perSec <= 0) return false;
    if (this.next[k] === undefined) this.next[k] = now + rand(0.2, 1) / perSec;
    if (now < this.next[k]) return false;
    this.next[k] = now + rand(0.5, 1.6) / perSec;
    this.heard[k] = (this.heard[k] ?? 0) + 1;
    return true;
  }
  /** A tone and what the walls give back of it: fainter, later, from the other side. */
  private echoed(freq: number, freqTo: number | undefined, dur: number, peak: number, pan: number, back: number, times = 3): void {
    for (let i = 0; i <= times; i++)
      this.syn!.tone({ freq, freqTo, dur: dur * (1 + i * 0.3), attack: 0.003 + i * 0.012, peak: peak * Math.pow(0.42, i), pan: i % 2 ? -pan * 0.7 : pan, delay: i * back, to: this.outLp });
  }

  /** The hand on something (trip-cavern-touch.ts): a crystal rings, a cap puffs, the water splashes. */
  touch(t: Thing, pan: number): void {
    const S = this.syn;
    this.heard[t.kind] = (this.heard[t.kind] ?? 0) + 1;
    if (!S) return;
    if (t.kind === 'crystal') {
      const f = NOTES[Math.floor(t.n) % NOTES.length] * 2;
      for (const [m, a, d] of [[1, 0.05, 2.6], [2.76, 0.018, 1.5], [5.4, 0.008, 0.7]]) S.tone({ freq: f * m, dur: d, attack: 0.002, peak: a, pan, to: this.inside });
      this.echoed(f, undefined, 1.6, 0.016, -pan * 0.6, 0.31, 2);
    } else if (t.kind === 'mushroom') {
      S.puff({ type: 'bandpass', freq: 700, freqTo: 260, q: 0.8, dur: 0.32, attack: 0.02, peak: 0.13, pan, to: this.inside });
      S.tone({ freq: 210, freqTo: 330, dur: 0.18, attack: 0.02, peak: 0.03, pan, to: this.inside });
    } else {
      for (let i = 0; i < 7; i++) S.puff({ type: 'bandpass', freq: rand(1200, 3400), q: 0.8, dur: rand(0.08, 0.25), attack: 0.01, peak: rand(0.04, 0.1), pan: pan + rand(-0.2, 0.2), delay: i * rand(0.03, 0.08), to: this.inside });
    }
  }

  update(dt: number, car: CarView): void {
    if (!this.syn) {
      const rig = this.audio?.scapeRig();
      if (!rig) return;
      this.build(rig);
    }
    const S = this.syn!;
    const now = S.now;
    const closed = env.window;
    const vel = dt > 0 ? (closed - this.prevWin) / dt : 0;
    this.prevWin = closed;
    const { plan } = this;
    const p = plan.placeAt(car.s);
    const open = plan.open(p, car.s);
    if (now >= this.mixAt) {
      this.mixAt = now + 0.1;
      const sp = clamp(car.speed / 17, 0, 1.2);
      this.outLp.frequency.setTargetAtTime(9000 * Math.pow(0.08, closed), now, 0.2);
      this.outG.gain.setTargetAtTime(1 - 0.55 * closed, now, 0.3);
      const tube = bored(plan, car.s) ? 1 : 0;
      const small = p.kind === 'crystal' ? 0.6 : 0.3;
      // (The car's own noise comes back off the walls: loud in a passage, a wash in the open.)
      this.audio?.setBedMuffle(closed, 0, tube ? 1 : small);
      this.set('road', 0.06 * sp * (tube ? 1 : small * 0.6));
      this.set('air', 0.05 * open + 0.02);
      this.set('draught', 0.012 * (0.6 + 0.4 * Math.sin(now * 0.21)) * (0.4 + 0.6 * open));
      // The nearest fall: far off a murmur, beside it a roar.
      let near = 0, far = 0;
      for (const q of [p, plan.places[p.i + 1]]) if (q) for (const f of falls(plan, q)) {
        const r = Math.hypot(f.s - car.s, f.d);
        near = Math.max(near, clamp(1 - r / 70));
        far = Math.max(far, clamp(1 - r / 420) * Math.min(1, f.wide / 14));
      }
      const lap = !Number.isNaN(p.water) && p.kind !== 'hall' ? 0.01 * open : 0;
      this.set('water', 0.03 * far * open + 0.12 * near * near + lap);
      this.set('spray', 0.055 * near * near);
      const u = p.kind === 'city' ? open * clamp(Math.min(car.s - p.a, p.b - car.s) / 260) : p.kind === 'hall' ? 0.4 * clamp((car.s - p.b + 260) / 300) : 0;
      this.set('murmur', 0.028 * u * (0.8 + 0.2 * Math.sin(now * 0.9) * Math.sin(now * 0.37)));
      this.levels.city = u;
      this.motor!.g.gain.setTargetAtTime(Math.abs(vel) > 0.01 ? 0.02 : 0, now, 0.05);
      this.motor!.hz.setTargetAtTime(vel > 0 ? 165 : 128, now, 0.1);
    }
    const back = 0.12 + 0.3 * open;
    // Drips: now here, now there, each with its echo.
    if (this.due('drip', p.kind === 'garden' ? 0.35 : 0.55)) {
      const f = rand(700, 1700);
      this.echoed(f, f * 1.5, 0.07, rand(0.012, 0.035), rand(-0.9, 0.9), back);
    }
    // The city: a bell from one of its towers, sometimes answered; a hammer; a boat's knock.
    const u = this.levels.city ?? 0;
    if (u > 0.25 && this.due('bell', 0.13)) {
      const f = [392, 440, 523.25, 587.33][Math.floor(rand(0, 4))];
      const pan = rand(0.1, 0.8);
      const n = Math.floor(rand(1, 4));
      for (let i = 0; i < n; i++)
        for (const [m, a, d] of [[1, 0.016, 3], [2.02, 0.009, 1.8], [2.98, 0.005, 1.1], [0.5, 0.008, 3.4]])
          S.tone({ freq: f * m, dur: d, attack: 0.004, peak: a * u, pan, delay: i * 1.1, to: this.outLp });
    }
    if (u > 0.3 && this.due('hammer', 0.09)) for (let i = 0; i < 4; i++) S.tone({ freq: 1900, freqTo: 1860, dur: 0.12, attack: 0.001, peak: 0.006 * u, pan: 0.5, delay: i * 0.34, to: this.outLp });
    // The garden: small soft pipes, as if the caps breathed; a frog-like croak far in.
    if (p.kind === 'garden' && open > 0.5 && this.due('pipe', 0.4)) {
      const f = NOTES[Math.floor(rand(0, 5))];
      S.tone({ wave: 'triangle', freq: f, freqTo: f * 1.03, dur: rand(0.5, 1.1), attack: 0.12, peak: 0.012, pan: rand(-0.2, 0.9), to: this.outLp });
    }
    // The lake: a fish turning at the surface.
    if (p.kind === 'lake' && open > 0.5 && this.due('fish', 0.16)) S.puff({ type: 'bandpass', freq: 700, freqTo: 350, q: 1.6, dur: 0.22, attack: 0.02, peak: 0.05, pan: rand(0.1, 0.9), to: this.outLp });
    // Crystals hum as they come by.
    for (const q of this.near(car.s)) for (const t of q.things) {
      if (t.kind !== 'crystal' || Math.abs(t.s - car.s - 3) > 1.5 || this.hummed.has(t)) continue;
      this.hummed.add(t);
      const f = NOTES[Math.floor(t.n) % NOTES.length];
      S.tone({ freq: f, dur: 1.5, attack: 0.5, peak: 0.013, pan: 0.5, to: this.outLp });
      this.heard.hum = (this.heard.hum ?? 0) + 1;
    }
    if (this.hummed.size > 300) this.hummed.clear();
  }
}
