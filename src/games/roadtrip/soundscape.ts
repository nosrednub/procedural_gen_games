// The soundscape: the sounds of the world going by, the weather and the car, all soft and synthesized
// (no samples), laid under the music through the ambience bus (so the volume sliders rule it).
//
// Nothing starts before the user's click (audio.scapeRig() is null until audio.start()), and `?silent`
// never starts audio, so there this module does nothing. Every event is paced by the audio clock, so
// stepping the simulation fast (tests) can't bunch sounds up.
//
// Two buses: `inside` (the car: rain on the roof, window motor, indicator, deck rumble) and `outside`
// (the world through the window: birds, insects, surf, river, wind, thunder, passing cars, gravel),
// which a lowpass darkens and quiets as `env.window` rises. The road bed the engine already plays is
// muffled the same way through audio.setBedMuffle (and thinned a little by snow).
//
// How each thing is driven:
//   window motor ........ the rate of change of env.window
//   rain, roof + glass .. env.rain, louder with the window up; heavy rain adds a hiss (rain^2)
//   thunder ............. rising edge of env.lightning; arrives 1.5-7 s later (distance), softer when far
//   snow hush ........... env.snow thins the bed and the outside bus
//   wind ................ env.wind, gusts re-rolled every few seconds; mountain passes whistle
//   wet road ............ env.wet x speed, a hiss, with the odd splash in rain
//   birds ............... biome habitat x season x daylight (dawn chorus), less in rain, wind, speed
//   crickets / cicadas .. dusk and night / warm days of summer, in grassy and warm biomes
//   frogs ............... wetland, paddy and lake at dusk and night, spring to autumn
//   surf, river ......... coast biome amount; distance to the nearest crossing
//   bridge deck ......... position on a crossing x speed: a low hollow rumble
//   oncoming whoosh ..... an oncoming vehicle passing the car (from the traffic module's list)
//   indicator tick ...... approaching or waiting at a junction where the route turns
//   gravel .............. the car crawling (slowing down, pulling by the verge)
//   tunnel .............. tunnelLight.k: the world outside muffled, the road's roar echoing off the walls
//   train ............... trainSound: the wheels' clickety-clack and rumble, the horn, a crossing's bell
import type { DecorCtx, Decor } from './decor';
import type { Biome } from './route';
import { env } from './env';
import { lane } from './lane';
import { Synth, stats, type Rig } from './soundscape-synth';
import { tunnelLight } from './tunnel-light';
import { trainSound } from './train';

type Table = Partial<Record<Biome, number>>;
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

const BIRDS: Table = { forest: 1, birch: 1, meadow: 0.9, farm: 0.8, pasture: 0.7, pine: 0.5, wetland: 0.8, bamboo: 0.6, lake: 0.5, vineyard: 0.6, prairie: 0.5, paddy: 0.5, coast: 0.25, desert: 0.12, canyon: 0.2, mountain: 0.2 };
const CRICKETS: Table = { farm: 1, pasture: 1, meadow: 1, prairie: 1, vineyard: 0.9, forest: 0.6, birch: 0.7, pine: 0.3, wetland: 0.5, desert: 0.5, canyon: 0.3, paddy: 0.4, bamboo: 0.3, lake: 0.4, coast: 0.2, mountain: 0.1 };
const CICADAS: Table = { farm: 0.7, pasture: 0.6, meadow: 0.8, prairie: 0.8, vineyard: 1, forest: 1, birch: 0.5, desert: 0.5, bamboo: 0.8, paddy: 0.5, canyon: 0.3 };
const FROGS: Table = { wetland: 1, paddy: 0.9, lake: 0.45, bamboo: 0.2, meadow: 0.1 };
const SURF: Table = { coast: 1, lake: 0.12 };
const GUSTY: Table = { mountain: 1, canyon: 0.5, desert: 0.35, prairie: 0.3, coast: 0.3 };

