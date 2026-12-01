// All sound is synthesised here with the Web Audio API: no audio files.
// Wind and footsteps are filtered noise; the music is a tiny generative
// composer that picks notes from scales and hands them to synth instruments.

import { RNG } from './rng';

/** The only thing the composer knows about sound. A Web MIDI output could implement this too. */
export interface Instrument {
  noteOn(midi: number, when: number, dur: number, vel: number): void;
}

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

// ---------------------------------------------------------------- instruments

/** Soft sustained chords: two slightly detuned triangles make a slow "chorus" shimmer. */
class Pad implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode) {}

  noteOn(midi: number, when: number, dur: number, vel: number): void {
    const { ctx } = this;
    const f = mtof(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1200;
    const env = ctx.createGain();
    const attackEnd = when + 2;
    const holdEnd = Math.max(attackEnd, when + dur);
    const end = holdEnd + 2.5;
    // Envelope: slow fade in, hold, slow fade out.
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(vel * 0.09, attackEnd);
    env.gain.setValueAtTime(vel * 0.09, holdEnd);
    env.gain.linearRampToValueAtTime(0, end);
    lp.connect(env).connect(this.out);

    const quiet = ctx.createGain();
    quiet.gain.value = 0.15;
    quiet.connect(lp);
    const oscs: OscillatorNode[] = [];
    const add = (type: OscillatorType, freq: number, dest: AudioNode) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.connect(dest);
      o.start(when);
      o.stop(end + 0.1);
      oscs.push(o);
    };
    add('triangle', f, lp);
    add('triangle', f * 1.004, lp); // detune by 0.4%: beating = movement
    add('sine', f * 2, quiet); // faint octave for air
    oscs[0].onended = () => {
      // Tidy up the graph so finished notes can be garbage collected.
      oscs.forEach((o) => o.disconnect());
      quiet.disconnect();
      lp.disconnect();
      env.disconnect();
    };
  }
}

/** Music-box bell using FM synthesis: a modulator wobbles the carrier's pitch, adding bright overtones that fade. */
class Bell implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode, private rng: RNG) {}

  noteOn(midi: number, when: number, _dur: number, vel: number): void {
    const { ctx } = this;
    const f = mtof(midi);
    const carrier = ctx.createOscillator();
    carrier.frequency.value = f;
    const mod = ctx.createOscillator();
    mod.frequency.value = f * 3.01; // slightly inharmonic ratio = metallic
    const depth = ctx.createGain();
    // Modulation depth starts big (bright strike) and dies away (pure tone).
    depth.gain.setValueAtTime(f * 1.5, when);
    depth.gain.linearRampToValueAtTime(0, when + 0.6);
    mod.connect(depth).connect(carrier.frequency);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(vel * 0.22, when + 0.005);
    env.gain.exponentialRampToValueAtTime(0.001, when + 2.8);
    const pan = ctx.createStereoPanner();
    pan.pan.value = this.rng.range(-0.4, 0.4);
    carrier.connect(env).connect(pan).connect(this.out);

    carrier.start(when);
    mod.start(when);
    carrier.stop(when + 2.9);
    mod.stop(when + 2.9);
    carrier.onended = () => {
      mod.disconnect();
      depth.disconnect();
      carrier.disconnect();
      env.disconnect();
      pan.disconnect();
    };
  }
}

/** Low, slow sine bass with a touch of triangle for warmth. */
class Bass implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode) {}

  noteOn(midi: number, when: number, dur: number, vel: number): void {
    const { ctx } = this;
    const f = mtof(midi);
    const env = ctx.createGain();
    const end = when + dur + 1.5;
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(vel * 0.2, when + 0.3);
    env.gain.setValueAtTime(vel * 0.2, Math.max(when + 0.3, when + dur));
    env.gain.linearRampToValueAtTime(0, end);
    env.connect(this.out);
    const tri = ctx.createGain();
    tri.gain.value = 0.25;
    tri.connect(env);
    const a = ctx.createOscillator();
    a.type = 'sine';
    a.frequency.value = f;
    a.connect(env);
    const b = ctx.createOscillator();
    b.type = 'triangle';
    b.frequency.value = f;
    b.connect(tri);
    for (const o of [a, b]) {
      o.start(when);
      o.stop(end + 0.1);
    }
    a.onended = () => {
      b.disconnect();
      a.disconnect();
      tri.disconnect();
      env.disconnect();
    };
  }
}

