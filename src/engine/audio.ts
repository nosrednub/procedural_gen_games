// All sound is synthesised here with the Web Audio API: no audio files.
// Beds (wind, fire, water...) and sound effects are filtered noise or sine blips;
// the music is a tiny generative composer that picks notes from scales and
// hands them to synth instruments.

import { RNG } from './rng';
import type { Mood } from './scene';
import { rhythmBus } from './world';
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

/** One on-screen character as the music sees it (the app sends up to ~8, about once a second). */
export interface CastMember {
  /** Stable while the character stays in the cast. */
  id: number;
  /** Personality seed: the same seed always makes the same motif. */
  seed: number;
  /** Primary trait: picks the instrument and the shape of the motif. */
  trait: string;
  kind: string;
  /** Screen x, -1..1. */
  pan: number;
  /** Closeness to the middle of the view (and the zoom), 0..1. */
  near: number;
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

  noteOn(midi: number, when: number, dur: number, vel: number, p?: number): void {
    const { ctx } = this;
    const f = mtof(midi);
    const lp = filter(ctx, 'lowpass', this.cutoff);
    const holdEnd = Math.max(when + 2, when + dur);
    const end = holdEnd + 2.5;
    // Envelope: slow fade in, hold, slow fade out.
    const env = sustain(ctx, when, when + 2, holdEnd, end, vel * 0.09);
    if (p === undefined) lp.connect(env).connect(this.out);
    else lp.connect(env).connect(panner(ctx, p)).connect(this.out); // (a panned pad is only used for cast motifs)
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

/** Plucky synth bass: a bright wave whose lowpass closes quickly (a "pew" that thumps), so each note is short. */
class PluckBass implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode, private tone: { wave: OscillatorType; cutoff: number; level: number }) {}

  noteOn(midi: number, when: number, _dur: number, vel: number, p?: number): void {
    const { ctx, tone } = this;
    const lp = filter(ctx, 'lowpass', tone.cutoff * 2.5, 1.2);
    lp.frequency.setValueAtTime(tone.cutoff * 2.5, when);
    lp.frequency.exponentialRampToValueAtTime(tone.cutoff * 0.5, when + 0.22); // the closing filter is the "pluck"
    const env = strike(ctx, when, 0.006, vel * tone.level, when + 0.45);
    if (p === undefined) lp.connect(env).connect(this.out);
    else lp.connect(env).connect(panner(ctx, p)).connect(this.out);
    const o = osc(ctx, tone.wave, mtof(midi), lp, when, when + 0.5);
    o.onended = () => dispose(o, lp, env);
  }
}

/** Warm lo-fi keys: two triangles a hair apart (chorus) through a dull lowpass, with a soft quick-fading envelope. */
class Keys implements Instrument {
  constructor(private ctx: AudioContext, private out: AudioNode, private rng: RNG) {}

  noteOn(midi: number, when: number, dur: number, vel: number, p?: number): void {
    const { ctx } = this;
    const f = mtof(midi);
    const end = when + Math.max(0.4, dur);
    const lp = filter(ctx, 'lowpass', 1800);
    const env = strike(ctx, when, 0.012, vel * 0.1, end);
    const pan = panner(ctx, p ?? this.rng.range(-0.3, 0.3));
    lp.connect(env).connect(pan).connect(this.out);
    const a = osc(ctx, 'triangle', f, lp, when, end + 0.05);
    const b = osc(ctx, 'triangle', f * 1.006, lp, when, end + 0.05);
    a.onended = () => dispose(a, b, lp, env, pan);
  }
}

/** Drum voices are not pitched notes, so they get their own tiny interface. */
export type DrumKind = 'kick' | 'snare' | 'hat' | 'brush';
interface Percussion {
  hit(kind: DrumKind, when: number, vel: number, pan?: number): void;
}

/** Soft synthesised drums: a sine kick with a quick pitch drop, and bandpassed-noise snare / hats / brush. */
class Drums implements Percussion {
  constructor(private ctx: AudioContext, private out: AudioNode, private noise: AudioBuffer) {}

  hit(kind: DrumKind, when: number, vel: number, pan = 0): void {
    const { ctx } = this;
    const t = Math.max(when, ctx.currentTime);
    if (kind === 'kick') {
      // Pitch falls 110 -> 48 Hz in 80 ms: that downward "thump" is what the ear hears as a kick.
      const env = strike(ctx, t, 0.003, vel * 0.16, t + 0.32);
      env.connect(this.out);
      const o = osc(ctx, 'sine', 110, env, t, t + 0.36);
      o.frequency.setValueAtTime(110, t); // anchor the start, or the ramp would begin at time zero
      o.frequency.exponentialRampToValueAtTime(48, t + 0.08);
      o.onended = () => dispose(o, env);
      return;
    }
    // [filter type, centre Hz, Q, length, attack, level]: snare is mid, hat is bright and short, brush is slow and airy.
    const [type, freq, q, dur, attack, level]: [BiquadFilterType, number, number, number, number, number] =
      kind === 'snare' ? ['bandpass', 2400, 0.7, 0.16, 0.006, 0.07]
        : kind === 'hat' ? ['highpass', 6500, 0.7, 0.05, 0.002, 0.035]
          : ['bandpass', 5000, 0.6, 0.14, 0.03, 0.03];
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = filter(ctx, type, freq, q);
    const env = strike(ctx, t, attack, vel * level, t + dur);
    const p = panner(ctx, clamp(pan, -1, 1));
    src.connect(f).connect(env).connect(p).connect(this.out);
    src.start(t, Math.random() * 3, dur + 0.02); // random start point, like the effect noise
    src.onended = () => dispose(src, f, env, p);
    if (kind === 'snare') {
      // A faint tone under the noise gives the snare a body.
      const tone = strike(ctx, t, 0.003, vel * 0.03, t + 0.09);
      tone.connect(p);
      const o = osc(ctx, 'sine', 190, tone, t, t + 0.1);
      o.onended = () => dispose(o, tone);
    }
  }
}

// --------------------------------------------------------------------- styles

export type StyleId = 'ambient' | 'musicbox' | 'groove' | 'lofi' | 'drone';
export const STYLES: { id: StyleId; label: string }[] = [
  { id: 'ambient', label: 'ambient' },
  { id: 'musicbox', label: 'music box' },
  { id: 'groove', label: 'workshop groove' },
  { id: 'lofi', label: 'lo-fi' },
  { id: 'drone', label: 'drone' },
];

/** Drum thresholds are energy levels (0..1) at which each part joins in. */
interface BeatSpec { kick: number; snare: number; hat: number; snareAt: number; hatAt: number; ghostAt: number; swing: number; kickExtra: number }

/**
 * One row per style: which parts play and how loud. The Composer reads this table
 * instead of branching on the style's name, so adding a style means adding a row.
 */
interface StyleSpec {
  tempo: number; // beat-length multiplier (1.15 = 15% slower)
  bpm?: [number, number]; // replaces the scene's tempo range
  pad: number; // pad level (0 = no pad)
  cut: number; // pad lowpass multiplier (lower = warmer)
  melody: number; // melody density multiplier (0 = none)
  leads: 'scene' | 'solo' | Lead[]; // scene: the scene's lead plus seeded extras; solo: the scene's lead only
  bass: 'long' | 'pluck' | 'pedal' | 'none'; // long: a note per chord; pluck: a short seeded pattern; pedal: one tonic per section
  bassTone?: { wave: OscillatorType; cutoff: number; level: number };
  beat?: BeatSpec; // drums
  keys: boolean; // lo-fi chord stabs
  work: boolean; // the scene's hammering/knocking is quantised into tuned percussion
  arp: boolean; // the pulsing arpeggio and the counter line
  gestures: boolean; // cues like 'finish' may play a short lead gesture
  slow: boolean; // chords change every two bars
  crackle: boolean; // vinyl crackle
  music: number; // music bus level
  motif: number; // how readily the cast's motifs play (0..1)
  bed: number; // ambience bed level
}

