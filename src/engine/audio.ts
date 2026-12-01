// All sound is synthesised here with the Web Audio API: no audio files.
// Beds (wind, fire, water...) and sound effects are filtered noise or sine blips;
// the music is a tiny generative composer that picks notes from scales and
// hands them to synth instruments.

import { RNG } from './rng';
import type { Mood } from './scene';
import type { Cue, Sfx } from './world';

/** The only thing the composer knows about sound. A Web MIDI output could implement this too. */
export interface Instrument {
  /** `pan` (-1..1) is optional: instruments choose their own placement when it is omitted. */
  noteOn(midi: number, when: number, dur: number, vel: number, pan?: number): void;
}

type Lead = Mood['lead'];
const LEADS: Lead[] = ['bell', 'celesta', 'marimba', 'kalimba', 'flute'];

/** Slider positions, each 0..1. */
export interface Volumes {
  master: number;
  music: number;
  ambience: number;
}

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const dispose = (...nodes: AudioNode[]) => nodes.forEach((n) => n.disconnect());

function gain(ctx: AudioContext, v: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

function panner(ctx: AudioContext, v: number): StereoPannerNode {
  const p = ctx.createStereoPanner();
  p.pan.value = v;
  return p;
}

function filter(ctx: AudioContext, type: BiquadFilterType, freq: number, q = 1): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

/** Gain envelope: silent, quick rise to `peak`, then exponential decay to near-silence at `end`. */
function strike(ctx: AudioContext, when: number, attack: number, peak: number, end: number): GainNode {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(peak, when + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, end);
  return env;
}

/** Sustained envelope: fade in to `peak`, hold until `holdEnd`, fade out to `end`. */
function sustain(ctx: AudioContext, when: number, attackEnd: number, holdEnd: number, end: number, peak: number): GainNode {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(peak, attackEnd);
  env.gain.setValueAtTime(peak, Math.max(attackEnd, holdEnd));
  env.gain.linearRampToValueAtTime(0, end);
  return env;
}

/** Start an oscillator now, stop it at `end`, and send it to `dest`. */
function osc(ctx: AudioContext, type: OscillatorType, freq: number, dest: AudioNode, when: number, end: number): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.connect(dest);
  o.start(when);
  o.stop(end);
  return o;
}

// ---------------------------------------------------------------- instruments

/** Soft sustained chords: two slightly detuned triangles make a slow "chorus" shimmer. */
class Pad implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode, public cutoff: number) {}

  noteOn(midi: number, when: number, dur: number, vel: number): void {
    const { ctx } = this;
    const f = mtof(midi);
    const lp = filter(ctx, 'lowpass', this.cutoff);
    const holdEnd = Math.max(when + 2, when + dur);
    const end = holdEnd + 2.5;
    // Envelope: slow fade in, hold, slow fade out.
    const env = sustain(ctx, when, when + 2, holdEnd, end, vel * 0.09);
    lp.connect(env).connect(this.out);
    const quiet = gain(ctx, 0.15);
    quiet.connect(lp);
    const oscs = [
      osc(ctx, 'triangle', f, lp, when, end + 0.1),
      osc(ctx, 'triangle', f * 1.004, lp, when, end + 0.1), // detune by 0.4%: beating = movement
      osc(ctx, 'sine', f * 2, quiet, when, end + 0.1), // faint octave for air
    ];
    // Tidy up the graph so finished notes can be garbage collected.
    oscs[0].onended = () => dispose(...oscs, quiet, lp, env);
  }
}

/** Music-box bell using FM synthesis: a modulator wobbles the carrier's pitch, adding bright overtones that fade. */
class Bell implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode, private rng: RNG) {}

  noteOn(midi: number, when: number, _dur: number, vel: number, p?: number): void {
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

    const env = strike(ctx, when, 0.005, vel * 0.22, when + 2.8);
    const pan = panner(ctx, p ?? this.rng.range(-0.4, 0.4));
    carrier.connect(env).connect(pan).connect(this.out);

    carrier.start(when);
    mod.start(when);
    carrier.stop(when + 2.9);
    mod.stop(when + 2.9);
    carrier.onended = () => dispose(mod, depth, carrier, env, pan);
  }
}

