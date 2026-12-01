// All sound is synthesised here with the Web Audio API: no audio files.
// Beds (wind, fire, water...) and sound effects are filtered noise or sine blips;
// the music is a tiny generative composer that picks notes from scales and
// hands them to synth instruments.

import { RNG } from './rng';
import type { Mood } from './scene';
import type { Sfx } from './world';

/** The only thing the composer knows about sound. A Web MIDI output could implement this too. */
export interface Instrument {
  noteOn(midi: number, when: number, dur: number, vel: number): void;
}

/** Slider positions, each 0..1. */
export interface Volumes {
  master: number;
  music: number;
  ambience: number;
}

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function filter(ctx: AudioContext, type: BiquadFilterType, freq: number, q = 1): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

/** Wire src -> nodes... -> dest, and disconnect the lot when src ends so notes can be garbage collected. */
function chain(src: AudioScheduledSourceNode, nodes: AudioNode[], dest: AudioNode, keep: AudioNode[] = []): void {
  let prev: AudioNode = src;
  for (const n of nodes) prev = prev.connect(n);
  prev.connect(dest);
  src.onended = () => [src, ...nodes, ...keep].forEach((n) => n.disconnect());
}

/** Gain envelope: silent, quick rise to `peak`, then exponential decay to near-silence at `end`. */
function strike(env: GainNode, when: number, attack: number, peak: number, end: number): void {
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(peak, when + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, end);
}

// ---------------------------------------------------------------- instruments

/** Soft sustained chords: two slightly detuned triangles make a slow "chorus" shimmer. */
class Pad implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode, private cutoff: number) {}

  noteOn(midi: number, when: number, dur: number, vel: number): void {
    const { ctx } = this;
    const f = mtof(midi);
    const lp = filter(ctx, 'lowpass', this.cutoff);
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
    strike(env, when, 0.005, vel * 0.22, when + 2.8);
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

interface Partial {
  type: OscillatorType;
  freq: number;
  level: number; // peak gain
  decay: number; // seconds to near-silence
}

/** Shared plumbing for struck tones: each partial gets a fast attack and its own decay (parts[0] lives longest). */
function pluck(
  ctx: AudioContext, out: AudioNode, when: number, pan: number, parts: Partial[],
  o: { attack?: number; lowpass?: number; bend?: number } = {},
): void {
  const sink = ctx.createStereoPanner();
  sink.pan.value = pan;
  const lp = o.lowpass ? filter(ctx, 'lowpass', o.lowpass) : null;
  if (lp) lp.connect(sink);
  sink.connect(out);
  const nodes: AudioNode[] = [sink];
  if (lp) nodes.push(lp);
  parts.forEach((part, i) => {
    const osc = ctx.createOscillator();
    osc.type = part.type;
    osc.frequency.setValueAtTime(part.freq * (1 + (o.bend ?? 0)), when);
    // A short pitch blip: start sharp, settle in ~30 ms (three time constants of 10 ms).
    if (o.bend) osc.frequency.setTargetAtTime(part.freq, when, 0.01);
    const env = ctx.createGain();
    strike(env, when, o.attack ?? 0.005, part.level, when + part.decay);
    osc.start(when);
    osc.stop(when + part.decay + 0.05);
    chain(osc, [env], lp ?? sink);
    if (i === 0) {
      const done = osc.onended;
      osc.onended = (e) => { done?.call(osc, e); nodes.forEach((n) => n.disconnect()); };
    } else osc.onended = null; // only the longest partial tidies the shared nodes
    nodes.push(osc, env);
  });
}

/** Celesta: a soft sine with a quiet high partial; sparkly, not sharp. */
class Celesta implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode, private rng: RNG) {}

  noteOn(midi: number, when: number, _dur: number, vel: number): void {
    const f = mtof(midi);
    pluck(this.ctx, this.out, when, this.rng.range(-0.4, 0.4), [
      { type: 'sine', freq: f, level: vel * 0.2, decay: 1.6 },
      { type: 'sine', freq: f * 4, level: vel * 0.03, decay: 0.9 },
    ]);
  }
}

/** Marimba: the 4x partial dies fast, leaving a warm wooden "tok" then a round tone. */
class Marimba implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode, private rng: RNG) {}

  noteOn(midi: number, when: number, _dur: number, vel: number): void {
    const f = mtof(midi);
    pluck(this.ctx, this.out, when, this.rng.range(-0.4, 0.4), [
      { type: 'sine', freq: f, level: vel * 0.26, decay: 0.7 },
      { type: 'sine', freq: f * 4, level: vel * 0.06, decay: 0.25 },
    ], { attack: 0.003 });
  }
}