/** 0..1: how much `season` is the named one (0 spring, 1 summer, 2 autumn, 3 winter), blending between. */
function seasonal(c: number): number {
  const s = ((env.season % 4) + 4) % 4;
  const d = Math.abs(s - c);
  return Math.max(0, 1 - Math.min(d, 4 - d));
}

interface Veh {
  role: string;
  kind: string;
  s: number;
  d: number;
  v: number;
}

export default function soundscape(c: DecorCtx): Decor {
  const route = c.route;
  let syn: Synth | null = null;
  let inside!: GainNode;
  let outside!: GainNode;
  let outLp!: BiquadFilterNode;
  let outGain!: GainNode;
  const levels: Record<string, number> = {};
  const params: Record<string, AudioParam> = {};
  const events: Record<string, number> = {};
  const next: Record<string, number> = {};
  let prevWin = env.window;
  let winMoving = 0;
  let motor!: { osc: OscillatorNode; g: GainNode; hz: AudioParam };
  let cicada!: { lfo: OscillatorNode };
  let surfLfo!: OscillatorNode;
  let whistleF!: BiquadFilterNode;
  let gust = 1;
  let gustAt = 0;
  let prevFlash = 0;
  let lastThunder = -99;
  let lastWhoosh = -99;
  let tickParity = 0;
  let lastTick = -9;
  let mixAt = 0;
  const seen = new WeakMap<object, number>();
  let lastS = 0;
  let lastHorn = trainSound.horn;

  // ---- the layers (built once, on the first frame after the user's click)

  function build(rig: Rig): void {
    const S = new Synth(rig);
    syn = S;
    inside = S.gain(1);
    inside.connect(rig.out);
    outside = S.gain(1);
    outLp = S.filter('lowpass', 12000, 0.5);
    outGain = S.gain(1);
    outside.connect(outLp).connect(outGain).connect(rig.out);

    const layer = (name: string, type: BiquadFilterType, f: number, q: number, to: AudioNode, off: number, pan = 0) => {
      const l = S.loop(type, f, q, to, off, pan);
      params[name] = l.g.gain;
      levels[name] = 0;
      return l;
    };
    layer('rain', 'bandpass', 3200, 0.5, inside, 0.4);
    layer('roof', 'lowpass', 850, 0.7, inside, 1.3);
    layer('downpour', 'highpass', 5200, 0.7, inside, 2.2);
    layer('wetRoad', 'bandpass', 2300, 0.6, outside, 3.1);
    layer('wind', 'bandpass', 340, 0.5, outside, 0.9);
    whistleF = layer('whistle', 'bandpass', 1050, 7, outside, 1.9).f;
    // Surf: the two surf layers pass through one gain that a slow wave (period ~9 s) swells.
    const swell = S.gain(0.6);
    surfLfo = rig.ctx.createOscillator();
    surfLfo.frequency.value = 0.11;
    const swellDepth = S.gain(0.4);
    surfLfo.connect(swellDepth).connect(swell.gain);
    surfLfo.start();
    swell.connect(outside);
    layer('surfLow', 'lowpass', 650, 0.6, swell, 2.7);
    layer('surfHiss', 'highpass', 1900, 0.7, swell, 0.2);
    layer('riverL', 'bandpass', 1100, 0.5, outside, 1.1, -0.45);
    layer('riverR', 'bandpass', 1250, 0.5, outside, 2.5, 0.45);
    layer('riverHiss', 'highpass', 3200, 0.7, outside, 3.3);
    layer('rumble', 'lowpass', 130, 0.8, inside, 0.6);
    // A tunnel: the roar goes round the walls (a short echo feeding back on itself).
    const echoIn = S.gain(1);
    const delay = rig.ctx.createDelay(0.5);
    delay.delayTime.value = 0.11;
    const fb = S.gain(0.45);
    const echoOut = S.gain(0.7);
    echoIn.connect(delay).connect(fb).connect(delay);
    delay.connect(echoOut).connect(inside);
    layer('tunnelRoar', 'lowpass', 210, 0.7, echoIn, 2.9);
    layer('tunnelHiss', 'bandpass', 760, 0.6, echoIn, 1.7);
    // A train going by: its low rumble (the clicks are one-shots).
    layer('trainRumble', 'lowpass', 150, 0.9, outside, 0.3, 0.6);
    layer('hollow', 'bandpass', 240, 3, inside, 1.4);
    // Cicadas: a ~52 Hz buzz amplitude-modulates a narrow noise band.
    const buzz = S.gain(0.5);
    cicada = { lfo: rig.ctx.createOscillator() };
    cicada.lfo.frequency.value = 52;
    const buzzDepth = S.gain(0.5);
    cicada.lfo.connect(buzzDepth).connect(buzz.gain);
    cicada.lfo.start();
    buzz.connect(outside);
    layer('cicada', 'bandpass', 5600, 5, buzz, 2.1);

    // Window motor: a soft sawtooth whir through a lowpass, silent until the glass moves.
    const osc = rig.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 140;
    const mf = S.filter('lowpass', 520, 0.7);
    const mg = S.gain(0);
    osc.connect(mf).connect(mg).connect(inside);
    osc.start();
    motor = { osc, g: mg, hz: osc.frequency };
    params.motor = mg.gain;
    levels.motor = 0;
  }

  const set = (name: string, v: number) => {
    levels[name] = v;
    params[name]?.setTargetAtTime(v, syn!.now, 0.5);
  };

  /** Once every ~1/rate seconds of audio time (randomised); false when the rate is ~0. */
  const due = (name: string, rate: number): boolean => {
    const now = syn!.now;
    if (now < (next[name] ?? 0)) return false;
    if (rate < 0.004) {
      next[name] = now + 0.6;
      return false;
    }
    next[name] = now + rand(0.5, 1.5) / rate;
    events[name] = (events[name] ?? 0) + 1;
    return true;
  };

  const habitat = (s: number, t: Table): number => {
    const { a, b, w } = route.biomeAt(s);
    return (t[a] ?? 0) * (1 - w) + (t[b] ?? 0) * w;
  };

  // ---- one-shot sounds

  const birdsong = (level: number): void => {
    const S = syn!;
    const pan = rand(-0.85, 0.85);
    const p = rand(0.7, 1) * level;
    const base = rand(2300, 4000);
    const r = Math.random();
    const to = outside;
    if (r < 0.34) {
      // a little whistled phrase: 2-4 notes, each sliding a touch
      const n = 2 + Math.floor(Math.random() * 3);
      let f = base;
      for (let i = 0; i < n; i++) {
        const dur = rand(0.09, 0.17);
        const nf = f * rand(0.82, 1.22);
        S.tone({ freq: f, freqTo: nf, dur, attack: 0.03, peak: 0.014 * p, pan, delay: i * (dur + rand(0.04, 0.09)), to });
        f = nf;
      }
    } else if (r < 0.62) {
      // a trill: a quick run of tiny notes
      S.train({ freq: base, glide: rand(-25, 40), n: 6 + Math.floor(Math.random() * 7), gap: 0.055, len: 0.04, peak: 0.009 * p, pan, to });
    } else if (r < 0.82) {
      // tweet-tweet: two quick falling chirps
      for (let i = 0; i < 2; i++) S.tone({ freq: base * 1.15, freqTo: base * 0.85, dur: 0.1, attack: 0.02, peak: 0.013 * p, pan, delay: i * 0.17, to });
    } else {
      // a dove: soft low coo-COO-coo
      const f = rand(380, 520);
      [0, 0.34, 0.7].forEach((d, i) => S.tone({ freq: f * (i === 1 ? 1.1 : 1), freqTo: f * (i === 1 ? 1.02 : 0.93), dur: i === 1 ? 0.3 : 0.22, attack: 0.07, peak: 0.02 * p, pan, delay: d, to }));
    }
  };

  const cricketVoices = [rand(4300, 4700), rand(4800, 5200), rand(3900, 4300), rand(5100, 5500)].map((f, i) => ({ f, pan: -0.7 + i * 0.45, at: 0 }));
  const crickets = (level: number): void => {
    const S = syn!;
    const now = S.now;
    for (const v of cricketVoices) {
      if (now < v.at) continue;
      v.at = now + rand(0.45, 0.95);
      events.cricket = (events.cricket ?? 0) + 1;
      S.train({ freq: v.f, n: 3, gap: 0.07, len: 0.04, peak: 0.022 * level, pan: v.pan, to: outside });
    }
  };

  const frog = (level: number): void => {
    const S = syn!;
    const pan = rand(-0.8, 0.8);
    if (Math.random() < 0.7) {
      // ribbit: a few low pulses climbing a little
      S.train({ wave: 'triangle', freq: rand(240, 340), glide: 14, n: 3 + Math.floor(Math.random() * 3), gap: 0.075, len: 0.06, peak: 0.016 * level, pan, lp: 900, to: outside });
    } else {
      // a spring peeper: one high clear note
      S.tone({ freq: rand(2700, 3100), freqTo: rand(3000, 3400), dur: 0.14, attack: 0.04, peak: 0.007 * level, pan, to: outside });
    }
  };

  const thunder = (mag: number, delay: number, far: number): void => {
    const S = syn!;
    const n = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      S.puff({ type: 'lowpass', freq: rand(220, 320) * (1 - 0.4 * far), freqTo: 55, q: 1.2, dur: rand(3.5, 6), attack: rand(0.7, 1.4), peak: 0.28 * mag * rand(0.6, 1), pan: rand(-0.5, 0.5), delay: delay + i * rand(0.6, 1.3), to: outside });
    }
    S.puff({ type: 'bandpass', freq: 160, q: 0.7, dur: 1.2, attack: 0.3, peak: 0.12 * mag, delay, to: outside });
    events.thunder = (events.thunder ?? 0) + 1;
  };

  const whoosh = (k: number, pan: number): void => {
    const S = syn!;
    S.puff({ type: 'bandpass', freq: 900, freqTo: 320, q: 0.6, dur: 1, attack: 0.35, peak: 0.07 * k, pan, to: outside });
    S.puff({ type: 'lowpass', freq: 170, dur: 0.8, attack: 0.3, peak: 0.12 * k, pan, to: outside });
    events.whoosh = (events.whoosh ?? 0) + 1;
  };

  const indicator = (): void => {
    const S = syn!;
    const hi = tickParity++ % 2 === 0;
    S.puff({ type: 'bandpass', freq: hi ? 2300 : 1700, q: 2.5, dur: 0.02, attack: 0.001, peak: hi ? 0.2 : 0.14, pan: -0.15, to: inside });
    S.tone({ freq: hi ? 1900 : 1400, dur: 0.012, attack: 0.001, peak: 0.02, pan: -0.15, to: inside });
    events.tick = (events.tick ?? 0) + 1;
  };

  /** A diesel's horn: a chord of three reedy notes. */
  const horn = (kind: 'wave' | 'crossing'): void => {
    const S = syn!;
    const notes = kind === 'crossing' ? [[0, 1.1], [1.35, 1.1], [2.7, 0.45], [3.35, 1.6]] : [[0, 0.32], [0.45, 0.42]];
    for (const [d, len] of notes)
      for (const f of [311, 370, 466]) {
        S.tone({ wave: 'square', freq: f, dur: len, attack: 0.06, peak: 0.006, pan: 0.6, delay: d, to: outside });
        S.tone({ wave: 'sine', freq: f / 2, dur: len, attack: 0.06, peak: 0.012, pan: 0.6, delay: d, to: outside });
      }
    events.horn = (events.horn ?? 0) + 1;
  };

  const crunch = (): void => {
    const S = syn!;
    S.puff({ type: 'bandpass', freq: rand(2400, 3600), q: 0.8, dur: rand(0.03, 0.06), attack: 0.003, peak: rand(0.09, 0.14), pan: rand(0.3, 0.8), to: outside });
    S.puff({ type: 'bandpass', freq: rand(900, 1500), q: 0.8, dur: 0.05, attack: 0.004, peak: 0.07, pan: rand(0.3, 0.8), delay: rand(0.02, 0.06), to: outside });
    events.gravel = (events.gravel ?? 0) + 1;
  };

  // ---- the frame

  function frame(dt: number, car: { s: number; speed: number; night: number }): void {
    const S = syn!;
    const now = S.now;
    const rt = (window as unknown as { __rt?: { audio?: { setBedMuffle(c: number, h: number, echo?: number): void }; drive?: { why: string; holding: unknown } }; __rtTraffic?: { road?: (Veh & { d: number })[] } }).__rt;
    const closed = env.window;
    const sp = clamp(car.speed / 17, 0, 1.2);
    const night = car.night;

    // The window: motor whir while it moves, then everything outside goes dull as it closes.
    const vel = dt > 0 ? (env.window - prevWin) / dt : 0;
    prevWin = env.window;
    winMoving += (Math.abs(vel) > 0.01 ? 1 - winMoving : -winMoving) * Math.min(1, dt * 12);
    if (now >= mixAt) {
      mixAt = now + 0.1;
      const tun = tunnelLight.k;
      outLp.frequency.setTargetAtTime(12000 * Math.pow(0.07, closed) * (1 - 0.85 * tun), now, 0.2);
      outGain.gain.setTargetAtTime((1 - 0.5 * closed) * (1 - 0.45 * env.snow) * (1 - 0.55 * tun), now, 0.3);
      set('tunnelRoar', 0.09 * tun * (0.3 + 0.7 * sp) * (1 - 0.4 * closed));
      set('tunnelHiss', 0.025 * tun * sp * (1 - 0.5 * closed));
      set('trainRumble', 0.06 * trainSound.clatter);
      // (In a tunnel the road's own roar is muffled too, and rings round the walls.)
      rt?.audio?.setBedMuffle(closed, env.snow * 0.8 * (1 - tunnelLight.roof), tun);
      motor.g.gain.setTargetAtTime(winMoving > 0.5 ? 0.02 : 0, now, 0.06);
      motor.hz.setTargetAtTime(vel > 0 ? 165 : 128, now, 0.1);

      // Rain on the roof and glass: more of it with the window up.
      // (None of it under a tunnel's roof.)
      const fall = env.rain * (1 - tunnelLight.roof);
      const rain = fall * fall * 0.3 + fall * 0.7;
      set('rain', 0.022 * rain * (0.35 + 0.65 * closed));
      set('roof', 0.03 * rain * (0.2 + 0.8 * closed));
      set('downpour', 0.012 * fall * fall * fall * (0.5 + 0.5 * closed));
      // Tyres on wet road.
      set('wetRoad', 0.025 * clamp(env.wet * 1.3 - 0.1) * sp * (1 + 0.4 * env.rain));
      // Wind: the weather's, with gusts; passes and open land whistle.
      if (now > gustAt) {
        gust = rand(0.45, 1.25);
        gustAt = now + rand(2, 5.5);
      }
      const gusty = habitat(car.s, GUSTY);
      const w = env.wind * (0.6 + 0.4 * gusty) * gust;
      whistleF.frequency.setTargetAtTime(850 + 350 * gust, now, 0.8);
      set('wind', 0.012 + 0.05 * Math.pow(clamp(w), 1.5));
      set('whistle', 0.012 * gusty * clamp(w - 0.2));
      // Surf and river.
      const surf = habitat(car.s, SURF);
      set('surfLow', 0.07 * surf);
      set('surfHiss', 0.018 * surf);
      const cr = route.crossingAt(car.s, 130);
      let rv = 0;
      let deck = 0;
      if (cr) {
        const half = (cr.s1 - cr.s0) / 2;
        const off = Math.max(0, Math.abs(car.s - (cr.s0 + cr.s1) / 2) - half);
        rv = clamp(1 - off / 110) * (cr.size === 'creek' ? 0.5 : cr.size === 'river' ? 0.8 : 1);
        deck = clamp(Math.min(car.s - cr.s0, cr.s1 - car.s) / 8) * (cr.size === 'creek' ? 0.35 : 1);
      }
      set('riverL', 0.05 * rv);
      set('riverR', 0.05 * rv);
      set('riverHiss', 0.012 * rv);
      set('rumble', 0.11 * deck * sp);
      set('hollow', 0.05 * deck * sp);

      // Insects: crickets at dusk and night, cicadas on warm days.
      const summer = seasonal(1);
      const mild = summer + 0.5 * seasonal(0) + 0.4 * seasonal(2);
      const calm = (1 - env.rain) * (1 - 0.5 * env.wind) * (1 - 0.4 * sp) * (1 - env.snow);
      const cri = smooth(0.15, 0.7, night) * mild * habitat(car.s, CRICKETS) * calm;
      levels.crickets = cri;
      if (syn && cri > 0.04) crickets(cri);
      const day = 1 - smooth(0.25, 0.7, night);
      const cic = summer * day * habitat(car.s, CICADAS) * (1 - env.rain) * (1 - 0.4 * sp) * (1 - env.cover * 0.4);
      set('cicada', 0.028 * cic);
      cicada.lfo.frequency.setTargetAtTime(48 + 8 * Math.sin(now * 0.3), now, 0.5);

      // Birds by day (a dawn chorus at sunrise), frogs after dark.
      const morning = env.day > 0.85 || env.day < 0.12 ? 1.5 : 1;
      const bseason = seasonal(0) + 0.8 * seasonal(1) + 0.35 * seasonal(2) + 0.08 * seasonal(3);
      const brate = 0.75 * habitat(car.s, BIRDS) * bseason * (1 - night) * (1 - night) * morning * (1 - env.rain) * (1 - 0.6 * env.wind) * (1 - 0.5 * sp) * (1 - env.snow) * (1 - 0.5 * env.fog);
      levels.birdRate = brate;
      if (due('bird', brate)) birdsong(0.6 + 0.4 * (1 - env.wind));
      const fr = habitat(car.s, FROGS) * smooth(0.2, 0.6, night) * (seasonal(0) + seasonal(1) + 0.5 * seasonal(2)) * (1 - env.rain * 0.6) * (1 - 0.5 * sp) * (1 - env.snow);
      levels.frogRate = fr;
      if (due('frog', fr * 0.9)) frog(clamp(0.6 + fr * 0.5));

      // Splashes in the rain, drops on the glass.
      if (due('splash', env.wet > 0.5 && sp > 0.4 ? env.rain * 0.9 + 0.1 : 0)) S.puff({ type: 'lowpass', freq: 900, q: 0.7, dur: 0.22, attack: 0.04, peak: 0.07 * sp, pan: rand(0.4, 0.9), to: outside });
      if (due('drop', Math.min(8, env.rain * (1 - tunnelLight.roof) * 9) * (0.4 + 0.6 * closed))) S.puff({ type: 'bandpass', freq: rand(2200, 5000), q: 2, dur: rand(0.015, 0.03), attack: 0.002, peak: rand(0.04, 0.08), pan: rand(0.5, 0.9), to: inside });
    }

    // A train's wheels: clickety-clack over the rail joints, a pair of clicks for each bogie.
    if (trainSound.clatter > 0.03 && now >= (next.clack ?? 0)) {
      next.clack = now + 1 / Math.max(0.5, trainSound.rate);
      events.clack = (events.clack ?? 0) + 1;
      const k = trainSound.clatter * (1 - 0.6 * closed);
      for (const d of [0, 0.09]) S.puff({ type: 'bandpass', freq: rand(1500, 2300), q: 1.4, dur: 0.05, attack: 0.002, peak: 0.07 * k, pan: trainSound.pan, delay: d, to: outside });
      S.puff({ type: 'lowpass', freq: 260, dur: 0.14, attack: 0.004, peak: 0.08 * k, pan: trainSound.pan, to: outside });
    }
    // The horn: for a crossing (long, long, short, long), or two toots back to a wave.
    if (trainSound.horn !== lastHorn) {
      lastHorn = trainSound.horn;
      horn(trainSound.hornKind);
    }
    // A crossing's bell.
    if (trainSound.bell > 0.02 && now >= (next.bell ?? 0)) {
      next.bell = now + 0.52;
      events.bell = (events.bell ?? 0) + 1;
      S.tone({ freq: 1480, dur: 0.45, attack: 0.002, peak: 0.02 * trainSound.bell, pan: 0.3, to: outside });
      S.tone({ freq: 2960, freqTo: 2950, dur: 0.25, attack: 0.002, peak: 0.008 * trainSound.bell, pan: 0.3, to: outside });
    }

    // Thunder: a few seconds after each fresh flash, by distance; soft and far.
    if (env.lightning > 0.25 && prevFlash <= 0.25 && now - lastThunder > 4) {
      lastThunder = now;
      const dist = rand(0.15, 1);
      thunder(0.25 + 0.5 * (1 - dist) * env.lightning, 1.5 + dist * 5.5, dist);
    }
    prevFlash = env.lightning;

    // Oncoming vehicles passing the car.
    const road = (window as unknown as { __rtTraffic?: { road?: Veh[] } }).__rtTraffic?.road;
    if (road && Math.abs(car.s - lastS) < 30) {
      for (const v of road) {
        if (v.role !== 'oncoming') continue;
        const rel = v.s - car.s;
        const was = seen.get(v);
        seen.set(v, rel);
        if (was !== undefined && was > 0 && rel <= 0 && was < 40 && now - lastWhoosh > 1.2) {
          lastWhoosh = now;
          const big = v.kind === 'truck' || v.kind === 'semi' ? 1.5 : v.kind === 'van' || v.kind === 'pickup' ? 1.1 : 0.8;
          whoosh(big * clamp((Math.abs(v.v) + car.speed) / 30, 0.3, 1.2), clamp((v.d - lane.d) / 9, -1, 1));
        }
      }
    }
    lastS = car.s;

    // Indicator: ticks while approaching and waiting at a junction where the route turns.
    const j = route.junctionAfter(car.s - 16);
    if (j && j.turn !== 0 && j.s - car.s < 55 && now - lastTick > 0.62) {
      lastTick = now;
      indicator();
    }

    // Gravel: crawling slowly along the edge.
    const crawl = car.speed > 0.4 && car.speed < 5.5;
    if (due('gravel', crawl ? car.speed * 1.4 * (1 - env.wet * 0.6) : 0)) crunch();
  }

  const w = window as unknown as Record<string, unknown>;
  // (A testing aid: the levels, the live parameters, event counts and node counts; `fire` plays one event.)
  w.__rtScape = { levels, params, events, stats, get built() { return !!syn; }, fire: { horn: () => horn('crossing'), toot: () => horn('wave'), thunder: () => thunder(0.6, 0.2, 0.5), whoosh: () => whoosh(1, -0.4), tick: () => indicator(), crunch: () => crunch(), bird: () => birdsong(1), frog: () => frog(1) } };

  return {
    update(dt, _t, car) {
      if (!syn) {
        const rig = (window as unknown as { __rt?: { audio?: { scapeRig(): Rig | null } } }).__rt?.audio?.scapeRig();
        if (!rig) return;
        build(rig);
      }
      frame(Math.min(dt, 0.25), car);
    },
  };
}