export const SPECS: Record<StyleId, StyleSpec> = {
  // `music` levels are matched by measurement so every style plays about as loud as ambient.
  // Exactly the original behaviour: every multiplier is 1 and every extra part is off.
  ambient: { tempo: 1, pad: 1, cut: 1, melody: 1, leads: 'scene', bass: 'long', keys: false, work: false, arp: true, gestures: true, slow: false, crackle: false, music: 1, bed: 1, motif: 1 },
  // A wind-up music box: slow, sparse and high, with almost no pad.
  musicbox: { tempo: 1.15, pad: 0.3, cut: 0.8, melody: 0.55, leads: ['celesta', 'bell'], bass: 'none', keys: false, work: false, arp: false, gestures: true, slow: false, crackle: false, music: 6, bed: 1, motif: 0.8 },
  // A quiet beat at the scene's tempo; the elves' work joins in as tuned percussion.
  groove: {
    tempo: 1, pad: 0.75, cut: 0.8, melody: 0.3, leads: 'solo', bass: 'pluck', bassTone: { wave: 'sawtooth', cutoff: 650, level: 0.16 },
    beat: { kick: 1, snare: 0.8, hat: 0.8, snareAt: 0.25, hatAt: 0.4, ghostAt: 0.7, swing: 0, kickExtra: 0 },
    keys: false, work: true, arp: false, gestures: true, slow: false, crackle: false, music: 3, bed: 1, motif: 0.6,
  },
  // Slow, swung, dusty: soft drums, warm keys on the off-beats.
  lofi: {
    tempo: 1, bpm: [60, 72], pad: 0.35, cut: 0.7, melody: 0.45, leads: 'solo', bass: 'pluck', bassTone: { wave: 'triangle', cutoff: 500, level: 0.22 },
    beat: { kick: 0.8, snare: 0.5, hat: 0.6, snareAt: 0, hatAt: 0.1, ghostAt: 0.5, swing: 0.14, kickExtra: 0.35 },
    keys: true, work: false, arp: false, gestures: true, slow: false, crackle: true, music: 3.2, bed: 1, motif: 0.7,
  },
  // No rhythm, no melody: long pad chords over a tonic pedal, with the bed brought forward.
  drone: { tempo: 1, pad: 1.25, cut: 0.9, melody: 0, leads: 'solo', bass: 'pedal', keys: false, work: false, arp: false, gestures: false, slow: true, crackle: false, music: 2.6, bed: 1.7, motif: 0.25 },
};

/** Everything a style plays with. Each style gets its own, on its own fader, so two styles can crossfade. */
interface Rig {
  out: GainNode;
  pad: Pad;
  leads: Instrument[];
  bass: Instrument | null;
  perc: Percussion | null;
  keys: Instrument | null;
  work: Instrument | null;
}

// ------------------------------------------------------------------- composer

const MODES: Record<Mood['scale'], number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
};
/** The cast's bus sits at this fraction of the style's music level: always under the existing lead. */
const MOTIF_LEVEL = 0.55;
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

// ------------------------------------------------------------------ cast motifs

type MotifVoice = 'bell' | 'celesta' | 'marimba' | 'kalimba' | 'flute' | 'keys' | 'pad' | 'pluck';
type MotifVoices = Record<MotifVoice, Instrument>;
interface Motif { voice: MotifVoice; notes: { d: number; s: number }[]; oct: number; vel: number; len: number; late: number }
interface MotifTemplate { voice: MotifVoice; idx: number[]; steps: number[]; oct: number; vel: number; len: number; late?: number; fixed?: boolean }

/** Motif notes are steps of a major-pentatonic-like ladder of scale degrees (0 1 2 4 5): they fit any mode and any chord. */
const PENTA_DEG = [0, 1, 2, 4, 5];
const ladderDeg = (i: number) => PENTA_DEG[((i % 5) + 5) % 5] + 7 * Math.floor(i / 5);

/** One shape per trait: ladder steps, which 8th of a bar-of-16 each falls on, an octave, a loudness and a note length in beats. */
const MOTIFS: Record<string, MotifTemplate> = {
  cheerful: { voice: 'bell', idx: [0, 1, 2, 3], steps: [0, 2, 4, 7], oct: 24, vel: 0.2, len: 2 }, // bright rising figure
  sleepy: { voice: 'pad', idx: [2, 0], steps: [0, 8], oct: 0, vel: 0.7, len: 6, fixed: true }, // two slow low notes
  playful: { voice: 'kalimba', idx: [0, 3, 1, 4, 2], steps: [0, 1, 4, 5, 8], oct: 24, vel: 0.16, len: 1.5 }, // skipping
  grumpy: { voice: 'pluck', idx: [0, 0, 2, 0], steps: [0, 3, 6, 10], oct: 0, vel: 0.22, len: 0.6 }, // little bass line
  curious: { voice: 'flute', idx: [0, 2, 1, 4], steps: [0, 3, 6, 9], oct: 12, vel: 0.4, len: 2 }, // a question, ending up
  proud: { voice: 'keys', idx: [0, 2, 3], steps: [0, 4, 8], oct: 12, vel: 0.4, len: 3 }, // slow and stately
  shy: { voice: 'celesta', idx: [3, 2, 3], steps: [0, 5, 9], oct: 24, vel: 0.12, len: 2 }, // very soft
  hungry: { voice: 'marimba', idx: [0, 1, 0, 2, 0], steps: [0, 2, 4, 6, 8], oct: 12, vel: 0.16, len: 1 }, // chewing
  clumsy: { voice: 'kalimba', idx: [1, 0, 2, 1], steps: [1, 4, 7, 9], oct: 12, vel: 0.15, len: 1.2, late: 0.05, fixed: true }, // a hair late
  polite: { voice: 'bell', idx: [3, 2, 0], steps: [0, 4, 8], oct: 24, vel: 0.14, len: 2 }, // gentle, settling
};

/** Pure: the same seed, trait and kind always make the same motif (3-5 notes). */
function makeMotif(seed: number, trait: string, kind: string): Motif {
  const T = MOTIFS[trait] ?? MOTIFS.polite;
  const r = new RNG((seed ^ 0x6d6f7469) >>> 0);
  const shift = r.pick([-1, 0, 0, 1]);
  let last = -1;
  const notes = T.idx.map((i, k) => {
    let s = T.steps[k] + (!T.fixed && k > 0 && r.chance(0.3) ? r.pick([-1, 1]) : 0);
    s = clamp(Math.max(s, last + 1), 0, 15);
    last = s;
    return { d: ladderDeg(i + shift), s };
  });
  const high = kind === 'bird' || kind === 'fish';
  return { voice: T.voice, notes, oct: T.oct + (high && T.oct >= 12 ? 12 : 0), vel: T.vel, len: T.len, late: T.late ?? 0 };
}