/** Kalimba: a triangle (more overtones) softened by a lowpass, with a tiny pitch blip on the pluck. */
class Kalimba implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode, private rng: RNG) {}

  noteOn(midi: number, when: number, _dur: number, vel: number): void {
    const level = vel * 0.26;
    pluck(this.ctx, this.out, when, this.rng.range(-0.4, 0.4), [{ type: 'triangle', freq: mtof(midi), level, decay: 1.2 }],
      { lowpass: 2500, bend: 0.015 });
  }
}

/** Flute: a sine that sustains, with a breath of noise and a gentle late vibrato. */
class Flute implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode, private rng: RNG, private noise: AudioBuffer) {}

  noteOn(midi: number, when: number, dur: number, vel: number): void {
    const { ctx } = this;
    const f = mtof(midi);
    const hold = Math.max(when + 0.12, when + dur);
    const end = hold + 0.4;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(vel * 0.1, when + 0.12); // slow, breathy attack
    env.gain.setValueAtTime(vel * 0.1, hold);
    env.gain.linearRampToValueAtTime(0, end);
    const pan = ctx.createStereoPanner();
    pan.pan.value = this.rng.range(-0.4, 0.4);
    env.connect(pan).connect(this.out);

    // Vibrato: a 5 Hz LFO nudges the pitch +-0.4%, fading in after 0.3 s.
    const osc = ctx.createOscillator();
    osc.frequency.value = f;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, when + 0.3);
    depth.gain.linearRampToValueAtTime(f * 0.004, when + 0.8);
    lfo.connect(depth).connect(osc.frequency);
    // Breath: quiet band-passed noise riding the same envelope.
    const breath = ctx.createBufferSource();
    breath.buffer = this.noise;
    breath.loop = true;
    const air = ctx.createGain();
    air.gain.value = 0.25;
    chain(breath, [filter(ctx, 'bandpass', f * 2, 2), air], env);

    for (const s of [osc, lfo, breath]) s.stop(end + 0.1);
    osc.start(when);
    lfo.start(when);
    breath.start(when, Math.random() * 3);
    chain(osc, [env, pan], this.out, [lfo, depth]);
    osc.disconnect(); // chain() wired osc -> env -> pan -> out; vibrato LFO already targets osc.frequency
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

const MODES: Record<Mood['scale'], number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
};
const MAJOR_PENTA = [0, 2, 4, 7, 9];
const MINOR_PENTA = [0, 3, 5, 7, 10];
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
  readonly root: number;
  readonly beat: number;
  /** The melody's pentatonic ladder: minor modes get the minor pentatonic. */
  readonly ladder: number[];
  private scale: number[];
  private density: number;
  private prog: number[];
  private melodyIdx = 4;
  private restBar = false;
  private chordDeg = 0;

  constructor(seed: number, mood: Mood, private pad: Instrument, private lead: Instrument, private bass: Instrument) {
    this.rng = new RNG(seed ^ 0x5eed);
    this.root = this.rng.pick(mood.roots);
    this.beat = 60 / this.rng.range(mood.bpm[0], mood.bpm[1]);
    this.prog = this.rng.pick(PROGRESSIONS);
    this.scale = MODES[mood.scale];
    this.ladder = mood.scale === 'dorian' || mood.scale === 'aeolian' ? MINOR_PENTA : MAJOR_PENTA;
    this.density = mood.density ?? 0.5;
  }

  /** Scale degree (may exceed 6, or be negative) to a midi note; octaves carry over. */
  private degree(d: number): number {
    const oct = Math.floor(d / 7);
    return this.root + this.scale[((d % 7) + 7) % 7] + 12 * oct;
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
    // Sparser at night; busier or calmer by the scene's density (0.5 = unchanged).
    const p = Math.min(0.9, base * (0.6 + 0.4 * (1 - night)) * (this.density / 0.5));
    if (!rng.chance(p)) return;
    const i = this.melodyIdx;
    const note = this.root + 24 + this.ladder[i % 5] + 12 * Math.floor(i / 5);
    this.lead.noteOn(note, when, 2.5, rng.range(0.25, 0.5));
    if (rng.chance(0.1)) this.lead.noteOn(note + 12, when + this.beat / 2, 2.5, 0.2);
  }
}

// -------------------------------------------------------------------- ambience

/** Options for a noise blip (see Ambience.burst). */
interface BurstOpts {
  type: BiquadFilterType;
  freq: number;
  q?: number;
  dur: number;
  peak: number;
  pan?: number;
  attack?: number;
  delay?: number;
  to?: AudioNode;
}