// ------------------------------------------------------------------- composer

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const PENTA = [0, 2, 4, 7, 9];
const PROGRESSIONS = [
  [0, 5, 3, 4],
  [0, 3, 5, 4],
  [5, 3, 0, 4],
  [0, 2, 3, 4],
  [3, 0, 4, 5],
];

/** Decides which notes to play. It never touches audio nodes, only Instrument.noteOn. */
class Composer {
  private rng: RNG;
  private root: number;
  readonly beat: number;
  private prog: number[];
  private melodyIdx = 4;
  private restBar = false;
  private chordDeg = 0;

  constructor(seed: number, private pad: Instrument, private bell: Instrument, private bass: Instrument) {
    this.rng = new RNG(seed ^ 0x5eed);
    this.root = 50 + this.rng.pick([0, 2, 3, 5, 7]);
    this.beat = 60 / this.rng.range(66, 80);
    this.prog = this.rng.pick(PROGRESSIONS);
  }

  /** Scale degree (may exceed 6, or be negative) to a midi note; octaves carry over. */
  private degree(d: number): number {
    const oct = Math.floor(d / 7);
    return this.root + MAJOR[((d % 7) + 7) % 7] + 12 * oct;
  }

  /** Called once per half-beat. `step` counts forever; a bar is 16 steps (8 beats). */
  scheduleStep(step: number, when: number, night: number): void {
    const { rng } = this;
    const s = step % 16;
    const bar = Math.floor(step / 16);
    const barLen = this.beat * 8;

    if (s === 0) {
      if (bar > 0 && bar % 8 === 0 && rng.chance(0.3)) this.prog = rng.pick(PROGRESSIONS);
      this.chordDeg = this.prog[bar % 4];
      const d = this.chordDeg;
      // Triad = every other scale degree: root, third, fifth.
      const triad = [d, d + 2, d + 4];
      if (rng.chance(0.35)) triad.push(d + 8); // colour tone: the 9th
      for (const t of triad) this.pad.noteOn(this.degree(t) + 12, when, barLen + 0.5, 0.5);
      this.bass.noteOn(this.degree(d) - 12, when, barLen, 0.6);
      this.restBar = rng.chance(0.25); // sometimes the melody just breathes
    }
    if (this.restBar) return;

    // Melody: a random walk up and down a two-octave pentatonic ladder.
    this.melodyIdx = Math.max(0, Math.min(9, this.melodyIdx + rng.pick([-2, -1, -1, 1, 1, 2])));
    const base = s % 4 === 0 ? 0.55 : s % 2 === 0 ? 0.3 : 0.12; // strong beats favoured
    const p = base * (0.6 + 0.4 * (1 - night)); // sparser at night
    if (!rng.chance(p)) return;
    const i = this.melodyIdx;
    const note = this.root + 24 + PENTA[i % 5] + 12 * Math.floor(i / 5);
    this.bell.noteOn(note, when, 2.5, rng.range(0.25, 0.5));
    if (rng.chance(0.1)) this.bell.noteOn(note + 12, when + this.beat / 2, 2.5, 0.2);
  }
}

// -------------------------------------------------------------------- ambience

export class Ambience {
  started = false;
  muted = false;
  ctx: AudioContext | null = null;
  analyser: AnalyserNode | null = null;

  private startPromise: Promise<void> | null = null;
  private master!: GainNode;
  private bus!: GainNode;
  private noise!: AudioBuffer;
  private windBp!: BiquadFilterNode;
  private windGain!: GainNode;
  private hissGain!: GainNode;
  private composer: Composer | null = null;
  private night = 0;
  private stepIdx = 0;
  private nextTime = 0;
  private lastStep = -1;
  private rng: RNG;

  constructor(private seed: number) {
    this.rng = new RNG(seed ^ 0xf00d);
  }

  /** Must run inside a user gesture, or the browser keeps the context suspended. */
  start(): Promise<void> {
    if (!this.startPromise) this.startPromise = this.init();
    return this.startPromise;
  }

