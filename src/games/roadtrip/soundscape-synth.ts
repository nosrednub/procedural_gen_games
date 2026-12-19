// Small Web Audio helpers for the soundscape: looping noise layers and one-shot puffs and tones that
// tidy themselves up when they end. Everything is counted in `stats`, so a test can see nothing leaks.

export interface Rig {
  ctx: AudioContext;
  out: AudioNode;
  noise: AudioBuffer;
}

export interface Puff {
  type: BiquadFilterType;
  freq: number;
  freqTo?: number;
  q?: number;
  dur: number;
  attack?: number;
  peak: number;
  pan?: number;
  /** Seconds from now. */
  delay?: number;
  to: AudioNode;
}

export interface Tone {
  wave?: OscillatorType;
  freq: number;
  freqTo?: number;
  dur: number;
  attack?: number;
  peak: number;
  pan?: number;
  delay?: number;
  to: AudioNode;
}

export interface Loop {
  src: AudioBufferSourceNode;
  f: BiquadFilterNode;
  g: GainNode;
}

export const stats = { made: 0, ended: 0, loops: 0 };

export class Synth {
  constructor(readonly rig: Rig) {}

  get now(): number {
    return this.rig.ctx.currentTime;
  }

  gain(v: number): GainNode {
    const g = this.rig.ctx.createGain();
    g.gain.value = v;
    return g;
  }

  filter(type: BiquadFilterType, freq: number, q = 1): BiquadFilterNode {
    const f = this.rig.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  /** A looping noise layer: noise -> filter -> gain(0) -> [pan] -> to. Lives for the whole session. */
  loop(type: BiquadFilterType, freq: number, q: number, to: AudioNode, offset = 0, pan = 0): Loop {
    const { ctx, noise } = this.rig;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const f = this.filter(type, freq, q);
    const g = this.gain(0);
    src.connect(f).connect(g);
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p).connect(to);
    } else g.connect(to);
    src.start(0, offset % noise.duration);
    stats.loops++;
    return { src, f, g };
  }

  private env(when: number, attack: number, peak: number, end: number): GainNode {
    const e = this.gain(0);
    e.gain.setValueAtTime(0, when);
    e.gain.linearRampToValueAtTime(peak, when + attack);
    e.gain.exponentialRampToValueAtTime(0.0001, end);
    return e;
  }

  private finish(src: AudioScheduledSourceNode, nodes: AudioNode[], to: AudioNode, pan: number): void {
    const ctx = this.rig.ctx;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    nodes.push(p);
    nodes.reduce<AudioNode>((a, b) => a.connect(b), src).connect(to);
    stats.made++;
    src.onended = () => {
      stats.ended++;
      src.disconnect();
      nodes.forEach((n) => n.disconnect());
    };
  }

  /** A short filtered-noise sound, optionally sweeping its filter. */
  puff(o: Puff): void {
    const { ctx, noise } = this.rig;
    const when = ctx.currentTime + (o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true; // (rumbles run longer than the buffer)
    const f = this.filter(o.type, o.freq, o.q ?? 1);
    if (o.freqTo) {
      f.frequency.setValueAtTime(o.freq, when);
      f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqTo), when + o.dur);
    }
    const e = this.env(when, o.attack ?? 0.005, o.peak, when + o.dur);
    this.finish(src, [f, e], o.to, o.pan ?? 0);
    src.start(when, Math.random() * noise.duration, o.dur + 0.02);
  }

  /** A short oscillator sound with an optional pitch glide. */
  tone(o: Tone): void {
    const { ctx } = this.rig;
    const when = ctx.currentTime + (o.delay ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.wave ?? 'sine';
    osc.frequency.setValueAtTime(o.freq, when);
    if (o.freqTo) osc.frequency.linearRampToValueAtTime(o.freqTo, when + o.dur);
    const e = this.env(when, o.attack ?? 0.01, o.peak, when + o.dur);
    this.finish(osc, [e], o.to, o.pan ?? 0);
    osc.start(when);
    osc.stop(when + o.dur + 0.03);
  }

  /**
   * A train of short pulses on one oscillator (a cricket's chirp, a frog's ribbit): `n` pulses `gap`
   * apart, each `len` long, at `freq` (optionally gliding by `glide` per pulse).
   */
  train(o: { wave?: OscillatorType; freq: number; glide?: number; n: number; gap: number; len: number; peak: number; pan: number; delay?: number; lp?: number; to: AudioNode }): void {
    const { ctx } = this.rig;
    const when = ctx.currentTime + (o.delay ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.wave ?? 'sine';
    const e = this.gain(0);
    osc.frequency.setValueAtTime(o.freq, when);
    for (let i = 0; i < o.n; i++) {
      const t = when + i * o.gap;
      if (o.glide) osc.frequency.linearRampToValueAtTime(o.freq + o.glide * (i + 1), t + o.len);
      e.gain.setValueAtTime(0, t);
      e.gain.linearRampToValueAtTime(o.peak, t + o.len * 0.35);
      e.gain.linearRampToValueAtTime(0, t + o.len);
    }
    const nodes: AudioNode[] = o.lp ? [this.filter('lowpass', o.lp, 0.7), e] : [e];
    this.finish(osc, nodes, o.to, o.pan);
    osc.start(when);
    osc.stop(when + (o.n - 1) * o.gap + o.len + 0.05);
  }
}