/** Options for a sine blip (see Ambience.blip). */
interface BlipOpts {
  freq: number;
  freqTo?: number; // sweep target
  sweep?: number; // sweep time, seconds
  dur: number;
  peak: number;
  pan?: number;
  to?: AudioNode;
}

export class Ambience {
  started = false;
  muted = false;
  ctx: AudioContext | null = null;
  analyser: AnalyserNode | null = null;

  private startPromise: Promise<void> | null = null;
  private vols: Volumes = { master: 0.8, music: 1, ambience: 1 };
  private intensity = 0;
  private master!: GainNode;
  private musicGain!: GainNode;
  private ambienceGain!: GainNode;
  private ambDry!: GainNode; // same level as ambienceGain, but skips the reverb
  private musicBus!: GainNode;
  private bedBus!: GainNode;
  private sfxBus!: GainNode;
  private dryBus!: GainNode;
  private noise!: AudioBuffer;
  private bedSet: (g: number) => void = () => {};
  private composer: Composer | null = null;
  private night = 0;
  private stepIdx = 0;
  private nextTime = 0;
  private lastSfx = new Map<Sfx, number>();
  private rng: RNG;

  constructor(private seed: number, private mood: Mood) {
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
    this.buildBed(ctx);
    this.bedSet(this.intensity);

    const { mood } = this;
    const out = this.musicBus;
    const pad = new Pad(ctx, out, mood.padCutoff ?? 1200);
    const bass = new Bass(ctx, out);
    const lead = this.makeLead(ctx, out);
    this.composer = new Composer(this.seed, mood, pad, lead, bass);
    this.nextTime = ctx.currentTime + 0.3;
    setInterval(() => this.tick(), 100);
    this.started = true;
  }

  private makeLead(ctx: AudioContext, out: AudioNode): Instrument {
    const rng = this.rng.fork();
    switch (this.mood.lead) {
      case 'celesta': return new Celesta(ctx, out, rng);
      case 'marimba': return new Marimba(ctx, out, rng);
      case 'kalimba': return new Kalimba(ctx, out, rng);
      case 'flute': return new Flute(ctx, out, rng, this.noise);
      default: return new Bell(ctx, out, rng);
    }
  }

  /**
   * musicBus -> musicGain --\
   * bedBus, sfxBus -> ambienceGain -> (dry + reverb) -> master -> compressor -> analyser -> speakers
   * dryBus -> ambDry (no reverb) -> master
   */
  private buildGraph(ctx: AudioContext): void {
    this.master = ctx.createGain();
    this.musicGain = ctx.createGain();
    this.ambienceGain = ctx.createGain();
    this.ambDry = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.bedBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.dryBus = ctx.createGain();
    this.applyVolumes(0);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.makeImpulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    const mix = ctx.createGain(); // music and ambience meet here, then split dry/wet
    this.musicBus.connect(this.musicGain).connect(mix);
    this.bedBus.connect(this.ambienceGain);
    this.sfxBus.connect(this.ambienceGain);
    this.ambienceGain.connect(mix);
    this.dryBus.connect(this.ambDry).connect(this.master);
    mix.connect(this.master); // dry
    mix.connect(reverb).connect(wet).connect(this.master); // wet

    const comp = ctx.createDynamicsCompressor();
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    this.master.connect(comp).connect(an).connect(ctx.destination);
    this.analyser = an;

    // One looping white-noise buffer feeds every bed and effect.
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

  /** Push slider values to the gains. Squaring the slider matches how loudness is heard. */
  private applyVolumes(smooth: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const { master, music, ambience } = this.vols;
    const set = (g: GainNode, v: number) => {
      if (smooth) g.gain.setTargetAtTime(v, t, smooth);
      else g.gain.value = v;
    };
    set(this.musicGain, music * music);
    set(this.ambienceGain, ambience * ambience);
    set(this.ambDry, ambience * ambience);
    // 0.875 keeps the old 0.7 level at the default 0.8 slider position.
    set(this.master, this.muted ? 0 : master * 0.875);
  }

  /** Safe before start(): values are stored and applied when the graph is built. */
  setVolumes(v: Volumes): void {
    this.vols = { master: clamp(v.master, 0, 1), music: clamp(v.music, 0, 1), ambience: clamp(v.ambience, 0, 1) };
    this.applyVolumes(0.05);
  }

  // ---- shared sound helpers

  private noiseSource(ctx: AudioContext, loop: boolean): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = loop;
    return src;
  }