/** One struck partial of a plucked voice: a frequency multiple, a loudness and a decay time. */
interface Overtone { type: OscillatorType; mult: number; level: number /* x velocity */; decay: number /* seconds */ }

interface PluckSpec {
  parts: Overtone[]; // parts[0] lives longest: its end tidies the shared nodes
  attack?: number;
  lowpass?: number;
  bend?: number; // pitch blip: start this fraction sharp, settle in ~30 ms
}

/** Struck/plucked tones: every partial gets a fast attack and its own exponential decay. */
class Plucked implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode, private rng: RNG, private spec: PluckSpec) {}

  noteOn(midi: number, when: number, _dur: number, vel: number, p?: number): void {
    const { ctx, spec } = this;
    const f = mtof(midi);
    const pan = panner(ctx, p ?? this.rng.range(-0.4, 0.4));
    const lp = filter(ctx, 'lowpass', spec.lowpass ?? 20000); // 20 kHz = effectively open
    lp.connect(pan).connect(this.out);
    const shared: AudioNode[] = [pan, lp];
    const oscs = spec.parts.map((part) => {
      const env = strike(ctx, when, spec.attack ?? 0.005, vel * part.level, when + part.decay);
      env.connect(lp);
      const o = osc(ctx, part.type, f * part.mult * (1 + (spec.bend ?? 0)), env, when, when + part.decay + 0.05);
      if (spec.bend) o.frequency.setTargetAtTime(f * part.mult, when, 0.01);
      shared.push(o, env);
      return o;
    });
    oscs[0].onended = () => dispose(...shared);
  }
}

const sine = (mult: number, level: number, decay: number): Overtone => ({ type: 'sine', mult, level, decay });
const PLUCKS: Record<'celesta' | 'marimba' | 'kalimba', PluckSpec> = {
  // Sparkly: a soft sine plus a quiet 4x partial, ~1.6 s decay.
  celesta: { parts: [sine(1, 0.2, 1.6), sine(4, 0.03, 0.9)] },
  // Warm wood: the 4x partial dies fast, leaving a round tone; attack 3 ms.
  marimba: { parts: [sine(1, 0.26, 0.7), sine(4, 0.06, 0.25)], attack: 0.003 },
  // A triangle (more overtones) softened by a lowpass, with a tiny pitch blip on the pluck.
  kalimba: { parts: [{ type: 'triangle', mult: 1, level: 0.26, decay: 1.2 }], lowpass: 2500, bend: 0.015 },
};

/** Flute: a sine that sustains, with a breath of noise and a gentle late vibrato. */
class Flute implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode, private rng: RNG, private noise: AudioBuffer) {}

  noteOn(midi: number, when: number, dur: number, vel: number, p?: number): void {
    const { ctx } = this;
    const f = mtof(midi);
    const end = Math.max(when + 0.12, when + dur) + 0.4;
    const env = sustain(ctx, when, when + 0.12, when + dur, end, vel * 0.1); // slow, breathy attack
    const pan = panner(ctx, p ?? this.rng.range(-0.4, 0.4));
    env.connect(pan).connect(this.out);

    const o = osc(ctx, 'sine', f, env, when, end + 0.1);
    // Vibrato: a 5 Hz LFO nudges the pitch +-0.4%, fading in after 0.3 s.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, when + 0.3);
    depth.gain.linearRampToValueAtTime(f * 0.004, when + 0.8);
    lfo.connect(depth).connect(o.frequency);
    // Breath: quiet band-passed noise riding the same envelope.
    const breath = ctx.createBufferSource();
    breath.buffer = this.noise;
    breath.loop = true;
    const bp = filter(ctx, 'bandpass', f * 2, 2);
    const air = gain(ctx, 0.25);
    breath.connect(bp).connect(air).connect(env);

    for (const src of [lfo, breath]) {
      src.start(when);
      src.stop(end + 0.1);
    }
    o.onended = () => dispose(lfo, depth, breath, bp, air, o, env, pan);
  }
}