  private async init(): Promise<void> {
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.buildGraph(ctx);
    await ctx.resume();
    this.buildWind(ctx);

    const pad = new Pad(ctx, this.bus);
    const bell = new Bell(ctx, this.bus, this.rng.fork());
    const bass = new Bass(ctx, this.bus);
    this.composer = new Composer(this.seed, pad, bell, bass);
    this.nextTime = ctx.currentTime + 0.3;
    setInterval(() => this.tick(), 100);
    this.started = true;
  }

  /** instruments -> bus -> (dry + reverb) -> master -> compressor -> analyser -> speakers */
  private buildGraph(ctx: AudioContext): void {
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    this.bus = ctx.createGain();

    const reverb = ctx.createConvolver();
    reverb.buffer = this.makeImpulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.bus.connect(this.master); // dry
    this.bus.connect(reverb).connect(wet).connect(this.master); // wet

    const comp = ctx.createDynamicsCompressor();
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    this.master.connect(comp).connect(an).connect(ctx.destination);
    this.analyser = an;

    // One looping white-noise buffer feeds wind and footsteps.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  /** A fake room: 3 s of noise fading out exponentially is what a big reverberant space sounds like. */
  private makeImpulse(ctx: AudioContext): AudioBuffer {
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-6 * i) / len);
    }
    return buf;
  }

  private noiseSource(ctx: AudioContext, loop: boolean): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = loop;
    return src;
  }

  private buildWind(ctx: AudioContext): void {
    // Wind body: noise squeezed through a band-pass; gusts move the band and the level.
    const body = this.noiseSource(ctx, true);
    this.windBp = ctx.createBiquadFilter();
    this.windBp.type = 'bandpass';
    this.windBp.Q.value = 0.6;
    this.windBp.frequency.value = 300;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.025;
    body.connect(this.windBp).connect(this.windGain).connect(this.bus);
    body.start();

    // Faint high hiss on top for the sound of blown snow.
    const hiss = this.noiseSource(ctx, true);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    this.hissGain = ctx.createGain();
    this.hissGain.gain.value = 0.004;
    hiss.connect(hp).connect(this.hissGain).connect(this.bus);
    hiss.start(0, 1.7); // offset so it doesn't mirror the body
  }

  setWind(g: number): void {
    if (!this.started || !this.ctx) return;
    const t = this.ctx.currentTime;
    g = Math.max(0, Math.min(1, g));
    this.windBp.frequency.setTargetAtTime(300 + g * 700, t, 0.8);
    this.windGain.gain.setTargetAtTime(0.025 + g * 0.11, t, 0.8);
    this.hissGain.gain.setTargetAtTime(0.004 + g * 0.012, t, 0.8);
  }

  setNight(n: number): void {
    this.night = Math.max(0, Math.min(1, n));
  }

  footstep(pan: number, kind: 'snow' | 'paw'): void {
    const ctx = this.ctx;
    if (!this.started || !ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastStep < 0.06) return; // rate limit
    this.lastStep = now;

    const snow = kind === 'snow';
    const dur = snow ? 0.07 : 0.04;
    const peak = snow ? 0.05 : 0.02;
    const src = this.noiseSource(ctx, false);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = snow ? 1800 : 2600;
    bp.Q.value = 1;
    const env = ctx.createGain();
    // Quick attack then fast decay = a crunch.
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(bp).connect(env).connect(p).connect(this.master);
    // Random start point in the noise so no two steps are identical.
    src.start(now, Math.random() * 3, dur + 0.02);
    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      env.disconnect();
      p.disconnect();
    };
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.1);
    }
    return this.muted;
  }

  /**
   * Lookahead scheduler: a coarse JS timer (imprecise) schedules notes a little
   * ahead on the audio clock (sample-accurate), so timing stays steady.
   */
  private tick(): void {
    const ctx = this.ctx;
    const comp = this.composer;
    if (!ctx || !comp) return;
    const now = ctx.currentTime;
    // Hidden tabs throttle timers; skip ahead instead of playing a burst of old notes.
    if (this.nextTime < now - 1) {
      const stepDur = comp.beat / 2;
      const skipped = Math.ceil((now + 0.05 - this.nextTime) / stepDur);
      this.stepIdx += skipped;
      this.nextTime += skipped * stepDur;
    }
    while (this.nextTime < now + 0.4) {
      comp.scheduleStep(this.stepIdx, this.nextTime, this.night);
      this.stepIdx++;
      this.nextTime += comp.beat / 2;
    }
  }
}
