// Under the sea: what it sounds like. On the beach, waves; then the splash and the closing over; then the
// muffled world: the car a hum far down, water going by, bubbles, the tick and crackle of a living reef, kelp
// creaking, the wreck's timbers, a drowned bell, and out at the blue edge the whale and her calf, singing to
// each other across the water. All of it is made here (soundscape-synth.ts).
import { Synth, type Loop, type Rig } from './soundscape-synth';
import { env } from './env';
import type { CarView } from './land';
import { SHORE, type SeaPlan } from './trip-sea-plan';
import type { Touched } from './trip-sea-touch';
import type { Guests } from './trip-sea-whale';

type Audio = { scapeRig(): Rig | null; setBedMuffle(closed: number, hush: number, echo?: number): void };
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** Notes that sit in the trip's music (trips.ts, C lydian and its neighbours) whatever it is playing. */
const NOTES = [392, 440, 493.88, 587.33, 659.25, 783.99];

export class SeaSound {
  private syn: Synth | null = null;
  /** Everything out in the water goes through this: dull, and duller with the window up. */
  private wet!: BiquadFilterNode;
  private air!: GainNode;
  private near!: GainNode;
  private beds: Record<string, Loop> = {};
  private mixAt = 0;
  private next: Record<string, number> = {};
  private prevWin = 0;
  private motor: { hz: AudioParam; g: GainNode } | null = null;
  private was = 0;
  private sang = -1e9;
  /** How often each thing has sounded, and the beds' levels (for the tests). */
  readonly heard: Record<string, number> = {};
  readonly levels: Record<string, number> = {};
  constructor(private plan: SeaPlan, private guests: Guests) {}