interface Voice { id: number; motif: Motif; pan: number; near: number; pinned: boolean; gone: boolean }
const MODE_ORDER: Mood['scale'][] = ['lydian', 'major', 'mixolydian', 'dorian', 'aeolian'];
const HOME: Chord = { deg: 0, tones: COLOURS.tri };

type Kind = 'sparse' | 'theme' | 'flow' | 'drone';
interface MotifNote { i: number; s: number } // ladder index, step within the bar

/** Decides which notes to play. It never touches audio nodes, only Instrument.noteOn. */
export class Composer {
  private rng: RNG;
  readonly root: number;
  /** The melody's pentatonic ladder: minor modes get the minor pentatonic. */
  get ladder(): number[] {
    return this.scaleName === 'dorian' || this.scaleName === 'aeolian' ? MINOR_PENTA : MAJOR_PENTA;
  }
  private scaleName: Mood['scale'];
  // Cast motifs (see setCast): a separate stream, so ambient composition is untouched without a cast.
  private mrng: RNG;
  private motifs: MotifVoices | null = null;
  private cast: CastMember[] = [];
  private voices: Voice[] = [];
  private motifCache = new Map<string, Motif>();
  private phraseLeft = 0;
  private phraseLen = 2;
  private phraseBar = 0;
  private arrivals: number[] = [];
  private gatherNext = false;
  private resolveNext = false;
  private stormS = 0; // eased copies of the weather
  private sparkleS = 0;
  private liltS = 0; // activity rhythm (see liltStep / glideBar), eased once per phrase
  private glideS = 0;
  private liltOn = false;
  /** For tests and the dev console: what the cast has made the music do. */
  readonly stats = { phrases: 0, plays: 0, notes: {} as Record<string, number>, resolutions: 0, gathers: 0, arrivals: 0, drops: 0, twinkles: 0, modes: [] as string[], lilt: 0, glides: 0, log: [] as string[] };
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
  // Style: a row of the SPECS table and the instruments built for it (see configure()).
  // `srng` is a separate stream, so style choices never disturb the ambient composition.
  private spec: StyleSpec = SPECS.ambient;
  private srng: RNG;
  private moodBeat: number;
  private pad!: Pad;
  private leads!: Instrument[];
  private bass: Instrument | null = null;
  private perc: Percussion | null = null;
  private keys: Instrument | null = null;
  private bassPat = { core: [0], extra: [] as number[] };
  private comp: number[] = [];