/** Low, slow sine bass with a touch of triangle for warmth. */
class Bass implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode) {}

  noteOn(midi: number, when: number, dur: number, vel: number): void {
    const { ctx } = this;
    const f = mtof(midi);
    const end = when + dur + 1.5;
    const env = sustain(ctx, when, when + 0.3, when + dur, end, vel * 0.2);
    env.connect(this.out);
    const tri = gain(ctx, 0.25);
    tri.connect(env);
    const a = osc(ctx, 'sine', f, env, when, end + 0.1);
    const b = osc(ctx, 'triangle', f, tri, when, end + 0.1);
    a.onended = () => dispose(a, b, tri, env);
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

/** Chord colours as scale-degree offsets from the chord's root. */
const COLOURS: Record<string, number[]> = { tri: [0, 2, 4], sus2: [0, 1, 4], sus4: [0, 3, 4], add6: [0, 2, 4, 5], maj7: [0, 2, 4, 6] };
interface Chord { deg: number; tones: number[] }
/** "degree:colour" chords; the first five are plain triads, the rest add colour (the "soft" set). */
const PROGRESSIONS: Chord[][] = [
  '0 5 3 4', '0 3 5 4', '5 3 0 4', '0 2 3 4', '3 0 4 5',
  '0 5:add6 3:maj7 4:sus4', '0:sus2 3 5:add6 4', '5:add6 3:maj7 0:sus2 4:sus4', '0:maj7 3:add6 2 4:sus4', '3:maj7 4:sus4 0 5:add6', '0:sus2 4 5 3:maj7',
].map((p) => p.split(' ').map((c) => { const [d, q = 'tri'] = c.split(':'); return { deg: +d, tones: COLOURS[q] }; }));
const SOFT = PROGRESSIONS.slice(5);

type Kind = 'sparse' | 'theme' | 'flow' | 'drone';
interface MotifNote { i: number; s: number } // ladder index, step within the bar

/** Decides which notes to play. It never touches audio nodes, only Instrument.noteOn. */
class Composer {
  private rng: RNG;
  readonly root: number;
  /** The melody's pentatonic ladder: minor modes get the minor pentatonic. */
  readonly ladder: number[];
  private baseBeat: number;
  private tempo = 1;
  private phase: number; // where the tempo drift starts
  private trans = 0; // semitones the key has wandered from `root`
  private scale: number[];
  private density: number;
  private padBase: number;
  private bright = 0; // dawn brightens the pad, then fades
  // Form: which section we are in, and how the harmony and voices are set for it.
  private kind: Kind = 'flow';
  private barsLeft = 8; // bars until the next section
  private barInSec = 0;
  private sinceMod = 0; // sections since the key last changed
  private prog: Chord[];
  private chord: Chord;
  private voice: Instrument;
  private double = false;
  private motif: MotifNote[] = [];
  private melodyIdx = 4;
  private restBar = false;
  // Cues wait here until the next beat (gestures) or bar (section changes).
  private queued: { name: Cue; pan: number } | null = null;
  private forced: Kind | null = null;
  private forcedMod: number | null = null;
  private soft = false;
  private lastCue = -99;
  private stepNow = 0;

  constructor(
    seed: number, mood: Mood, private pad: Pad, private leads: Instrument[], private bass: Instrument,
    private live: { energy: number; intensity: number },
  ) {
    this.rng = new RNG(seed ^ 0x5eed);
    this.root = this.rng.pick(mood.roots);
    this.baseBeat = 60 / this.rng.range(mood.bpm[0], mood.bpm[1]);
    this.prog = this.rng.pick(PROGRESSIONS);
    this.chord = this.prog[0];
    this.voice = leads[0];
    this.phase = this.rng.range(0, 6.28);
    this.scale = MODES[mood.scale];
    this.ladder = mood.scale === 'dorian' || mood.scale === 'aeolian' ? MINOR_PENTA : MAJOR_PENTA;
    this.density = mood.density ?? 0.5;
    this.padBase = mood.padCutoff ?? 1200;
    // A short seeded motif: 4-6 notes wandering around the middle of the ladder, evenly spaced in the bar.
    const n = 4 + Math.floor(this.rng.range(0, 3));
    let i = 4;
    for (let k = 0; k < n; k++) {
      i = clamp(i + this.rng.pick([-2, -1, 1, 2]), 1, 8);
      this.motif.push({ i, s: 2 * Math.round((k * 8) / n) });
    }
  }

  /** Quarter-note length now: drifts +-6% over minutes and slows ~10% at night. */
  get beat(): number {
    return this.baseBeat * this.tempo;
  }

  private get key(): number {
    return this.root + this.trans;
  }

  private get second(): Instrument {
    return this.leads[1] ?? this.leads[0];
  }

  /** Scale degree (may exceed 6, or be negative) to a midi note; octaves carry over. */
  private degree(d: number): number {
    const oct = Math.floor(d / 7);
    return this.key + this.scale[((d % 7) + 7) % 7] + 12 * oct;
  }

  /** Ladder index 0-9 to a midi note two octaves above the key. */
  private ladderNote(i: number): number {
    return this.key + 24 + this.ladder[i % 5] + 12 * Math.floor(i / 5);
  }

  cue(name: Cue, pan: number): void {
    if (this.stepNow - this.lastCue < 4) return; // at most one gesture per 2 beats
    this.lastCue = this.stepNow;
    this.queued = { name, pan };
  }

  /** Answer a queued cue: gestures sound now (on a beat), section cues take effect at the next bar. */
  private runCue(when: number): void {
    const q = this.queued;
    if (!q) return;
    this.queued = null;
    const { rng } = this;
    const d = this.chord.deg;
    switch (q.name) {
      case 'finish': // a short rising arpeggio of the current chord
        [0, 2, 4, 7].forEach((k, n) => this.leads[0].noteOn(this.degree(d + k) + 24, when + (n * this.beat) / 3, 2, 0.3, q.pan));
        break;
      case 'arrive': // the 5th, then the root an octave up
        this.leads[0].noteOn(this.degree(4) + 24, when, 2, 0.25, q.pan);
        this.leads[0].noteOn(this.degree(0) + 36, when + this.beat / 2, 2, 0.25, q.pan);
        break;
      case 'gather': this.forced = 'theme'; break;
      case 'dawn': // up a fourth or to the relative major, with a brighter pad
        this.forced = 'theme';
        this.forcedMod = rng.pick([5, 3]);
        this.bright = 1;
        break;
      case 'dusk': // toward a softer place: relative minor or a sus chord, and quiet
        this.forced = rng.pick<Kind>(['sparse', 'drone']);
        this.forcedMod = rng.pick([-3, 0]);
        this.soft = true;
        break;
    }
  }

  /** Pick the next section, leaning on energy (lively = theme/flow) and night (sleepy = sparse/drone). */
  private nextSection(when: number, barLen: number, night: number): void {
    const { rng } = this;
    const e = this.live.energy;
    const w: [Kind, number][] = [
      ['sparse', 1 + 2 * (1 - e) + 2 * night],
      ['drone', 0.6 + 1.5 * (1 - e) + 2 * night],
      ['theme', (1 + 2 * e) * (1 - 0.6 * night)],
      ['flow', (1 + 2 * e) * (1 - 0.6 * night)],
    ];
    let r = rng.range(0, w.reduce((a, [k, x]) => a + (k === this.kind ? 0.2 * x : x), 0));
    let kind = w[0][0];
    for (const [k, x] of w) {
      r -= k === this.kind ? 0.2 * x : x; // repeating the last section is unlikely
      if (r <= 0) { kind = k; break; }
    }
    this.kind = this.forced ?? kind;
    this.forced = null;
    this.barsLeft = this.kind === 'drone' ? 8 : rng.pick([8, 16]);
    this.barInSec = 0;
    this.prog = rng.pick(this.soft ? SOFT : PROGRESSIONS);
    this.soft = false;
    this.voice = this.leads.length > 1 && rng.chance(0.35) ? rng.pick(this.leads.slice(1)) : this.leads[0];
    this.double = rng.chance(0.25);
    // Every few sections the key may wander; the pad holds the old tonic as a common tone across the change.
    this.sinceMod++;
    const mod = this.forcedMod ?? (this.sinceMod >= 3 && rng.chance(0.5) ? rng.pick([5, -2, 3, -3]) : 0);
    this.forcedMod = null;
    if (mod) {
      this.pad.noteOn(this.key + 12, when, barLen + 1, 0.35);
      this.trans += mod;
      if (this.trans > 6) this.trans -= 12;
      if (this.trans < -6) this.trans += 12;
      this.sinceMod = 0;
    }
  }

  /** A melody note on this section's voice, sometimes doubled very quietly an octave up, sometimes echoed. */
  private play(note: number, when: number, vel: number): void {
    this.voice.noteOn(note, when, 2.5, vel);
    if (this.double) this.voice.noteOn(note + 12, when, 2.5, vel * 0.3);
    if (this.rng.chance(0.1)) this.voice.noteOn(note + 12, when + this.beat / 2, 2.5, 0.2);
  }

  private startBar(when: number, night: number): void {
    const { rng } = this;
    const barLen = this.beat * 8;
    if (this.barsLeft <= 0 || this.forced) this.nextSection(when, barLen, night);
    this.barsLeft--;
    const drone = this.kind === 'drone';
    if (!drone || this.barInSec % 2 === 0) {
      const len = drone ? barLen * 2 : barLen; // drones hold each chord for two bars
      this.chord = this.prog[(drone ? this.barInSec >> 1 : this.barInSec) % 4];
      const d = this.chord.deg;
      const tones = this.chord.tones.map((t) => d + t);
      if (rng.chance(0.35)) tones.push(d + 8); // colour tone: the 9th
      const vel = 0.5 * (1 + 0.25 * this.live.intensity); // wind/current swells the pad a little
      for (const t of tones) this.pad.noteOn(this.degree(t) + 12, when, len + 0.5, vel);
      this.bass.noteOn(this.degree(d) - 12, when, len, 0.6);
    }
    this.restBar = rng.chance(0.25); // sometimes the melody just breathes
    this.barInSec++;
    this.bright *= 0.85;
    this.pad.cutoff = this.padBase * (1 + 0.4 * this.live.energy) * (1 + 0.5 * this.bright);
  }

  /** Called once per half-beat. `step` counts forever; a bar is 16 steps (8 beats). */
  scheduleStep(step: number, when: number, night: number): void {
    const { rng } = this;
    const e = this.live.energy;
    const s = step % 16;
    this.stepNow = step;
    this.tempo = (1 + 0.06 * Math.sin(step * 0.0035 + this.phase)) * (1 + 0.1 * night);
    if (s === 0) this.startBar(when, night);
    if (s % 2 === 0) this.runCue(when);
    if (this.kind === 'drone') return;

    // Lively scenes get a very soft pulsing arpeggio of the chord.
    if (e > 0.6 && this.kind !== 'sparse') {
      const t = this.chord.tones;
      this.second.noteOn(this.degree(this.chord.deg + t[[0, 1, 2, 1][s % 4] % t.length]) + 24, when, 1, 0.05 + 0.1 * (e - 0.6));
    }
    if (this.restBar) return;

    if (this.kind === 'theme') {
      // The motif returns every other bar, varied each time: as is, transposed, inverted, then shifted in time.
      if (this.barInSec % 2 === 0) return this.counterLine(s, when);
      const v = (this.barInSec >> 1) % 4;
      for (const n of this.motif) {
        if ((n.s + (v === 3 ? 2 : 0)) % 16 !== s) continue;
        const i = v === 1 ? n.i + 2 : v === 2 ? 2 * this.motif[0].i - n.i : n.i;
        this.play(this.ladderNote(clamp(i, 0, 9)), when, rng.range(0.3, 0.45));
      }
      return this.counterLine(s, when);
    }

    // Flow / sparse: a random walk up and down a two-octave pentatonic ladder.
    this.melodyIdx = clamp(this.melodyIdx + rng.pick([-2, -1, -1, 1, 1, 2]), 0, 9);
    const base = s % 4 === 0 ? 0.55 : s % 2 === 0 ? 0.3 : 0.12; // strong beats favoured
    // Sparser at night, busier with energy (0.4x-1.6x), scaled by the scene's density (0.5 = unchanged).
    const p = Math.min(0.9, base * (0.6 + 0.4 * (1 - night)) * (this.density / 0.5) * (0.4 + 1.2 * e) * (this.kind === 'sparse' ? 0.35 : 1));
    if (rng.chance(p)) this.play(this.ladderNote(this.melodyIdx), when, rng.range(0.25, 0.5));
  }

  /** A slower, lower line on the second instrument under theme sections, when the scene is lively. */
  private counterLine(s: number, when: number): void {
    if (this.live.energy <= 0.5 || s % 8 !== 0 || !this.rng.chance(0.5)) return;
    this.second.noteOn(this.key + 12 + this.rng.pick(this.ladder), when, 2.5, 0.22);
  }
}

// -------------------------------------------------------------------- ambience

/** Shared by every effect blip. */
interface Hit { dur: number; peak: number; pan?: number; attack?: number; delay?: number; to?: AudioNode /* default: dry bus */ }
interface BurstOpts extends Hit { type: BiquadFilterType; freq: number; q?: number }
interface BlipOpts extends Hit { freq: number; freqTo?: number; sweep?: number }

export class Ambience {
  started = false;
  muted = false;
  ctx: AudioContext | null = null;
  analyser: AnalyserNode | null = null;

  private startPromise: Promise<void> | null = null;
  private vols: Volumes = { master: 0.8, music: 1, ambience: 1 };
  private master!: GainNode;
  private musicGain!: GainNode;
  private ambienceGain!: GainNode;
  private ambDry!: GainNode; // follows ambienceGain, but skips the reverb
  private musicBus!: GainNode;
  private bedBus!: GainNode;
  private sfxBus!: GainNode;
  private dryBus!: GainNode;
  private noise!: AudioBuffer;
  private live = { energy: 0.5, intensity: 0 }; // shared with the composer
  private bedSet: (g: number) => void = () => {};
  private composer: Composer | null = null;
  private wet!: GainNode;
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
    // `?silent` in the URL keeps a page quiet (for testing several tabs at once).
    if (new URLSearchParams(location.search).has('silent')) return Promise.resolve();
    // Only one tab plays at a time: starting here quiets every other open tab.
    Ambience.channel?.postMessage('take');
    if (Ambience.channel) Ambience.channel.onmessage = () => void this.ctx?.suspend();
    if (this.startPromise && this.ctx?.state === 'suspended') void this.ctx.resume();
    if (!this.startPromise) this.startPromise = this.init();
    return this.startPromise;
  }

  private static channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('pixel-scenes-audio') : null;

  private async init(): Promise<void> {
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.buildGraph(ctx);
    await ctx.resume();
    this.buildBed(ctx);
    this.bedSet(this.live.intensity);

    const { mood } = this;
    const out = this.musicBus;
    // The scene's lead plays the melody; one or two others (chosen by seed) take turns in some sections.
    const others = LEADS.filter((k) => k !== mood.lead);
    const leads = [this.makeLead(ctx, out, mood.lead)];
    for (let n = this.rng.chance(0.5) ? 2 : 1; n > 0; n--) {
      leads.push(this.makeLead(ctx, out, others.splice(Math.floor(this.rng.range(0, others.length)), 1)[0]));
    }
    const pad = new Pad(ctx, out, mood.padCutoff ?? 1200);
    this.composer = new Composer(this.seed, mood, pad, leads, new Bass(ctx, out), this.live);
    this.nextTime = ctx.currentTime + 0.3;
    setInterval(() => this.tick(), 100);
    this.started = true;
  }

  private makeLead(ctx: AudioContext, out: AudioNode, kind: Lead): Instrument {
    const rng = this.rng.fork();
    if (kind === 'celesta' || kind === 'marimba' || kind === 'kalimba') return new Plucked(ctx, out, rng, PLUCKS[kind]);
    return kind === 'flute' ? new Flute(ctx, out, rng, this.noise) : new Bell(ctx, out, rng);
  }

  /**
   * musicBus -> musicGain -> mix;  bedBus, sfxBus -> ambienceGain -> mix
   * mix -> (dry + reverb) -> master -> compressor -> analyser -> speakers
   * dryBus (footsteps etc.) -> ambDry -> master, skipping the reverb
   */
  private buildGraph(ctx: AudioContext): void {
    const g = () => ctx.createGain();
    [this.master, this.musicGain, this.ambienceGain, this.ambDry] = [g(), g(), g(), g()];
    [this.musicBus, this.bedBus, this.sfxBus, this.dryBus] = [g(), g(), g(), g()];
    this.applyVolumes(0);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.makeImpulse(ctx);
    const wet = (this.wet = gain(ctx, 0.5));
    const mix = g();
    this.musicBus.connect(this.musicGain).connect(mix);
    this.bedBus.connect(this.ambienceGain);
    this.sfxBus.connect(this.ambienceGain).connect(mix);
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

  /** Slider values to gains; squaring a slider matches how loudness is heard. */
  private applyVolumes(smooth: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { master, music, ambience } = this.vols;
    const set = (g: GainNode, v: number) => (smooth ? g.gain.setTargetAtTime(v, ctx.currentTime, smooth) : (g.gain.value = v));
    set(this.musicGain, music * music);
    set(this.ambienceGain, ambience * ambience);
    set(this.ambDry, ambience * ambience);
    set(this.master, this.muted ? 0 : master * 0.875); // 0.875 keeps the old 0.7 level at the 0.8 default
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

  /** src -> pre... -> envelope -> pan -> bus, tidied up when it ends. Returns the start time. */
  private wire(src: AudioScheduledSourceNode, pre: AudioNode[], o: Hit): number {
    const ctx = this.ctx!;
    const now = ctx.currentTime + (o.delay ?? 0);
    const env = strike(ctx, now, o.attack ?? 0.005, o.peak, now + o.dur);
    const pan = panner(ctx, clamp(o.pan ?? 0, -1, 1));
    const nodes = [...pre, env, pan];
    nodes.reduce<AudioNode>((a, b) => a.connect(b), src).connect(o.to ?? this.dryBus);
    src.onended = () => dispose(src, ...nodes);
    return now;
  }

  /** A short filtered-noise blip: footsteps, clicks, rustles. */
  private burst(o: BurstOpts): void {
    const src = this.noiseSource(this.ctx!, false);
    const now = this.wire(src, [filter(this.ctx!, o.type, o.freq, o.q)], o);
    src.start(now, Math.random() * 3, o.dur + 0.02); // random start point: no two blips identical
  }

  /** A short sine blip with an optional pitch sweep: knocks, bubbles, chimes. */
  private blip(o: BlipOpts): void {
    const osc = this.ctx!.createOscillator();
    const now = this.wire(osc, [], o);
    osc.frequency.setValueAtTime(o.freq, now);
    if (o.freqTo) osc.frequency.linearRampToValueAtTime(o.freqTo, now + (o.sweep ?? o.dur));
    osc.start(now);
    osc.stop(now + o.dur + 0.05);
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

  /** A looping filtered-noise layer into the bed. */
  private layer(ctx: AudioContext, type: BiquadFilterType, freq: number, q: number, level: number, offset = 0) {
    const src = this.noiseSource(ctx, true);
    const f = filter(ctx, type, freq, q);
    const g = gain(ctx, level);
    src.connect(f).connect(g).connect(this.bedBus);
    src.start(0, offset);
    return { f, gain: g.gain };
  }

  private buildBed(ctx: AudioContext): void {
    const { rng } = this;
    const pan = () => rng.range(-0.8, 0.8);
    const ease = (p: AudioParam, v: number) => p.setTargetAtTime(v, ctx.currentTime, 0.8);
    switch (this.mood.bed) {
      case 'breeze': {
        const body = this.layer(ctx, 'bandpass', 600, 0.6, 0.015);
        this.bedSet = (g) => (ease(body.f.frequency, 600 + g * 600), ease(body.gain, 0.015 + g * 0.05));
        // Leaf rustles: brief high swells, more often when the breeze is up.
        this.every(() => rng.range(0.5, 3) * (1.5 - this.live.intensity), () => {
          const dur = rng.range(0.15, 0.4);
          this.burst({ type: 'highpass', freq: 3000, dur, attack: dur * 0.4, peak: 0.012, pan: pan(), to: this.bedBus });
        });
        break;
      }
      case 'hearth': {
        const rumble = this.layer(ctx, 'lowpass', 300, 0.7, 0.02);
        this.bedSet = (g) => ease(rumble.gain, 0.02 * (0.8 + 0.4 * g));
        // Crackles: 2-8 tiny clicks a second, a few more when the fire is busy.
        this.every(() => 1 / (rng.range(2, 8) * (0.5 + this.live.intensity)), () => {
          this.burst({ type: 'bandpass', freq: 3000, q: 2, dur: rng.range(0.002, 0.006), attack: 0.001, peak: 0.02, pan: pan(), to: this.bedBus });
        });
        break;
      }
      case 'underwater': {
        const rumble = this.layer(ctx, 'lowpass', 180, 0.7, 0.04);
        // A very slow LFO (once per 10 s) makes the muffling cutoff drift like currents.
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.1;
        const wobble = gain(ctx, 60);
        lfo.connect(wobble).connect(rumble.f.frequency);
        lfo.start();
        this.bedSet = (g) => ease(rumble.gain, 0.04 + g * 0.03);
        this.every(() => rng.range(2, 6), () => this.sfx('bubble', pan()));
        break;
      }
      default: {
        // Wind body: noise squeezed through a band-pass; gusts move the band and the level.
        // The village bed is the same wind at 60%.
        const lv = this.mood.bed === 'village' ? 0.6 : 1;
        const body = this.layer(ctx, 'bandpass', 300, 0.6, 0.025 * lv);
        const hiss = this.layer(ctx, 'highpass', 2500, 1, 0.004 * lv, 1.7); // blown snow; offset so it doesn't mirror the body
        this.bedSet = (g) => {
          ease(body.f.frequency, 300 + g * 700);
          ease(body.gain, (0.025 + g * 0.11) * lv);
          ease(hiss.gain, (0.004 + g * 0.012) * lv);
        };
        if (lv < 1) {
          // Every 12-30 s a very soft, far-off bell toll (two inharmonic partials), through the reverb.
          this.every(() => rng.range(12, 30), () => {
            const f = mtof(this.composer?.root ?? 50);
            const p = pan();
            this.blip({ freq: f, dur: 4, peak: 0.014, pan: p, to: this.bedBus });
            this.blip({ freq: f * 2.76, dur: 4, peak: 0.006, pan: p, to: this.bedBus });
          });
        }
      }
    }
  }

  /** 0..1 drives the current bed (wind strength, fire busyness, ...). */
  setIntensity(g: number): void {
    this.live.intensity = clamp(g, 0, 1);
    if (this.started) this.bedSet(this.live.intensity);
    // Wind and currents also swell the reverb a little.
    if (this.ctx && this.wet) this.wet.gain.setTargetAtTime(0.5 + 0.12 * this.live.intensity, this.ctx.currentTime, 0.8);
  }

  /** 0..1: how lively the scene is. Steers melody density, the pulsing arpeggio and the form. */
  setEnergy(e: number): void {
    this.live.energy = clamp(e, 0, 1);
  }

  /** The scene did something: the music answers with a small gesture or a change of section. */
  cue(name: Cue, pan: number): void {
    this.composer?.cue(name, clamp(pan, -1, 1));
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
    const noise = (o: BurstOpts) => this.burst({ ...o, pan });
    const tone = (o: BlipOpts) => this.blip({ ...o, pan });
    const bp = (freq: number, dur: number, peak: number, q = 1, o: Partial<BurstOpts> = {}): BurstOpts =>
      ({ type: 'bandpass', freq, q, dur, peak, ...o });

    switch (kind) {
      case 'snow': return noise(bp(1800, 0.07, 0.05)); // quick attack, fast decay = a crunch
      case 'paw': return noise(bp(2600, 0.04, 0.02));
      case 'stone': return noise(bp(1200, 0.05, 0.03, 1.5));
      case 'leaf': // two bursts a hair apart = dry crackle
        noise(bp(3500, 0.09, 0.035, 0.8));
        return noise(bp(3500, 0.03, 0.015, 0.8, { delay: 0.025 }));
      case 'puff': return noise({ type: 'lowpass', freq: 700, dur: 0.14, peak: 0.05, attack: 0.01 });
      case 'swish': return noise({ type: 'highpass', freq: 2000, dur: 0.25, peak: 0.02, attack: 0.08 }); // slow attack = passing by
      case 'wood': // a hollow knock: a tone and its octave
        tone({ freq: 180, dur: 0.08, peak: 0.027 });
        return tone({ freq: 360, dur: 0.08, peak: 0.013 });
      case 'tap':
        tone({ freq: 900, dur: 0.04, peak: 0.015 });
        return noise(bp(4000, 0.04, 0.015, 2, { attack: 0.002 }));
      case 'bubble': return tone({ freq: 300, freqTo: 900, sweep: 0.06, dur: 0.08, peak: 0.03 }); // fast upward sweep
      case 'chime': { // a tiny bell two octaves above the melody, through the reverb
        const c = this.composer;
        return tone({ freq: mtof((c?.root ?? 50) + 48 + this.rng.pick(c?.ladder ?? [0, 2, 4, 7, 9])), dur: 1.2, peak: 0.02, to: this.sfxBus });
      }
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.applyVolumes(0.1);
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