  private get audio(): Audio | undefined {
    return (window as unknown as { __rt?: { audio?: Audio } }).__rt?.audio;
  }
  private build(rig: Rig): void {
    const S = (this.syn = new Synth(rig));
    this.wet = S.filter('lowpass', 1500, 0.6);
    this.wet.connect(rig.out);
    this.air = S.gain(1);
    this.air.connect(rig.out);
    this.near = S.gain(1);
    this.near.connect(rig.out);
    this.beds = {
      surf: S.loop('lowpass', 800, 0.4, this.air, 0, 0.35),
      hiss: S.loop('highpass', 2400, 0.4, this.air, 0.4, 0.5),
      deep: S.loop('lowpass', 130, 0.7, this.wet, 0.2),
      flow: S.loop('bandpass', 340, 0.9, this.wet, 0.6, 0.3),
      hand: S.loop('bandpass', 620, 1.2, this.wet, 0.8, 0.45),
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
  /** One bubble: a short round note going up. */
  private blip(size: number, peak: number, pan: number, delay = 0, to: AudioNode = this.wet): void {
    const f = 260 + 900 * (1 - size);
    this.syn!.tone({ freq: f, freqTo: f * rand(1.5, 2.1), dur: 0.05 + 0.09 * size, attack: 0.006, peak, pan, delay, to });
  }

  touch(k: Touched, pan: number, n: number): void {
    this.note(k);
    const S = this.syn;
    if (!S) return;
    if (k === 'bubble') for (let i = 0; i < 12; i++) this.blip(Math.random(), rand(0.02, 0.05), pan + rand(-0.2, 0.2), i * rand(0.02, 0.05), this.near);
    else if (k === 'kelp') S.puff({ type: 'bandpass', freq: 900, freqTo: 320, q: 0.9, dur: 0.5, attack: 0.08, peak: 0.07, pan, to: this.near });
    else if (k === 'anemone') {
      const f = NOTES[n % NOTES.length] * 2;
      S.tone({ freq: f, freqTo: f * 0.75, dur: 0.3, attack: 0.01, peak: 0.03, pan, to: this.near });
      this.blip(0.4, 0.03, pan, 0.12, this.near);
    } else for (const [i, f] of [587.33, 783.99, 880].entries()) S.tone({ freq: f, dur: 0.7, attack: 0.02, peak: 0.025, pan, delay: i * 0.09, to: this.near });
  }

  /** The whale: a long low call that slides and breaks upward, and its echo off the deep. */
  private sing(pan: number, k: number, up: number): void {
    const S = this.syn!;
    const f = NOTES[Math.floor(rand(0, 3))] * 0.25 * up;
    let at = 0;
    for (const [a, b, len] of [[1, 1.5, 1.9], [1.5, 1.33, 1.3], [1.33, 0.75, 2.3]]) {
      for (let e = 0; e < 3; e++)
        for (const [m, p] of [[1, 0.075], [2, 0.03], [3, 0.012]])
          S.tone({ freq: f * a * m, freqTo: f * b * m, dur: len * (1 + e * 0.2), attack: 0.35 + e * 0.2, peak: p * k * Math.pow(0.4, e), pan: e % 2 ? -pan * 0.6 : pan, delay: at + e * 0.9, to: this.wet });
      at += len * 0.82;
    }
  }

  update(dt: number, car: CarView, under: number, handK: number): void {
    if (!this.syn) {
      const rig = this.audio?.scapeRig();
      if (!rig) return;
      this.build(rig);
    }
    const S = this.syn!, now = S.now, closed = env.window;
    const vel = dt > 0 ? (closed - this.prevWin) / dt : 0;
    this.prevWin = closed;
    const p = this.plan.placeAt(car.s);
    // The way in: the splash as the bow meets the water, then the rush of it closing over.
    if (this.was <= 0.02 && under > 0.02 && car.s < SHORE + 90) {
      this.note('splash');
      S.puff({ type: 'lowpass', freq: 3200, freqTo: 240, q: 0.5, dur: 2.2, attack: 0.05, peak: 0.24, pan: 0.2, to: this.near });
      S.puff({ type: 'highpass', freq: 2600, freqTo: 900, q: 0.5, dur: 0.9, attack: 0.02, peak: 0.09, pan: 0.4, to: this.air });
      for (let i = 0; i < 26; i++) this.blip(Math.random(), rand(0.012, 0.035), rand(-0.5, 0.9), 0.5 + i * rand(0.05, 0.12), this.near);
    }
    this.was = under;
    if (now >= this.mixAt) {
      this.mixAt = now + 0.1;
      const sp = clamp(car.speed / 12, 0, 1.3);
      this.wet.frequency.setTargetAtTime(1700 * Math.pow(0.22, closed), now, 0.2);
      this.air.gain.setTargetAtTime((1 - under) * (1 - 0.7 * closed), now, 0.25);
      // (The car's own noise goes down to a hum: under water there is no wind.)
      this.audio?.setBedMuffle(Math.max(closed, 0.85 * under), 0.55 * under, 0);
      const shore = clamp((car.s - 10) / 190);
      this.set('surf', 0.09 * shore * (0.55 + 0.45 * Math.sin(now * 1.0)));
      this.set('hiss', 0.03 * shore * (0.5 + 0.5 * Math.sin(now * 1.0 - 0.9)));
      this.set('deep', under * (0.05 + 0.03 * sp));
      this.set('flow', under * 0.035 * sp * (0.8 + 0.2 * Math.sin(now * 0.5)));
      this.set('hand', under * 0.05 * handK * (1 - closed));
      this.motor!.g.gain.setTargetAtTime(Math.abs(vel) > 0.01 ? 0.02 : 0, now, 0.05);
      this.motor!.hz.setTargetAtTime(vel > 0 ? 165 : 128, now, 0.1);
    }
    if (under < 0.05) {
      if (this.due('gull', 0.12)) for (let i = 0; i < 3; i++) S.tone({ wave: 'triangle', freq: 1500, freqTo: 1050, dur: 0.28, attack: 0.03, peak: 0.014, pan: rand(-0.3, 0.8), delay: i * 0.34, to: this.air });
      return;
    }
    if (this.due('bubbles', 0.5)) for (let i = 0, n = 3 + Math.floor(rand(0, 6)); i < n; i++) this.blip(Math.random(), rand(0.012, 0.035), rand(-0.6, 0.9), i * rand(0.05, 0.13));
    // The reef's own crackle: thousands of small claws.
    const alive = p.kind === 'coral' ? 1 : p.kind === 'kelp' ? 0.4 : p.kind === 'edge' ? 0.3 : 0.12;
    if (this.due('crackle', 5 * alive)) for (let i = 0; i < 3; i++) S.puff({ type: 'bandpass', freq: rand(1900, 3600), q: 5, dur: 0.012, attack: 0.001, peak: rand(0.01, 0.035), pan: rand(-0.8, 0.9), delay: rand(0, 0.25), to: this.wet });
    if (p.kind === 'kelp' && this.due('creak', 0.14)) S.tone({ wave: 'triangle', freq: rand(120, 170), freqTo: rand(90, 200), dur: 0.8, attack: 0.2, peak: 0.02, pan: rand(-0.4, 0.8), to: this.wet });
    // The city's bell, swung by the slow water; the wreck's timbers.
    if (p.kind === 'city' && this.due('bell', 0.07)) for (const [m, a, d] of [[1, 0.05, 4.5], [2.02, 0.022, 2.8], [2.98, 0.01, 1.8], [0.5, 0.03, 5]]) S.tone({ freq: 293.66 * m, dur: d, attack: 0.02, peak: a, pan: 0.5, to: this.wet });
    if (p.kind === 'wreck' && this.due('timber', 0.13)) S.tone({ wave: 'sawtooth', freq: rand(60, 85), freqTo: rand(52, 100), dur: 1.3, attack: 0.3, peak: 0.022, pan: 0.5, to: this.wet });
    if (p.kind === 'jelly' && this.due('chime', 0.3)) S.tone({ freq: NOTES[Math.floor(rand(0, 6))] * 2, dur: 2.4, attack: 0.3, peak: 0.012, pan: rand(-0.6, 0.9), to: this.wet });
    // The whales. Far off and rare anywhere in the deep; close and answering at the edge.
    const w = this.guests.at('whale');
    if (w && now - this.sang > 10) {
      this.sang = now;
      const o = Math.hypot(w.x - car.x, w.z - car.z), k = clamp(1.25 - o / 95, 0.25, 1);
      this.note('song');
      this.sing(0.5, k, 1);
      if (Math.random() < 0.7) setTimeout(() => this.guests.at('calf') && (this.note('answer'), this.sing(0.75, k * 0.45, 2.24)), 5200);
    } else if (!w && this.due('far song', 0.012)) this.sing(rand(-0.6, 0.8), 0.16, 1);
  }
}