  constructor(seed: number, mood: Mood, private live: { energy: number; intensity: number; storm: number; sparkle: number; zoom: number; lilt?: number; glide?: number }) {
    this.mrng = new RNG(seed ^ 0x6d6f74);
    this.scaleName = mood.scale;
    this.srng = new RNG(seed ^ 0x57e1e);
    this.rng = new RNG(seed ^ 0x5eed);
    this.root = this.rng.pick(mood.roots);
    this.baseBeat = this.moodBeat = 60 / this.rng.range(mood.bpm[0], mood.bpm[1]);
    this.prog = this.rng.pick(PROGRESSIONS);
    this.chord = this.prog[0];
    this.voice = null!; // set by configure()
    this.phase = this.rng.range(0, 6.28);
    this.scale = MODES[mood.scale];
    this.baseMood = mood.scale;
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

  /** Switch to a style (called at a bar line): new instruments, tempo and part levels. The harmony carries on. */
  configure(spec: StyleSpec, rig: Rig): void {
    this.spec = spec;
    this.pad = rig.pad;
    this.leads = rig.leads;
    this.bass = rig.bass;
    this.perc = rig.perc;
    this.keys = rig.keys;
    this.voice = rig.leads[0];
    this.baseBeat = spec.bpm ? 60 / this.srng.range(spec.bpm[0], spec.bpm[1]) : this.moodBeat;
    this.makeBassPattern();
  }

  /** Quarter-note length now: drifts +-6% over minutes and slows ~10% at night. */
  get beat(): number {
    return this.baseBeat * this.tempo * this.spec.tempo;
  }

  /** A chord tone of the current chord as a midi note, `oct` octaves above the key's third octave. For pitched percussion. */
  chordTone(oct: number): number {
    const t = this.chord.tones;
    return this.degree(this.chord.deg + this.srng.pick(t)) + 24 + 12 * oct;
  }

  /** A simple seeded bass pattern over one 4-beat measure (8 steps): a few core notes, plus extras that need energy. */
  private makeBassPattern(): void {
    const { srng } = this;
    const second = srng.pick([3, 5, 6]);
    const pool = [2, 3, 4, 5, 6, 7].filter((x) => x !== second);
    this.bassPat = { core: [0, second], extra: [srng.pick(pool), srng.pick(pool)] };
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
      case 'finish': // the next chord is home; and a short rising arpeggio of the current chord
        this.resolveNext = true;
        if (!this.spec.gestures) break;
        [0, 2, 4, 7].forEach((k, n) => this.leads[0].noteOn(this.degree(d + k) + 24, when + (n * this.beat) / 3, 2, 0.3, q.pan));
        break;
      case 'arrive': { // the arriving character's instrument fades in under the next phrase
        let best: CastMember | null = null;
        for (const c of this.cast) if (!best || Math.abs(c.pan - q.pan) < Math.abs(best.pan - q.pan)) best = c;
        if (best && !this.arrivals.includes(best.id)) this.arrivals.push(best.id);
        if (!this.spec.gestures) break;
        this.leads[0].noteOn(this.degree(4) + 24, when, 2, 0.25, q.pan);
        this.leads[0].noteOn(this.degree(0) + 36, when + this.beat / 2, 2, 0.25, q.pan);
        break;
      }
      case 'gather': this.forced = 'theme'; this.gatherNext = true; break; // and the cast lines up on the next downbeat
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
      this.pad.noteOn(this.key + 12, when, barLen + 1, 0.35 * this.spec.pad);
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
    const sp = this.spec;
    this.stormS += (this.live.storm - this.stormS) * 0.3; // weather eases in over bars
    this.sparkleS += (this.live.sparkle - this.sparkleS) * 0.3;
    if (this.phraseLeft <= 0) this.newPhrase();
    const drone = this.kind === 'drone' || sp.slow;
    if (!drone || this.barInSec % 2 === 0) {
      const len = drone ? barLen * 2 : barLen; // drones hold each chord for two bars
      this.chord = this.prog[(drone ? this.barInSec >> 1 : this.barInSec) % 4];
      if (this.resolveNext) { // something finished: the harmony comes home
        this.resolveNext = false;
        this.chord = HOME;
        this.stats.resolutions++;
      }
      const d = this.chord.deg;
      const tones = this.chord.tones.map((t) => d + t);
      if (rng.chance(0.35)) tones.push(d + 8); // colour tone: the 9th
      const vel = 0.5 * (1 + 0.25 * this.live.intensity) * sp.pad; // wind/current swells the pad a little
      for (const t of tones) this.pad.noteOn(this.degree(t) + 12, when, len + 0.5, vel);
      if (sp.bass === 'long') this.bass?.noteOn(this.degree(d) - 12, when, len, 0.6);
    }
    // A pedal bass holds the tonic for the whole section and only moves when the section (and maybe the key) changes.
    if (sp.bass === 'pedal' && this.barInSec === 0) this.bass?.noteOn(this.degree(0) - 12, when, barLen * (this.barsLeft + 1), 0.6);
    if (sp.keys) this.comp = this.srng.pick([[3, 11], [3, 7, 13], [1, 5, 11], [3, 9, 15]]); // off-beat stab positions this bar
    this.restBar = rng.chance(0.25); // sometimes the melody just breathes
    this.barInSec++;
    this.bright *= 0.85;
    this.pad.cutoff = this.padBase * (1 + 0.4 * this.live.energy) * (1 + 0.5 * this.bright) * sp.cut * (1 - 0.3 * this.stormS);
    this.motifBar(when, night);
    this.phraseBar++;
    this.phraseLeft--;
  }

  // ---- cast motifs

  /** The cast changed (about once a second). Anyone who left keeps their voice until the phrase ends. */
  setCast(cast: CastMember[]): void {
    this.cast = cast.slice(0, 8);
    for (const v of this.voices) {
      const c = this.cast.find((m) => m.id === v.id);
      if (!c) v.gone = true;
      else { v.pan = c.pan; v.near = c.near; }
    }
  }

  setMotifVoices(v: MotifVoices): void {
    this.motifs = v;
  }

  private motifFor(c: { seed: number; trait: string; kind: string }): Motif {
    const key = `${c.seed}|${c.trait}|${c.kind}`;
    let m = this.motifCache.get(key);
    if (!m) { this.motifCache.set(key, (m = makeMotif(c.seed, c.trait, c.kind))); if (this.motifCache.size > 64) this.motifCache.delete(this.motifCache.keys().next().value!); }
    return m;
  }

  /** At most 3 melodic voices at once: the lead, plus two motifs (one while the counter line or arpeggio is going). */
  private motifLimit(): number {
    return this.spec.arp && this.live.energy > 0.5 && this.kind !== 'sparse' ? 1 : 2;
  }

  /** A new phrase (2 or 4 bars): ease the mode toward the weather, drop voices that left, pick voices from the cast. */
  private newPhrase(): void {
    const m = this.mrng;
    this.stats.phrases++;
    for (const v of this.voices) if (v.gone) { this.stats.drops++; this.stats.log.push(`drop ${v.id}`); }
    this.phraseLen = m.pick([2, 4]);
    this.phraseLeft = this.phraseLen;
    this.phraseBar = 0;
    // Activity rhythm eases in over phrases and only switches on or off at a phrase line.
    this.liltS += ((this.live.lilt ?? 0) - this.liltS) * 0.5;
    this.glideS += ((this.live.glide ?? 0) - this.glideS) * 0.5;
    this.liltOn = this.liltS > 0.3;
    // Storm leans dark (dorian/aeolian), sparkle leans lydian; one step per phrase.
    const base = MODE_ORDER.indexOf(this.baseScale);
    const dark = this.stormS > 0.7 ? 2 : this.stormS > 0.35 ? 1 : 0;
    const bright = this.sparkleS > 0.8 ? 2 : this.sparkleS > 0.5 ? 1 : 0;
    const goal = clamp(base + dark - bright, 0, 4);
    const cur = MODE_ORDER.indexOf(this.scaleName);
    if (goal !== cur) {
      this.scaleName = MODE_ORDER[cur + Math.sign(goal - cur)];
      this.scale = MODES[this.scaleName];
      this.stats.modes.push(this.scaleName);
    }
    // Voices: arrivals first (pinned, fading in), then the nearest, weighted.
    this.voices = [];
    const max = this.motifLimit();
    while (this.arrivals.length && this.voices.length < max) {
      const id = this.arrivals.shift()!;
      const c = this.cast.find((x) => x.id === id);
      if (c) { this.voices.push({ id, motif: this.motifFor(c), pan: c.pan, near: c.near, pinned: true, gone: false }); this.stats.arrivals++; }
    }
    this.arrivals.length = 0;
    const pool = this.cast.filter((c) => !this.voices.some((v) => v.id === c.id));
    while (this.voices.length < 2 && pool.length) {
      const w = pool.map((c) => 0.05 + c.near * c.near);
      let r = m.range(0, w.reduce((a, b) => a + b, 0));
      let k = 0;
      while (k < pool.length - 1 && (r -= w[k]) > 0) k++;
      const c = pool.splice(k, 1)[0];
      this.voices.push({ id: c.id, motif: this.motifFor(c), pan: c.pan, near: c.near, pinned: false, gone: false });
    }
  }

  private get baseScale(): Mood['scale'] { return this.baseMood; }
  private baseMood: Mood['scale'] = 'major';

  /** Play one motif now (quantised by the caller): notes sit on the 8th-note grid from `when`. */
  private playMotif(mo: Motif, when: number, vel: number, pan: number, align = false): void {
    const inst = this.motifs?.[mo.voice];
    if (!inst) return;
    const sd = this.beat / 2;
    const first = align ? mo.notes[0].s : 0;
    const p = clamp(pan * 0.8, -1, 1);
    for (const n of mo.notes) {
      const midi = clamp(this.degree(n.d) + mo.oct, 33, 100);
      inst.noteOn(midi, when + (n.s - first) * sd + mo.late, mo.len * this.beat, vel, p);
    }
    const st = this.stats;
    st.plays++;
    st.notes[mo.voice] = (st.notes[mo.voice] ?? 0) + mo.notes.length;
  }

  /** What a motif plays at, given distance, zoom, weather and the hour. */
  private motifVel(mo: Motif, near: number, night: number): number {
    return mo.vel * (0.7 + 0.5 * near) * (0.75 + 0.5 * this.live.zoom) * (1 - 0.3 * this.stormS) * (1 - 0.3 * night);
  }

  /** Once per bar: the phrase's voices take turns. Closer view = more often and a little louder; a storm thins them out. */
  private motifBar(when: number, night: number): void {
    if (!this.motifs) return;
    const { mrng: m, voices } = this;
    const sp = this.spec;
    const b = this.phraseBar;
    if (this.gatherNext) { // the nearest voices line up on one downbeat; the lead rests
      this.gatherNext = false;
      const top = [...this.cast].sort((x, y) => y.near - x.near).slice(0, this.motifLimit());
      if (top.length) {
        this.stats.gathers++;
        this.restBar = true;
        for (const c of top) { const mo = this.motifFor(c); this.playMotif(mo, when, this.motifVel(mo, c.near, night) * 1.1, c.pan, true); }
        this.stats.log.push(`gather ${top.length}`);
        return;
      }
    }
    const zf = 0.35 + 1.1 * this.live.zoom; // zoomed in: motifs come forward; far: one wash
    let played = 0;
    const limit = this.motifLimit();
    voices.slice(0, limit).forEach((v, vi) => {
      const slot = this.phraseLen === 4 ? b === vi || b === vi + 2 : b === vi % this.phraseLen;
      if (!v.pinned && !slot) return;
      const p = clamp(0.5 * sp.motif * zf * (0.6 + 0.8 * v.near) * (1 - 0.5 * this.stormS) * (1 - 0.4 * night), 0, 0.95);
      if (!v.pinned && !m.chance(p)) return;
      let vel = this.motifVel(v.motif, v.near, night);
      if (v.pinned) vel *= 0.35 + 0.65 * (b / Math.max(1, this.phraseLen - 1)); // fades in under the phrase
      if (v.gone && b === this.phraseLen - 1) vel *= 0.6; // leaving: fades out
      if (vel <= 0.01) return;
      this.playMotif(v.motif, when, vel * (sp.melody === 0 ? 0.8 : 1), v.pan);
      this.stats.log.push(`bar${b} ${v.motif.voice}${v.pinned ? ' (arrival)' : ''}${v.gone ? ' (leaving)' : ''}`);
      played++;
    });
    // Sparkle: a rare high bell, only when the motifs leave room (never more than three melodic voices).
    if (this.sparkleS > 0.3 && played + 1 <= limit && sp.motif > 0.3 && m.chance(this.sparkleS * 0.6)) {
      const s = 2 * Math.floor(m.range(0, 8));
      this.motifs.bell.noteOn(clamp(this.degree(ladderDeg(m.pick([5, 6, 7, 8]))) + 36, 60, 100), when + (s * this.beat) / 2, 2, 0.14, m.range(-0.6, 0.6));
      this.stats.twinkles++;
      played++;
    }
    this.glideBar(when, played, limit);
  }

  /** A click: play this character's motif once, softly, on the next 8th note. */
  motifOnce(c: { seed: number; trait: string; kind: string; pan: number }, when: number): void {
    const mo = this.motifFor(c);
    this.playMotif(mo, when, this.motifVel(mo, 0.7, 0) * 0.8, c.pan);
    this.stats.log.push(`click ${mo.voice}`);
  }

  /** Drums, once per half-beat. Kick on beats 1 and 3, snare/brush on 2 and 4, hats on off-beats; energy brings parts in. */
  private drums(s: number, when: number, night: number): void {
    const b = this.spec.beat;
    const p = this.perc;
    if (!b || !p) return;
    const { srng: r } = this;
    const e = this.live.energy;
    const soft = 1 - 0.4 * night; // quieter at night
    const human = () => r.range(0.85, 1.15); // velocity wobble
    const jit = () => r.range(-0.01, 0.01); // +-10 ms timing wobble
    const sixteenth = (this.beat / 2) * (0.5 + b.swing); // the "e" 16th after this step; swing pushes it late
    if (s % 4 === 0) p.hit('kick', when, b.kick * soft);
    else if (b.kickExtra && s % 8 === 5 && r.chance(b.kickExtra)) p.hit('kick', when, b.kick * 0.6 * soft);
    if (s % 4 === 2 && e >= b.snareAt) p.hit('snare', when + jit(), b.snare * soft * human());
    if (s % 2 === 1 && e >= b.hatAt && night < 0.6 && r.chance(0.5 + 0.5 * e)) p.hit('hat', when + jit(), b.hat * soft * human(), r.range(-0.3, 0.3));
    if (e >= b.ghostAt && night < 0.4 && r.chance(0.4)) p.hit('hat', when + sixteenth + jit(), b.hat * 0.5 * soft * human(), r.range(-0.3, 0.3));
  }

  /** The plucky bass line: chord roots (sometimes the 5th or octave) on a seeded pattern; extra notes need energy. */
  private bassLine(s: number, when: number, night: number): void {
    if (this.spec.bass !== 'pluck' || !this.bass) return;
    const m = s % 8;
    const { core, extra } = this.bassPat;
    if (!core.includes(m) && !(extra.includes(m) && this.live.energy > 0.45 && night < 0.5)) return;
    const d = this.chord.deg;
    const note = m === 0 ? 0 : this.srng.pick([0, 0, 4, 7]); // 0: root, 4: scale 5th, 7: octave
    this.bass.noteOn(this.degree(d + note) - 12, when, 0.4, 0.6 * (1 - 0.3 * night));
  }

  /** Lo-fi keys: the current chord, lightly strummed, on this bar's off-beat positions. */
  private keyStabs(s: number, when: number, night: number): void {
    if (!this.keys || !this.comp.includes(s) || this.srng.chance(0.6 * night)) return;
    const d = this.chord.deg;
    const vel = (0.45 + 0.15 * this.live.energy) * (1 - 0.3 * night);
    this.chord.tones.forEach((t, i) => this.keys!.noteOn(this.degree(d + t) + 12, when + i * 0.012, this.beat * 1.5, vel));
  }

  /**
   * Skaters and swayers lean the music into a lilt: soft pulses every 3 beats (bass, then two chord tones) on the pad and bass,
   * so no extra melodic voice. Very quiet, and only for whole phrases.
   */
  private liltStep(s: number, when: number, night: number): void {
    if (!this.liltOn || this.kind === 'drone' || this.spec.slow || (s !== 0 && s !== 6 && s !== 12)) return;
    const v = 0.14 * this.liltS * (1 - 0.3 * night) * this.spec.pad;
    const d = this.chord.deg;
    const dur = this.beat * 2.5;
    if (s === 0) (this.bass ?? this.pad).noteOn(this.degree(d) - (this.bass ? 12 : 0), when, dur, v * 1.6);
    else this.pad.noteOn(this.degree(d + this.chord.tones[s === 6 ? 1 : 2 % this.chord.tones.length]) + 12, when, dur, v);
    this.stats.lilt++;
  }

  /** Sleds and slides: at the end of a phrase, sometimes a soft run down (or up) the ladder on the bell. Counts as the sparkle bell: one melodic voice. */
  private glideBar(when: number, played: number, limit: number): void {
    const m = this.mrng;
    if (this.glideS < 0.25 || played + 1 > limit || this.spec.motif <= 0.3 || this.phraseBar !== this.phraseLen - 1 || !m.chance(this.glideS * 0.5)) return;
    const up = m.chance(0.4);
    const top = m.pick([8, 9]);
    const n = 6;
    for (let k = 0; k < n; k++) {
      const i = up ? top - n + 1 + k : top - k;
      const vel = 0.07 + 0.05 * (up ? k / n : 1 - k / n);
      this.motifs?.bell.noteOn(clamp(this.ladderNote(clamp(i, 0, 9)) + 12, 60, 104), when + k * this.beat * 0.2, 1.5, vel, m.range(-0.3, 0.3));
    }
    this.stats.glides++;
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
    const sp = this.spec;
    this.drums(s, when, night);
    this.bassLine(s, when, night);
    this.keyStabs(s, when, night);
    this.liltStep(s, when, night);
    if (this.kind === 'drone' || sp.melody === 0) return;

    // Lively scenes get a very soft pulsing arpeggio of the chord.
    if (sp.arp && e > 0.6 && this.kind !== 'sparse') {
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
        if (sp.melody < 1 && !this.srng.chance(sp.melody)) continue; // sparser styles drop some motif notes
        if (this.stormS > 0.05 && this.mrng.chance(0.5 * this.stormS)) continue; // a storm thins the theme
        const i = v === 1 ? n.i + 2 : v === 2 ? 2 * this.motif[0].i - n.i : n.i;
        this.play(this.ladderNote(clamp(i, 0, 9)), when, rng.range(0.3, 0.45));
      }
      return this.counterLine(s, when);
    }

    // Flow / sparse: a random walk up and down a two-octave pentatonic ladder.
    this.melodyIdx = clamp(this.melodyIdx + rng.pick([-2, -1, -1, 1, 1, 2]), 0, 9);
    const base = s % 4 === 0 ? 0.55 : s % 2 === 0 ? 0.3 : 0.12; // strong beats favoured
    // Sparser at night, busier with energy (0.4x-1.6x), scaled by the scene's density (0.5 = unchanged).
    const p = Math.min(0.9, base * (0.6 + 0.4 * (1 - night)) * (this.density / 0.5) * (0.4 + 1.2 * e) * (this.kind === 'sparse' ? 0.35 : 1) * sp.melody * (1 - 0.5 * this.stormS));
    if (rng.chance(p)) this.play(this.ladderNote(this.melodyIdx), when, rng.range(0.25, 0.5));
  }