  /** A short filtered-noise blip: quick attack, exponential decay. Footsteps, clicks, rustles. */
  private burst(o: BurstOpts): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime + (o.delay ?? 0);
    const src = this.noiseSource(ctx, false);
    const f = ctx.createBiquadFilter();
    f.type = o.type;
    f.frequency.value = o.freq;
    f.Q.value = o.q ?? 1;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(o.peak, now + (o.attack ?? 0.005));
    env.gain.exponentialRampToValueAtTime(0.0001, now + o.dur);
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(o.pan ?? 0, -1, 1);
    src.connect(f).connect(env).connect(p).connect(o.to ?? this.dryBus);
    // Random start point in the noise so no two blips are identical.
    src.start(now, Math.random() * 3, o.dur + 0.02);
    src.onended = () => {
      for (const n of [src, f, env, p]) n.disconnect();
    };
  }

  /** A short sine blip with an optional pitch sweep. Knocks, bubbles, chimes. */
  private blip(o: BlipOpts): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(o.freq, now);
    if (o.freqTo) osc.frequency.linearRampToValueAtTime(o.freqTo, now + (o.sweep ?? o.dur));
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(o.peak, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, now + o.dur);
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(o.pan ?? 0, -1, 1);
    osc.connect(env).connect(p).connect(o.to ?? this.dryBus);
    osc.start(now);
    osc.stop(now + o.dur + 0.05);
    osc.onended = () => {
      for (const n of [osc, env, p]) n.disconnect();
    };
  }

  /** Run fn at random intervals; next() gives the wait in seconds and is asked again each time. */
  private every(next: () => number, fn: () => void): void {
    const loop = () => {
      fn();
      setTimeout(loop, next() * 1000);
    };
    setTimeout(loop, next() * 1000);
  }

  // ---- beds

  private buildBed(ctx: AudioContext): void {
    const { rng } = this;
    switch (this.mood.bed) {
      case 'breeze': this.buildBreeze(ctx); break;
      case 'hearth': this.buildHearth(ctx); break;
      case 'underwater': this.buildUnderwater(ctx); break;
      case 'village':
        this.bedSet = this.buildWind(ctx, 0.6);
        // A very soft, far-off bell every 12-30 s, rung through the reverb.
        this.every(() => rng.range(12, 30), () => {
          const f = mtof(this.composer?.root ?? 50);
          this.blip({ freq: f, dur: 4, peak: 0.014, pan: rng.range(-0.5, 0.5), to: this.bedBus });
          this.blip({ freq: f * 2.76, dur: 4, peak: 0.006, pan: rng.range(-0.5, 0.5), to: this.bedBus });
        });
        break;
      default: this.bedSet = this.buildWind(ctx, 1);
    }
  }

  /** A looping filtered-noise layer into the bed; returns its gain so the caller can steer it. */
  private noiseLayer(ctx: AudioContext, type: BiquadFilterType, freq: number, q: number, gain: number, offset = 0) {
    const src = this.noiseSource(ctx, true);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(this.bedBus);
    src.start(0, offset);
    return { filter: f, gain: g };
  }

  private buildWind(ctx: AudioContext, level: number): (g: number) => void {
    // Wind body: noise squeezed through a band-pass; gusts move the band and the level.
    const body = this.noiseLayer(ctx, 'bandpass', 300, 0.6, 0.025 * level);
    // Faint high hiss on top for the sound of blown snow (offset so it doesn't mirror the body).
    const hiss = this.noiseLayer(ctx, 'highpass', 2500, 1, 0.004 * level, 1.7);
    return (g) => {
      const t = ctx.currentTime;
      body.filter.frequency.setTargetAtTime(300 + g * 700, t, 0.8);
      body.gain.gain.setTargetAtTime((0.025 + g * 0.11) * level, t, 0.8);
      hiss.gain.gain.setTargetAtTime((0.004 + g * 0.012) * level, t, 0.8);
    };
  }

  private buildBreeze(ctx: AudioContext): void {
    const { rng } = this;
    const body = this.noiseLayer(ctx, 'bandpass', 600, 0.6, 0.015);
    this.bedSet = (g) => {
      const t = ctx.currentTime;
      body.filter.frequency.setTargetAtTime(600 + g * 600, t, 0.8);
      body.gain.gain.setTargetAtTime(0.015 + g * 0.05, t, 0.8);
    };
    // Leaf rustles: brief high swells, more frequent when the breeze is up.
    this.every(() => rng.range(0.5, 3) * (1.5 - this.intensity), () => {
      const dur = rng.range(0.15, 0.4);
      this.burst({ type: 'highpass', freq: 3000, dur, attack: dur * 0.4, peak: 0.012, pan: rng.range(-0.8, 0.8), to: this.bedBus });
    });
  }

  private buildHearth(ctx: AudioContext): void {
    const { rng } = this;
    const rumble = this.noiseLayer(ctx, 'lowpass', 300, 0.7, 0.02);
    this.bedSet = (g) => rumble.gain.gain.setTargetAtTime(0.02 * (0.8 + 0.4 * g), ctx.currentTime, 0.8);
    // Crackles: 2-8 clicks a second, a bit more when the fire is busy.
    this.every(() => 1 / (rng.range(2, 8) * (0.5 + this.intensity)), () => {
      this.burst({ type: 'bandpass', freq: 3000, q: 2, dur: rng.range(0.002, 0.006), attack: 0.001, peak: 0.02, pan: rng.range(-0.8, 0.8), to: this.bedBus });
    });
  }

  private buildUnderwater(ctx: AudioContext): void {
    const { rng } = this;
    const rumble = this.noiseLayer(ctx, 'lowpass', 180, 0.7, 0.04);
    // A very slow LFO (once per 10 s) makes the muffling cutoff drift like currents.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.1;
    const wobble = ctx.createGain();
    wobble.gain.value = 60;
    lfo.connect(wobble).connect(rumble.filter.frequency);
    lfo.start();
    this.bedSet = (g) => rumble.gain.gain.setTargetAtTime(0.04 + g * 0.03, ctx.currentTime, 0.8);
    this.every(() => rng.range(2, 6), () => this.sfx('bubble', rng.range(-0.7, 0.7)));
  }

  /** 0..1 drives the current bed (wind strength, fire busyness, ...). */
  setIntensity(g: number): void {
    this.intensity = clamp(g, 0, 1);
    if (this.started) this.bedSet(this.intensity);
  }

  setNight(n: number): void {
    this.night = clamp(n, 0, 1);
  }

  // ---- sound effects

  sfx(kind: Sfx, pan: number): void {
    const ctx = this.ctx;
    if (!this.started || !ctx) return;
    const now = ctx.currentTime;
    if (now - (this.lastSfx.get(kind) ?? -1) < 0.06) return; // rate limit per kind
    this.lastSfx.set(kind, now);

    switch (kind) {
      case 'snow': // quick attack then fast decay = a crunch
        this.burst({ type: 'bandpass', freq: 1800, dur: 0.07, peak: 0.05, pan });
        break;
      case 'paw':
        this.burst({ type: 'bandpass', freq: 2600, dur: 0.04, peak: 0.02, pan });
        break;
      case 'leaf': // two bursts a hair apart = dry crackle
        this.burst({ type: 'bandpass', freq: 3500, q: 0.8, dur: 0.09, peak: 0.035, pan });
        this.burst({ type: 'bandpass', freq: 3500, q: 0.8, dur: 0.03, peak: 0.015, pan, delay: 0.025 });
        break;
      case 'wood': // a hollow knock: a tone and its octave
        this.blip({ freq: 180, dur: 0.08, peak: 0.027, pan });
        this.blip({ freq: 360, dur: 0.08, peak: 0.013, pan });
        break;
      case 'stone':
        this.burst({ type: 'bandpass', freq: 1200, q: 1.5, dur: 0.05, peak: 0.03, pan });
        break;
      case 'puff':
        this.burst({ type: 'lowpass', freq: 700, dur: 0.14, peak: 0.05, pan, attack: 0.01 });
        break;
      case 'tap':
        this.blip({ freq: 900, dur: 0.04, peak: 0.015, pan });
        this.burst({ type: 'bandpass', freq: 4000, q: 2, dur: 0.04, peak: 0.015, pan, attack: 0.002 });
        break;
      case 'chime': { // a tiny bell, two octaves above the melody, through the reverb
        const ladder = this.composer?.ladder ?? [0, 2, 4, 7, 9];
        const midi = (this.composer?.root ?? 50) + 48 + this.rng.pick(ladder);
        this.blip({ freq: mtof(midi), dur: 1.2, peak: 0.02, pan, to: this.sfxBus });
        break;
      }
      case 'bubble': // a fast upward sweep = a bubble
        this.blip({ freq: 300, freqTo: 900, sweep: 0.06, dur: 0.08, peak: 0.03, pan });
        break;
      case 'swish': // slow attack = something passing by
        this.burst({ type: 'highpass', freq: 2000, dur: 0.25, peak: 0.02, pan, attack: 0.08 });
        break;
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.vols.master * 0.875, this.ctx.currentTime, 0.1);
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
