// What the thing in the child's hand sounds like (held.ts): soft, and few. One layer of noise that beats as fast as the
// thing does (the pinwheel's vanes going by, the ribbon's ripple), and short sounds as things happen to it. On the
// child's own side of the car, through the soundscape's bus, so the volume sliders rule it.
import { Synth, type Loop, type Rig } from './soundscape-synth';

/** The noise a thing makes now: how loud (0..1), about what pitch (Hz), and how many times a second it beats. */
export interface Hum {
  level: number;
  pitch: number;
  beat: number;
}
export type Snap = 'tick' | 'snap' | 'pop' | 'dip' | 'rustle';

const PAN = 0.55;

export class HeldSound {
  private syn: Synth | null = null;
  private lay!: Loop;
  private depth!: GainNode;
  private lfo!: OscillatorNode;
  private at = 0;
  private next = 0;
  /** Testing: how many of each there have been, and the layer's loudness last asked for. */
  readonly heard: Record<string, number> = {};
  level = 0;

  constructor(private rig: () => Rig | null) {}

  update(hum: Hum | null, open: number): void {
    this.level = hum ? hum.level * open : 0;
    if (!this.syn) {
      if (!hum) return;
      const rig = this.rig();
      if (!rig) return;
      this.syn = new Synth(rig);
      this.lay = this.syn.loop('bandpass', 700, 0.7, rig.out, 0.31, PAN);
      this.lfo = rig.ctx.createOscillator();
      this.lfo.frequency.value = 6;
      this.depth = this.syn.gain(0);
      this.lfo.connect(this.depth).connect(this.lay.g.gain);
      this.lfo.start();
    }
    const now = this.syn.now;
    if (now < this.at) return;
    this.at = now + 0.06;
    this.lay.g.gain.setTargetAtTime(this.level * 0.05, now, 0.05);
    this.depth.gain.setTargetAtTime(this.level * 0.045, now, 0.05);
    if (!hum) return;
    this.lay.f.frequency.setTargetAtTime(hum.pitch, now, 0.06);
    this.lfo.frequency.setTargetAtTime(Math.min(60, hum.beat), now, 0.06);
  }

  /** Something happened to it; `k` how much (0..1). */
  snap(what: Snap, k = 1): void {
    this.heard[what] = (this.heard[what] ?? 0) + 1;
    const S = this.syn;
    if (!S || S.now < this.next) return;
    this.next = S.now + 0.045;
    const to = S.rig.out;
    const r = 0.9 + 0.2 * Math.random();
    if (what === 'tick') S.puff({ type: 'bandpass', freq: 2300 * r, q: 2.5, dur: 0.045, attack: 0.001, peak: 0.07 * k, pan: PAN, to });
    else if (what === 'snap') S.puff({ type: 'bandpass', freq: 1500 * r, freqTo: 600, q: 0.9, dur: 0.09, attack: 0.002, peak: 0.06 * k, pan: PAN, to });
    else if (what === 'rustle') S.puff({ type: 'bandpass', freq: 3000 * r, freqTo: 1700, q: 0.7, dur: 0.2, attack: 0.04, peak: 0.035 * k, pan: PAN, to });
    else if (what === 'pop') {
      S.tone({ freq: 760 * r, freqTo: 1500 * r, dur: 0.05, attack: 0.002, peak: 0.022 * k, pan: PAN, to });
      S.puff({ type: 'highpass', freq: 3500, dur: 0.02, attack: 0.001, peak: 0.02 * k, pan: PAN, to });
    } else for (let i = 0; i < 2; i++) S.tone({ freq: (330 + 140 * i) * r, freqTo: (520 + 160 * i) * r, dur: 0.08, attack: 0.01, peak: 0.02 * k, pan: 0.3, delay: i * 0.11, to });
  }
}