  /** A slower, lower line on the second instrument under theme sections, when the scene is lively. */
  private counterLine(s: number, when: number): void {
    if (!this.spec.arp || this.live.energy <= 0.5 || s % 8 !== 0 || !this.rng.chance(0.5)) return;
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
  private live: { energy: number; intensity: number; storm: number; sparkle: number; zoom: number; lilt: number; glide: number } = { energy: 0.5, intensity: 0, storm: 0, sparkle: 0, zoom: 0.5, lilt: 0, glide: 0 }; // shared with the composer
  private motifBus!: GainNode; // the cast's voices: one fader under the music bus, level follows the style
  private cast: CastMember[] = [];
  private lastMotifClick = -9;
  private bedSet: (g: number) => void = () => {};
  private composer: Composer | null = null;
  private wet!: GainNode;
  /** What goes into the master with a place, left to right; and the crossing it goes through when turned over (turnSides). */
  private placed: GainNode[] = [];
  private turned = false;
  private crossing: { join: GainNode; merge: ChannelMergerNode } | null = null;
  private night = 0;
  private stepIdx = 0;
  private nextTime = 0;
  private lastSfx = new Map<Sfx, number>();
  private rng: RNG;
  private styleRng: RNG; // separate from `rng`, so a style never changes the beds or the ambient music
  /** The style asked for (the UI reads this); `activeStyle` is the one actually playing, which changes at a bar line. */
  style: StyleId;
  private activeStyle: StyleId;
  private pendingStyle: StyleId | null = null;
  private rig: Rig | null = null;
  // The beat grid, for quantising the scene's sounds: the last scheduled step and its length.
  private stepTime = 0;
  private stepLen = 0.3;
  private lastWorkHit = -1;

  constructor(private seed: number, private mood: Mood) {
    this.rng = new RNG(seed ^ 0xf00d);
    this.styleRng = new RNG(seed ^ 0x57e1);
    this.style = this.activeStyle = mood.style ?? 'ambient';
  }

  /** Choose a music style. Safe before start(); once playing, it takes effect at the next bar line with a crossfade. */
  setStyle(id: StyleId): void {
    if (!SPECS[id]) return;
    this.style = id;
    if (!this.started) this.activeStyle = id; // init() builds whatever is current when it runs
    else this.pendingStyle = id === this.activeStyle ? null : id;
  }

  /** Must run inside a user gesture, or the browser keeps the context suspended. */
  start(): Promise<void> {
    // `?silent` in the URL keeps a page quiet (for testing several tabs at once).
    // On the main development server (npm run dev) pages stay quiet unless
    // `?sound` is in the URL, so test tabs never play over each other. The steady
    // copy (vite.still.mjs), built copies and the artifact play normally.
    const q = new URLSearchParams(location.search);
    // A page can also turn its sound on for the session when the player asks for it by hand
    // (a click on a sound choice: `Ambience.optIn()`).
    if (q.has('silent') || (Ambience.quietDev() && !q.has('sound'))) return Promise.resolve();
    // Only one tab plays at a time: starting here quiets every other open tab.
    Ambience.channel?.postMessage('take');
    if (Ambience.channel) Ambience.channel.onmessage = () => void this.ctx?.suspend();
    if (this.startPromise && this.ctx?.state === 'suspended') void this.ctx.resume();
    if (!this.startPromise) this.startPromise = this.init();
    return this.startPromise;
  }

  /** True on the development server while sound is off (no `?sound`, and the player hasn't turned it on by hand). */
  static quietDev(): boolean {
    if (!import.meta.env.DEV || import.meta.env.VITE_SOUND) return false;
    try {
      return sessionStorage.getItem('pixel-scenes-sound') !== '1';
    } catch {
      return true;
    }
  }
  /** The player asked for sound by hand (a click): on the development server, sound stays on for this tab's session. */
  static optIn(): void {
    try {
      sessionStorage.setItem('pixel-scenes-sound', '1');
    } catch {}
  }
  private static channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('pixel-scenes-audio') : null;

  private async init(): Promise<void> {
    const ctx = new AudioContext();
    this.ctx = ctx;
    // Phones: a press alone doesn't let sound start (a finger lifting does), and iOS
    // interrupts the sound when the phone locks or another app plays. The next touch
    // wakes it (and takes the sound back from any other tab, as starting does).
    addEventListener(
      'touchend',
      () => {
        if (ctx.state === 'running') return;
        Ambience.channel?.postMessage('take');
        void ctx.resume();
      },
      { passive: true },
    );
    this.buildGraph(ctx);
    await ctx.resume();
    this.buildBed(ctx);
    this.bedSet(this.live.intensity);

    this.activeStyle = this.style;
    this.pendingStyle = null;
    const spec = SPECS[this.activeStyle];
    this.rig = this.makeRig(ctx, this.activeStyle, spec.music);
    this.composer = new Composer(this.seed, this.mood, this.live);
    this.composer.configure(spec, this.rig);
    this.motifBus = gain(ctx, spec.music * MOTIF_LEVEL);
    this.motifBus.connect(this.musicBus);
    this.composer.setMotifVoices(this.makeMotifVoices(ctx, this.motifBus));
    this.composer.setCast(this.cast);
    this.bedBus.gain.value = spec.bed;
    this.nextTime = ctx.currentTime + 0.3;
    setInterval(() => this.tick(), 100);
    // Vinyl crackle (lo-fi): sparse, very quiet clicks on the ambience bus.
    this.every(() => this.styleRng.range(0.08, 0.6), () => {
      if (!SPECS[this.activeStyle].crackle) return;
      const r = this.styleRng;
      this.burst({ type: 'bandpass', freq: r.range(2500, 6000), q: 1, dur: r.range(0.003, 0.012), attack: 0.001, peak: r.range(0.004, 0.012), pan: r.range(-0.6, 0.6), to: this.bedBus });
    });
    this.started = true;
  }

  /** Build every instrument a style plays, on a fader of its own at `level`. */
  private makeRig(ctx: AudioContext, id: StyleId, level: number): Rig {
    const spec = SPECS[id];
    const { mood } = this;
    const out = gain(ctx, level);
    out.connect(this.musicBus);
    // Ambient keeps drawing from the original stream, so it sounds exactly as it always did.
    const rng = id === 'ambient' ? this.rng : this.styleRng;
    let leads: Instrument[];
    if (spec.leads === 'scene') {
      // The scene's lead plays the melody; one or two others (chosen by seed) take turns in some sections.
      const others = LEADS.filter((k) => k !== mood.lead);
      leads = [this.makeLead(ctx, out, mood.lead, rng)];
      for (let n = rng.chance(0.5) ? 2 : 1; n > 0; n--) {
        leads.push(this.makeLead(ctx, out, others.splice(Math.floor(rng.range(0, others.length)), 1)[0], rng));
      }
    } else {
      leads = (spec.leads === 'solo' ? [mood.lead] : spec.leads).map((k) => this.makeLead(ctx, out, k, rng));
    }
    const tone = spec.bassTone;
    const bass = spec.bass === 'none' ? null : spec.bass === 'pluck' && tone ? new PluckBass(ctx, out, tone) : new Bass(ctx, out);
    return {
      out,
      pad: new Pad(ctx, out, mood.padCutoff ?? 1200),
      leads,
      bass,
      perc: spec.beat ? new Drums(ctx, out, this.noise) : null,
      keys: spec.keys ? new Keys(ctx, out, this.styleRng.fork()) : null,
      // The elves' work as music: a short, woody, marimba-like blip.
      work: spec.work ? new Plucked(ctx, out, this.styleRng.fork(), { parts: [sine(1, 0.3, 0.3), sine(3.9, 0.07, 0.07)], attack: 0.002 }) : null,
    };
  }

  /** At a bar line: bring in the new style's instruments, fade the old ones out, and retune the composer. */
  private swapStyle(when: number): void {
    const ctx = this.ctx!;
    const id = this.pendingStyle!;
    const spec = SPECS[id];
    const old = this.rig;
    this.pendingStyle = null;
    this.activeStyle = id;
    this.rig = this.makeRig(ctx, id, 0);
    // Crossfade: the new fader rises over ~1.2 s while the old one dies away; its tails ring out underneath.
    this.rig.out.gain.setValueAtTime(0.25 * spec.music, when);
    this.rig.out.gain.linearRampToValueAtTime(spec.music, when + 1.2);
    this.bedBus.gain.setTargetAtTime(spec.bed, when, 0.8);
    this.motifBus.gain.setTargetAtTime(spec.music * MOTIF_LEVEL, when, 0.8);
    if (old) {
      old.out.gain.setTargetAtTime(0, when, 0.5);
      setTimeout(() => old.out.disconnect(), (when - ctx.currentTime + 5) * 1000);
    }
    this.composer!.configure(spec, this.rig);
  }

  /** The cast's instruments, on their own bus so a style change never rebuilds them. A separate rng keeps the ambient stream as it was. */
  private makeMotifVoices(ctx: AudioContext, out: AudioNode): MotifVoices {
    const r = new RNG(this.seed ^ 0x6d6f76);
    return {
      bell: new Bell(ctx, out, r.fork()),
      celesta: new Plucked(ctx, out, r.fork(), PLUCKS.celesta),
      marimba: new Plucked(ctx, out, r.fork(), PLUCKS.marimba),
      kalimba: new Plucked(ctx, out, r.fork(), PLUCKS.kalimba),
      flute: new Flute(ctx, out, r.fork(), this.noise),
      keys: new Keys(ctx, out, r.fork()),
      pad: new Pad(ctx, out, 700),
      pluck: new PluckBass(ctx, out, { wave: 'triangle', cutoff: 600, level: 0.22 }),
    };
  }

  private makeLead(ctx: AudioContext, out: AudioNode, kind: Lead, from: RNG): Instrument {
    const rng = from.fork();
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
    this.placed = [this.ambDry, mix, wet];
    if (this.turned) this.turnSides(true);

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

  /**
   * Left and right turned over (a picture shown mirrored). Everything with a place goes round through one
   * crossing before the master; speech (radioRig) has none and stays out of it. Not turned, there is
   * nothing extra in the way. Safe before start().
   */
  turnSides(on: boolean): void {
    this.turned = on;
    const ctx = this.ctx;
    if (!ctx || !this.placed.length || on === !!this.crossing) return;
    if (on) {
      const join = gain(ctx, 1);
      // (Always two channels: a sound with only one would otherwise come out of one ear.)
      join.channelCount = 2;
      join.channelCountMode = 'explicit';
      const split = ctx.createChannelSplitter(2);
      const merge = ctx.createChannelMerger(2);
      join.connect(split);
      split.connect(merge, 0, 1);
      split.connect(merge, 1, 0);
      merge.connect(this.master);
      this.crossing = { join, merge };
    }
    const { join, merge } = this.crossing!;
    for (const n of this.placed) {
      n.disconnect(on ? this.master : join);
      n.connect(on ? join : this.master);
    }
    if (!on) {
      merge.disconnect();
      this.crossing = null;
    }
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
    set(this.musicGain, music * music * this.duckM);
    set(this.ambienceGain, ambience * ambience * this.duckA);
    set(this.ambDry, ambience * ambience * this.duckA);
    set(this.master, this.muted ? 0 : master * 0.875); // 0.875 keeps the old 0.7 level at the 0.8 default
  }

  private duckM = 1;
  private duckA = 1;
  private radioBus: GainNode | null = null;

  /** The music's beat now, counted (a whole number on each one), or below 0 with no music to hear: for whoever taps along. */
  get beatNow(): number {
    if (!this.ctx || this.ctx.state !== 'running' || this.vols.music * this.vols.master * this.duckM < 0.02) return -1;
    // (stepTime is the last step scheduled, a little ahead of now; two steps a beat.)
    return Math.max(0, (this.stepIdx - 1) / 2 + (this.ctx.currentTime - this.stepTime) / (2 * this.stepLen));
  }

  /** A car radio: scale the music and the ambience (1 = as set by the sliders), eased over about a second. */
  setDuck(music: number, ambience: number): void {
    this.duckM = clamp(music, 0, 1);
    this.duckA = clamp(ambience, 0, 1);
    this.applyVolumes(0.5);
  }

  /** A bus straight into the master fader (outside the music and ambience faders) for spoken audio. Null before start() and with ?silent. */
  radioRig(): { ctx: AudioContext; out: GainNode } | null {
    const ctx = this.ctx;
    if (!this.started || !ctx) return null;
    if (!this.radioBus) {
      this.radioBus = gain(ctx, 1);
      this.radioBus.connect(this.master);
    }
    return { ctx, out: this.radioBus };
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
      case 'road': {
        // Inside a moving car with a window down: the low roll of tyres, the rush of air
        // past the window (both rise with speed), and now and then a seam in the road.
        const tyres = this.layer(ctx, 'lowpass', 120, 0.8, 0.03);
        const air = this.layer(ctx, 'bandpass', 520, 0.5, 0.02, 0.9);
        const hiss = this.layer(ctx, 'highpass', 3200, 0.7, 0.003, 2.3);
        this.bedSet = (g) => {
          ease(tyres.gain, 0.008 + g * 0.032);
          ease(tyres.f.frequency, 80 + g * 70);
          ease(air.gain, 0.004 + g * g * 0.03);
          ease(air.f.frequency, 380 + g * 320);
          ease(hiss.gain, 0.0005 + g * g * 0.004);
        };
        // Seams and patches in the road: a soft double thud, only while moving.
        this.every(() => rng.range(3, 11), () => {
          if (this.live.intensity < 0.3) return;
          const k = 0.6 + this.live.intensity * 0.4;
          this.burst({ type: 'lowpass', freq: 160, dur: 0.09, peak: 0.03 * k, attack: 0.005, pan: 0, to: this.bedBus });
          setTimeout(() => this.burst({ type: 'lowpass', freq: 150, dur: 0.09, peak: 0.024 * k, attack: 0.005, pan: 0, to: this.bedBus }), 150);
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

  private handAirFx: { rush: { f: BiquadFilterNode; gain: AudioParam }; thump: { f: BiquadFilterNode; gain: AudioParam } } | null = null;
  /**
   * A hand held out of a moving car's window: `k` 0..1 how hard the air blows on it (its pressure on
   * what's out, how square it is to the air), `buffet` 0..1 a passing vehicle's bow wave. A rush that
   * rises and brightens with `k`, and a low thump with each buffet, over the bed (so a closing window
   * muffles them with the rest, setBedMuffle). Built the first time it's called; scenes that never
   * call it are untouched.
   */
  setHandAir(k: number, buffet = 0): void {
    const ctx = this.ctx;
    if (!this.started || !ctx) return;
    if (!this.handAirFx) this.handAirFx = { rush: this.layer(ctx, 'bandpass', 700, 0.9, 0, 0.4), thump: this.layer(ctx, 'lowpass', 160, 0.8, 0, 1.1) };
    const t = ctx.currentTime;
    const a = clamp(k, 0, 1);
    const b = clamp(buffet, 0, 1);
    this.handAirFx.rush.gain.setTargetAtTime(0.012 * a + 0.05 * a * a, t, 0.12);
    this.handAirFx.rush.f.frequency.setTargetAtTime(480 + 1100 * a, t, 0.2);
    this.handAirFx.thump.gain.setTargetAtTime(0.08 * b, t, 0.04);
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

  /**
   * Who is on screen (the app sends this about once a second, at most ~8): each character's motif is
   * made from its seed and trait. The music picks one or two per phrase, weighted by `near`.
   */
  setCast(cast: CastMember[]): void {
    this.cast = cast.map((c) => ({ ...c, pan: clamp(c.pan, -1, 1), near: clamp(c.near, 0, 1) }));
    this.composer?.setCast(this.cast);
  }

  /** 0 (far) .. 1 (close): closer views bring the nearest characters' motifs forward. */
  setZoom(z: number): void {
    this.live.zoom = clamp(z, 0, 1);
  }

  /** Weather mood, 0..1 each: storm leans dark and sparse, sparkle leans lydian with high bells. Eased over phrases. */
  setWeather(storm: number, sparkle: number): void {
    // Activity rhythm rides along (scenes set shared.lilt / shared.glide; the bus is in world.ts).
    this.live.lilt = rhythmBus.lilt;
    this.live.glide = rhythmBus.glide;
    this.live.storm = clamp(storm, 0, 1);
    this.live.sparkle = clamp(sparkle, 0, 1);
  }

  /** A character was clicked: its motif plays once, softly, in key, on the next 8th note. */
  motif(seed: number, trait: string, kind: string, pan: number): void {
    const ctx = this.ctx;
    if (!this.started || !ctx || !this.composer) return;
    if (ctx.currentTime - this.lastMotifClick < 1.2) return;
    this.lastMotifClick = ctx.currentTime;
    this.composer.motifOnce({ seed, trait, kind, pan: clamp(pan, -1, 1) }, this.nextOnGrid(this.stepLen));
  }

  /** Dev: what the cast has made the music do (also works to inspect from the console). */
  motifStats() {
    return this.composer?.stats ?? null;
  }

  setNight(n: number): void {
    this.night = clamp(n, 0, 1);
  }

  // ---- hooks for a scene that makes its own layers (Road Trip's soundscape)

  private scapeBus: GainNode | null = null;
  private bedFx: { lp: BiquadFilterNode; g: GainNode; send: GainNode } | null = null;

  /**
   * A bus under the ambience fader, the audio context and the shared noise buffer, for a scene's own
   * layers. Null before start() (and with ?silent). Created on first use; other scenes never call it.
   */
  scapeRig(): { ctx: AudioContext; out: GainNode; noise: AudioBuffer } | null {
    const ctx = this.ctx;
    if (!this.started || !ctx || !this.noise) return null;
    if (!this.scapeBus) {
      this.scapeBus = gain(ctx, 1);
      this.scapeBus.connect(this.ambienceGain);
    }
    return { ctx, out: this.scapeBus, noise: this.noise };
  }

  /**
   * Muffle the bed (the road's tyres and rushing air) like a closed window: `closed` 0..1 darkens and
   * quiets it, `hush` 0..1 thins it further (snow). The filter is wedged in front of the ambience fader
   * the first time this is called; scenes that never call it are untouched. `echo` 0..1 (a tunnel)
   * darkens it further and sends it round a short feedback delay, so it rings off close walls.
   */
  setBedMuffle(closed: number, hush = 0, echo = 0): void {
    const ctx = this.ctx;
    if (!this.started || !ctx) return;
    if (!this.bedFx) {
      const lp = filter(ctx, 'lowpass', 20000, 0.5);
      const g = gain(ctx, 1);
      this.bedBus.disconnect(this.ambienceGain);
      this.bedBus.connect(lp).connect(g).connect(this.ambienceGain);
      // The echo: a send off the muffled bed into a short delay feeding back on itself.
      const send = gain(ctx, 0);
      const delay = ctx.createDelay(0.5);
      delay.delayTime.value = 0.085;
      const fb = gain(ctx, 0.42);
      const wet = filter(ctx, 'lowpass', 1800, 0.6);
      g.connect(send).connect(delay).connect(fb).connect(delay);
      delay.connect(wet).connect(this.ambienceGain);
      this.bedFx = { lp, g, send };
    }
    const c = clamp(closed, 0, 1);
    const h = clamp(hush, 0, 1);
    const e = clamp(echo, 0, 1);
    const t = ctx.currentTime;
    this.bedFx.lp.frequency.setTargetAtTime(12000 * Math.pow(0.07, c) * (1 - 0.82 * e), t, 0.25);
    this.bedFx.g.gain.setTargetAtTime((1 - 0.5 * c) * (1 - 0.45 * h) * (1 - 0.2 * e), t, 0.4);
    this.bedFx.send.gain.setTargetAtTime(0.55 * e, t, 0.3);
  }

  // ---- sound effects

  sfx(kind: Sfx, pan: number): void {
    const ctx = this.ctx;
    if (!this.started || !ctx) return;
    const now = ctx.currentTime;
    if (now - (this.lastSfx.get(kind) ?? -1) < 0.06) return; // rate limit per kind
    this.lastSfx.set(kind, now);
    if (this.activeStyle === 'groove' && this.workSfx(kind, pan)) return;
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

  /** The next point on a grid of `cell`-second cells anchored at the last scheduled step (never in the past). */
  private nextOnGrid(cell: number): number {
    const t0 = this.ctx!.currentTime + 0.01;
    return this.stepTime + Math.ceil((t0 - this.stepTime) / cell - 1e-6) * cell;
  }

  /**
   * Workshop groove: the elves' work becomes the rhythm. Hammering and knocking wait for the next 16th note
   * and sound as tuned wood percussion on a chord tone; a swish becomes a soft brush on the next 8th.
   * Returns false when the sound is not one of these (it then plays as normal).
   */
  private workSfx(kind: Sfx, pan: number): boolean {
    const rig = this.rig;
    const comp = this.composer;
    if (!rig || !comp) return false;
    if (kind === 'swish') {
      rig.perc?.hit('brush', this.nextOnGrid(this.stepLen), 0.8, pan);
      return true;
    }
    if (kind !== 'tap' && kind !== 'wood') return false;
    const cell = this.stepLen / 2; // a 16th note
    const t = this.nextOnGrid(cell);
    if (t - this.lastWorkHit < cell * 0.5) return true; // at most one tuned hit per 16th
    this.lastWorkHit = t;
    // A knock is lower and rounder than a tap; both sit on tones of the chord that is playing.
    rig.work?.noteOn(comp.chordTone(kind === 'wood' ? 0 : 1), t, 0.3, kind === 'wood' ? 0.6 : 0.4, clamp(pan, -1, 1));
    return true;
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
      // A new style comes in on the next beat (well under a second), crossfading in.
      if (this.pendingStyle && this.stepIdx % 2 === 0) this.swapStyle(this.nextTime);
      this.stepTime = this.nextTime;
      this.stepLen = comp.beat / 2;
      comp.scheduleStep(this.stepIdx, this.nextTime, this.night);
      this.stepIdx++;
      this.nextTime += comp.beat / 2;
    }
  }
}
