// The glass: what the weather leaves on the windows, for compose.ts's one finishing pass to
// lay over the world.
//
// - The side window (and the quarter light behind it): a few hundred raindrops and snowflakes,
//   simulated here on the CPU in the picture's reference coordinates (1344 x 756, y down). Rain
//   beads up, the beads merge, and once a drop is heavy enough for the wind and its weight it
//   runs back and down in jerks, leaving a trail of tiny beads. Snowflakes (dendrites, plates,
//   clumps, grains) land, sit, and melt into beads. All of them are drawn in one draw call of
//   point sprites into `drops` (rg: the water's surface slope, premultiplied; b: snow; a: cover),
//   which the finishing pass uses to refract the world behind each drop.
// - Condensation: the side glass fogs from the frame inward in cold or wet weather, and clears
//   again when the parents turn the demister on. `mask` remembers where it has been wiped clear
//   (r: by a finger drawing on it, or a drop running through it) and where water has run (g);
//   it fogs back over slowly.
// - The windscreen (a sliver beyond the front seat): drops and flakes gather between the wiper's
//   passes and are worked out in the finishing pass itself from when the blade last went by.
//
// Drawing on the window: with the glass up, Z in Play points one finger at the glass and it draws
// a clear line through the fog; riding along, the child does a little drawing now and then.
import * as THREE from 'three';
import { RNG, clamp, smoothstep } from '../../engine/rng';
import { env } from './env';
import { clock, winterness } from './weather';
import { LAYOUT } from './interior';
import { WS, pr } from './cabin-geom';
import { tunnelLight } from './tunnel-light';
import type { HandIntent } from './hand-intent';
import { REACH_SHUT, inShutReach } from './hand3d';
import { side } from './side';

/** The box round the arm's reach on the glass with the window up (reference px): where drawings are tried. */
const SHUT_X0 = Math.min(...REACH_SHUT.map((p) => p[0]));
const SHUT_X1 = Math.max(...REACH_SHUT.map((p) => p[0]));
const SHUT_Y0 = Math.min(...REACH_SHUT.map((p) => p[1]));
const SHUT_Y1 = Math.max(...REACH_SHUT.map((p) => p[1]));

const RW = 1344;
const RH = 756;
/** Most drops and flakes on the glass at once. */
const N = 2400;
/** The neighbour grid (reference px a cell). */
const CELL = 8;
const GW = Math.ceil(RW / CELL);
const GH = Math.ceil(RH / CELL);
/** Most stamps (wipes, trails) drawn into the mask in one frame. */
const STAMPS = 1500;
/** The wiper's angle bins (the finishing pass looks up when the blade last passed). */
export const WIPE_BINS = 16;

type P2 = readonly (readonly number[])[];
function inPoly(poly: P2, x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function polyDist(poly: P2, x: number, y: number): number {
  let d = 1e9;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j];
    const [bx, by] = poly[i];
    const ex = bx - ax;
    const ey = by - ay;
    const t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1), 0, 1);
    d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t));
  }
  return d;
}

// ---- Drops and flakes as point sprites ----
const DROP_VERT = /* glsl */ `
  attribute vec4 a0; // water radius, flake radius (reference px), melt 0..1, flake kind + seed (fract)
  attribute vec4 a1; // velocity (reference px / s)
  uniform float k;   // render-target pixels per reference pixel
  varying vec4 v0;
  varying vec2 vVel;
  varying float vSize;
  void main() {
    v0 = a0;
    vVel = a1.xy;
    float st = clamp(length(a1.xy) / 40.0, 0.0, 1.0);
    float ext = max(a0.x * (1.0 + 0.9 * st), a0.y) + 1.5;
    gl_PointSize = ceil(ext * 2.0 * k);
    vSize = gl_PointSize / k;
    gl_Position = vec4(position.x / ${RW}.0 * 2.0 - 1.0, 1.0 - position.y / ${RH}.0 * 2.0, 0.0, 1.0);
  }`;
const DROP_FRAG = /* glsl */ `
  uniform float k;
  varying vec4 v0;
  varying vec2 vVel;
  varying float vSize;
  float flake(vec2 q, float f, float kind, float sd) {
    float rr = length(q) / f;
    if (rr > 1.0) return 0.0;
    float px = 0.8 / k;
    float ang = atan(q.y, q.x) + sd * 6.283;
    float sec = 1.0471976;
    float a6 = mod(ang + sec * 0.5, sec) - sec * 0.5;
    vec2 p = vec2(cos(a6), abs(sin(a6))) * rr * f;
    if (kind < 0.5) {
      // A dendrite: six arms, each with two pairs of side branches, round a small plate.
      float w = 0.3 + 0.07 * f;
      float m = smoothstep(w + px, w, p.y) * (1.0 - smoothstep(0.85, 1.0, rr));
      for (int i = 0; i < 2; i++) {
        float t0 = i == 0 ? 0.38 : 0.64;
        vec2 dp = p - vec2(t0 * f, 0.0);
        float al = dot(dp, vec2(0.5, 0.866));
        float di = abs(dot(dp, vec2(-0.866, 0.5)));
        float len = (1.0 - t0) * f * 0.5;
        m = max(m, smoothstep(w + px, w, di) * step(0.0, al) * smoothstep(len, len - px, al));
      }
      return max(m, smoothstep(0.24 * f + px, 0.24 * f, length(q)) * 0.85);
    }
    if (kind < 1.5) {
      // A plate: a hexagon with a lighter rim and ribs to its corners.
      float hd = rr * cos(mod(ang, sec) - sec * 0.5) / 0.866;
      float m = smoothstep(0.86, 0.86 - px / f, hd);
      float rib = smoothstep(0.25 + px, 0.25, p.y);
      return m * (0.62 + 0.25 * rib + 0.2 * smoothstep(0.6, 0.8, hd));
    }
    if (kind < 2.5) {
      // A clump of flakes stuck together: a lumpy, grainy blob.
      float lump = 0.66 + 0.2 * sin(ang * 3.0 + sd * 20.0) + 0.12 * sin(ang * 5.0 + sd * 41.0);
      float m = smoothstep(lump, lump - 0.14, rr);
      return m * (0.7 + 0.3 * fract(sin(dot(floor(q * 1.3 + sd * 9.0), vec2(12.9898, 78.233))) * 43758.55));
    }
    // A grain of graupel: a soft round speck.
    return smoothstep(1.0, 0.45, rr);
  }
  void main() {
    vec2 q = (gl_PointCoord - 0.5) * vSize;
    float r = v0.x;
    float f = v0.y;
    float melt = v0.z;
    vec4 o = vec4(0.0);
    if (r > 0.0) {
      // Water: a round bead, or a running drop drawn out along its way with a tapering tail.
      float spd = length(vVel);
      vec2 ud = spd > 0.5 ? vVel / spd : vec2(0.0, 1.0);
      vec2 vd = vec2(-ud.y, ud.x);
      float st = clamp(spd / 40.0, 0.0, 1.0);
      float a = r * (1.0 + 0.7 * st);
      float b = r * (1.0 - 0.12 * st);
      vec2 l = vec2(dot(q, ud) + r * 0.3 * st, dot(q, vd));
      float bb = l.x < 0.0 ? b * max(0.3, 1.0 + 0.5 * l.x / a) : b;
      vec2 e = vec2(l.x / a, l.y / bb);
      float d2 = dot(e, e);
      if (d2 < 1.0) {
        float cov = clamp((1.0 - sqrt(d2)) * min(a, bb) * k / 0.8, 0.0, 1.0);
        vec2 n = ud * e.x + vd * e.y;
        o = vec4(n * cov, 0.0, cov);
      }
    }
    if (f > 0.0) {
      float kind = floor(v0.w);
      float sd = fract(v0.w);
      float m = flake(q, f * (1.0 - 0.45 * melt), kind, sd) * (1.0 - smoothstep(0.35, 1.0, melt)) * 0.95;
      o = vec4(0.0, 0.0, m, m) + o * (1.0 - m);
    }
    if (o.a < 0.003) discard;
    gl_FragColor = o;
  }`;

// ---- Stamps into the mask: soft discs, kept with max() ----
const STAMP_VERT = /* glsl */ `
  attribute vec4 a0; // radius (reference px), wipe, trail
  uniform float k;
  varying vec4 v0;
  varying float vR;
  void main() {
    v0 = a0;
    gl_PointSize = ceil(a0.x * 2.0 * k + 2.0);
    vR = gl_PointSize / (a0.x * 2.0 * k);
    gl_Position = vec4(position.x / ${RW}.0 * 2.0 - 1.0, 1.0 - position.y / ${RH}.0 * 2.0, 0.0, 1.0);
  }`;
const STAMP_FRAG = /* glsl */ `
  varying vec4 v0;
  varying float vR;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0 * vR;
    float fall = 1.0 - smoothstep(0.55, 1.0, d);
    if (fall <= 0.0) discard;
    gl_FragColor = vec4(v0.y * fall, v0.z * fall, 0.0, 1.0);
  }`;

// ---- Little drawings the child does riding along (unit coordinates, y down; strokes are lifted between) ----
type Stroke = [number, number][];
const circle = (cx: number, cy: number, r: number, a0 = 0, a1 = Math.PI * 2, n = 24): Stroke =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });
const DOODLES: Record<string, () => Stroke[]> = {
  heart: () => [
    Array.from({ length: 33 }, (_, i) => {
      const t = (i / 32) * Math.PI * 2;
      return [(16 * Math.sin(t) ** 3) / 17, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17] as [number, number];
    }),
  ],
  smiley: () => [circle(0, 0, 1), [[-0.36, -0.36], [-0.34, -0.22]], [[0.36, -0.36], [0.34, -0.22]], circle(0, 0.05, 0.55, 0.35, Math.PI - 0.35, 12)],
  star: () => [Array.from({ length: 11 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI * 4) / 5;
    return [Math.cos(a), Math.sin(a)] as [number, number];
  })],
  sun: () => [circle(0, 0, 0.45), ...Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    return [[Math.cos(a) * 0.65, Math.sin(a) * 0.65], [Math.cos(a), Math.sin(a)]] as Stroke;
  })],
  spiral: () => [Array.from({ length: 49 }, (_, i) => {
    const a = (i / 48) * Math.PI * 5;
    const r = 0.08 + (0.92 * i) / 48;
    return [Math.cos(a) * r, Math.sin(a) * r] as [number, number];
  })],
  house: () => [[[-0.8, 1], [-0.8, -0.1], [0, -0.9], [0.8, -0.1], [0.8, 1], [-0.8, 1]], [[-0.2, 1], [-0.2, 0.4], [0.2, 0.4], [0.2, 1]]],
  hi: () => [[[-0.9, -0.8], [-0.9, 0.8]], [[-0.3, -0.8], [-0.3, 0.8]], [[-0.9, 0], [-0.3, 0]], [[0.4, -0.2], [0.4, 0.8]], [[0.4, -0.65], [0.4, -0.55]]],
  waves: () => [0, 0.6].map((y) => Array.from({ length: 25 }, (_, i) => [-1 + i / 12, y - 0.3 + Math.sin(i * 0.8) * 0.22] as [number, number])),
};

export interface PenIn {
  dt: number;
  t: number;
  mode: string;
  /** Riding along, the hand on its own. */
  auto: boolean;
  /** Where the fingertip really is now (arm.tipAt), reference px. */
  tip: readonly number[];
  /** Seen from outside the car (no drawing). */
  outside?: boolean;
  /** A finger is on the picture (touch screens): the fingertip goes on the glass, as Z does in Play. */
  finger?: boolean;
}
export interface PenOut {
  intent: HandIntent;
  /** Where the hand should go (the autopilot drawing), reference px. */
  goto?: [number, number];
  /** Points earned drawing, to show at `at` (reference px). */
  pts?: number;
  at?: [number, number];
}

export class Glass {
  /** The drops and flakes (see the header): reference resolution times `k`. */
  readonly drops: THREE.WebGLRenderTarget;
  /** Wiped clear (r) and wet trails (g), kept between frames: half that resolution. */
  readonly mask: THREE.WebGLRenderTarget;
  /** What the finishing pass reads (merged into compose's uniforms). */
  readonly u = {
    dropT: { value: null as THREE.Texture | null },
    maskT: { value: null as THREE.Texture | null },
    cond: { value: 0 },
    lens: { value: 9 },
    /** The fine mist of tiny beads too small to simulate (0..1). */
    beads: { value: 0 },
    wsP: { value: [0, 1, 2, 3].map(() => new THREE.Vector2()) },
    wsPiv: { value: new THREE.Vector2() },
    wsTip: { value: new THREE.Vector2() },
    wsBlade: { value: 0 },
    wsAng: { value: new THREE.Vector2(0, 1) },
    wsReach: { value: new THREE.Vector2(100, 100) },
    wsSince: { value: new Array<number>(WIPE_BINS).fill(99) },
    wsSeed: { value: new Array<number>(WIPE_BINS).fill(0) },
    wsRain: { value: 0 },
    wsSnow: { value: 0 },
    wsCrust: { value: 0 },
  };

  // The particles (structure of arrays).
  private n = 0;
  private x = new Float32Array(N);
  private y = new Float32Array(N);
  private r = new Float32Array(N);
  private f = new Float32Array(N);
  private melt = new Float32Array(N);
  private meltT = new Float32Array(N);
  private kind = new Float32Array(N);
  private seed = new Float32Array(N);
  private vx = new Float32Array(N);
  private vy = new Float32Array(N);
  private run = new Float32Array(N);
  private dead = new Uint8Array(N);
  private head = new Int32Array(GW * GH);
  private next = new Int32Array(N);
  private rng = new RNG(0x61a55);
  private rainAcc = 0;
  private snowAcc = 0;

  private dropGeo = new THREE.BufferGeometry();
  private dropPos = new Float32Array(N * 3);
  private dropA0 = new Float32Array(N * 4);
  private dropA1 = new Float32Array(N * 4);
  private dropMat: THREE.ShaderMaterial;
  private dropScene = new THREE.Scene();
  private stampGeo = new THREE.BufferGeometry();
  private stampPos = new Float32Array(STAMPS * 3);
  private stampA0 = new Float32Array(STAMPS * 4);
  private stampN = 0;
  private stampMat: THREE.ShaderMaterial;
  private stampScene = new THREE.Scene();
  private decayMat: THREE.ShaderMaterial;
  private decayScene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private kDrops = 1;
  /** Seconds of fogging back over not yet applied to the mask. */
  private decayAcc = 0;

  /** How far the pane has risen (reference px) last time, so drops ride it. */
  private lastTravel = -1;
  private lastT = -1;
  private started = false;
  /** The demister: on for a while once the glass has been fogged a good while. */
  private fogFor = 0;
  private heatFor = 0;
  /** Seconds since the last pass of the wiper, by angle; and how many passes. */
  private since = new Float32Array(WIPE_BINS).fill(99);
  private passes = new Float32Array(WIPE_BINS);
  private wipeWait = 0;
  private wipeT = -1;
  private bladePsi: number | null = null;
  private wiper: { piv: number[]; at: (th: number) => number[]; psi: (th: number) => number; max: number };

  /** The pane's top edge line, and how far it rises when closed. */
  private full: number;
  private slope: number;

  constructor() {
    const rt = (w: number, h: number) => {
      const t = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
      t.texture.generateMipmaps = false;
      t.texture.colorSpace = THREE.NoColorSpace;
      return t;
    };
    this.drops = rt(RW, RH);
    this.mask = rt(RW / 2, RH / 2);
    this.u.dropT.value = this.drops.texture;
    this.u.maskT.value = this.mask.texture;
    const [g0, g1] = LAYOUT.glass;
    this.slope = (g1[1] - g0[1]) / (g1[0] - g0[0]);
    this.full = Math.max(...LAYOUT.rear.map(([x, y]) => this.lineY(x) - y)) + 16;

    // Drops: one draw of point sprites, premultiplied over.
    this.dropGeo.setAttribute('position', new THREE.BufferAttribute(this.dropPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.dropGeo.setAttribute('a0', new THREE.BufferAttribute(this.dropA0, 4).setUsage(THREE.DynamicDrawUsage));
    this.dropGeo.setAttribute('a1', new THREE.BufferAttribute(this.dropA1, 4).setUsage(THREE.DynamicDrawUsage));
    this.dropMat = new THREE.ShaderMaterial({
      uniforms: { k: { value: 1 } },
      vertexShader: DROP_VERT,
      fragmentShader: DROP_FRAG,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const dp = new THREE.Points(this.dropGeo, this.dropMat);
    dp.frustumCulled = false;
    this.dropScene.add(dp);
    // Stamps: soft discs, max() into the mask.
    this.stampGeo.setAttribute('position', new THREE.BufferAttribute(this.stampPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.stampGeo.setAttribute('a0', new THREE.BufferAttribute(this.stampA0, 4).setUsage(THREE.DynamicDrawUsage));
    this.stampMat = new THREE.ShaderMaterial({
      uniforms: { k: { value: 0.5 } },
      vertexShader: STAMP_VERT,
      fragmentShader: STAMP_FRAG,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendEquationAlpha: THREE.MaxEquation,
    });
    const sp = new THREE.Points(this.stampGeo, this.stampMat);
    sp.frustumCulled = false;
    this.stampScene.add(sp);
    // The mask fogging back over: multiply it down a little every frame.
    this.decayMat = new THREE.ShaderMaterial({
      uniforms: { keep: { value: new THREE.Vector2(1, 1) } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform vec2 keep; void main() { gl_FragColor = vec4(keep, 1.0, 1.0); }',
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    const dq = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.decayMat);
    dq.frustumCulled = false;
    this.decayScene.add(dq);

    // The passenger side wiper (the one whose sweep shows past the front seat): its pivot at the
    // foot of the windscreen in the middle of the car, the blade parked across to the right.
    const up = new THREE.Vector2(WS.headX - WS.footX, WS.headY - WS.footY).normalize();
    // (As long a blade as the glass takes: two thirds of its slope, swinging nearly to the pillar.)
    const L = 0.65 * Math.hypot(WS.headX - WS.footX, WS.headY - WS.footY);
    const foot = [WS.footX + 0.03, WS.footY + 0.02];
    const at = (th: number) => pr(foot[0] + up.x * L * Math.sin(th), foot[1] + up.y * L * Math.sin(th), 0.02 + L * Math.cos(th));
    const piv = pr(foot[0], foot[1], 0.02);
    const psi = (th: number) => {
      const p = at(th);
      return Math.atan2(p[1] - piv[1], p[0] - piv[0]);
    };
    this.wiper = { piv, at, psi, max: 1.9 };
    const ws = LAYOUT.windscreen;
    for (let i = 0; i < 4; i++) this.u.wsP.value[i].set(ws[i][0], ws[i][1]);
    this.u.wsPiv.value.set(piv[0], piv[1]);
    this.u.wsAng.value.set(psi(0), psi(this.wiper.max));
    const d = (th: number) => Math.hypot(at(th)[0] - piv[0], at(th)[1] - piv[1]);
    this.u.wsReach.value.set(d(0), d(this.wiper.max));

    // Z: the pointing finger (on the glass when the window is up).
    addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() === 'z') this.zHeld = true;
    });
    addEventListener('keyup', (e) => {
      if (e.key.toLowerCase() === 'z') this.zHeld = false;
    });
    addEventListener('blur', () => (this.zHeld = false));
  }

  /** The picture is shown this many screen pixels per reference pixel: the drops are drawn that fine (up to 2). */
  setScale(screenPerRef: number): void {
    const k = clamp(Math.round(screenPerRef * 4) / 4, 1, 2);
    if (k === this.kDrops) return;
    this.kDrops = k;
    this.drops.setSize(Math.round(RW * k), Math.round(RH * k));
    this.dropMat.uniforms.k.value = k;
  }

  private lineY(x: number): number {
    const [g0] = LAYOUT.glass;
    return g0[1] + (x - g0[0]) * this.slope;
  }
  /** On the side glass as it stands (the pane below its top edge, or the fixed quarter light). */
  private onGlass(x: number, y: number, travel: number): boolean {
    return (inPoly(LAYOUT.rear, x, y) && y > this.lineY(x) - travel) || inPoly(LAYOUT.quarter, x, y);
  }
  /** Distance in from the side window's frame (reference px). */
  private frameDist(x: number, y: number): number {
    return Math.min(polyDist(LAYOUT.rear, x, y), inPoly(LAYOUT.quarter, x, y) ? polyDist(LAYOUT.quarter, x, y) : 1e9);
  }
  /** How fogged the glass is here (0..1), as the finishing pass draws it (without its mottling or the wipes). */
  fogAt(x: number, y: number): number {
    const reach = this.u.cond.value * 380;
    if (reach <= 0) return 0;
    const d = this.frameDist(x, y) * (1 - 0.35 * smoothstep(150, 600, y));
    return clamp((reach - d) / (reach * 0.45 + 20), 0, 1) * 0.85;
  }

  // ---- The simulation ----

  private add(x: number, y: number, r: number, f: number): number {
    if (this.n >= N) return -1;
    const i = this.n++;
    this.x[i] = x;
    this.y[i] = y;
    this.r[i] = r;
    this.f[i] = f;
    this.melt[i] = 0;
    this.meltT[i] = 10;
    this.kind[i] = 0;
    this.seed[i] = this.rng.next();
    this.vx[i] = this.vy[i] = 0;
    this.run[i] = 0;
    this.dead[i] = 0;
    // (Into the neighbour grid at once, so what lands next can meet it.)
    const c = this.cellOf(x, y);
    this.next[i] = this.head[c];
    this.head[c] = i;
    return i;
  }

  private stamp(x: number, y: number, rad: number, wipe: number, trail: number): void {
    if (this.stampN >= STAMPS) return;
    const s = this.stampN++;
    this.stampPos[s * 3] = x;
    this.stampPos[s * 3 + 1] = y;
    this.stampA0[s * 4] = rad;
    this.stampA0[s * 4 + 1] = wipe;
    this.stampA0[s * 4 + 2] = trail;
  }

  private cellOf(x: number, y: number): number {
    return clamp(Math.floor(y / CELL), 0, GH - 1) * GW + clamp(Math.floor(x / CELL), 0, GW - 1);
  }
  private grid(): void {
    this.head.fill(-1);
    for (let i = 0; i < this.n; i++) {
      if (this.dead[i]) continue;
      const c = this.cellOf(this.x[i], this.y[i]);
      this.next[i] = this.head[c];
      this.head[c] = i;
    }
  }

  /** Merge whatever water overlaps drop i into it (a running drop sweeps up the beads in its way). */
  private sweep(i: number): void {
    const cx = Math.floor(this.x[i] / CELL);
    const cy = Math.floor(this.y[i] / CELL);
    for (let gy = cy - 1; gy <= cy + 1; gy++) {
      if (gy < 0 || gy >= GH) continue;
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        if (gx < 0 || gx >= GW) continue;
        for (let j = this.head[gy * GW + gx]; j >= 0; j = this.next[j]) {
          if (j === i || this.dead[j]) continue;
          const dx = this.x[j] - this.x[i];
          const dy = this.y[j] - this.y[i];
          const rj = Math.max(this.r[j], this.f[j] * 0.6);
          const reach = (this.r[i] + rj) * 0.85;
          if (dx * dx + dy * dy > reach * reach) continue;
          const ai = this.r[i] * this.r[i];
          // A flake the water reaches melts into it.
          const aj = this.f[j] > 0 ? Math.max(this.r[j] ** 2, (this.f[j] * 0.4) ** 2) : this.r[j] ** 2;
          const k = aj / (ai + aj);
          this.x[i] += dx * k * 0.5;
          this.y[i] += dy * k * 0.5;
          this.r[i] = Math.sqrt(ai + aj);
          this.dead[j] = 1;
        }
      }
    }
  }

  private step(dt: number, travel: number, up: boolean): void {
    const rng = this.rng;
    const sp = clamp(clock.speed / 17, 0, 1.4);
    // The air streams back along the glass (to the right, the car goes left) as the square of the
    // speed; the weight pulls down.
    const air = 1.7 * sp * sp + env.wind * 0.25;
    const len = Math.hypot(air, 1);
    const dx = air / len;
    const dy = 1 / len;
    const rCrit = 4.3 - 2.1 * Math.min(1, sp);
    this.grid();
    // New drops and flakes (only on the glass when it's up).
    if (up) {
      // (Under a tunnel's roof none arrive.)
      const open = 1 - tunnelLight.roof;
      const rain = env.rain * open;
      this.rainAcc += 240 * rain ** 1.6 * (0.65 + 0.35 * Math.min(1, sp)) * dt;
      this.snowAcc += 110 * (env.snow * open) ** 1.1 * (0.55 + 0.45 * Math.min(1, sp)) * dt;
      const rMax = 1.6 + 2.2 * rain;
      for (let tries = 0; this.rainAcc >= 1 && tries < 400; tries++) {
        const x = 548 + rng.next() * (RW - 548);
        const y = rng.next() * 742;
        if (!this.onGlass(x, y, travel)) continue;
        this.rainAcc -= 1;
        const u = rng.next();
        const r = rain > 0.7 && u < 0.035 ? rng.range(3.2, 4.8) : 0.85 + (rMax - 0.85) * u ** 2.2;
        const i = this.add(x, y, r, 0);
        if (i >= 0) this.sweep(i);
        else {
          // The glass is crowded: it lands on a drop already there, which grows (and in time runs).
          const j = Math.floor(rng.next() * this.n);
          if (this.f[j] <= 0) this.r[j] = Math.hypot(this.r[j], r);
        }
      }
      for (let tries = 0; this.snowAcc >= 1 && tries < 200; tries++) {
        const x = 548 + rng.next() * (RW - 548);
        const y = rng.next() * 742;
        if (!this.onGlass(x, y, travel)) continue;
        this.snowAcc -= 1;
        const u = rng.next();
        const kindU = rng.next();
        const kind = kindU < 0.28 ? 0 : kindU < 0.48 ? 1 : kindU < 0.74 ? 2 : 3;
        const size = (1.8 + 5.2 * u ** 2.2) * (0.8 + 0.3 * env.snow) * (kind === 2 ? 1.25 : kind === 3 ? 0.5 : 1);
        const i = this.add(x, y, 0, size);
        if (i < 0) continue;
        this.kind[i] = kind;
        // In the warm car's glass a flake melts in a few seconds to half a minute; slower in a blizzard.
        this.meltT[i] = (6 + 16 * rng.next()) * (0.55 + size / 5) * (1 + env.snow * 0.3);
      }
    }
    this.rainAcc = Math.min(this.rainAcc, 4);
    this.snowAcc = Math.min(this.snowAcc, 4);
    const falling = env.rain + env.snow > 0.05;
    const evap = (falling ? 0.006 : 0.03) + (up ? 0 : 0.5);
    const t = clock.t;
    for (let i = 0; i < this.n; i++) {
      if (this.dead[i]) continue;
      if (this.f[i] > 0) {
        // A flake: sits, then melts into a bead; at speed the wind nudges it back now and then.
        const m = (this.melt[i] = Math.min(1, this.melt[i] + dt / this.meltT[i]));
        this.r[i] = this.f[i] * 0.42 * smoothstep(0.25, 1, m);
        if (m < 0.5 && sp > 0.6 && rng.next() < dt * 0.25 * sp) this.x[i] += 1 + 2 * rng.next();
        if (m >= 1) (this.f[i] = 0), (this.r[i] = Math.max(0.5, this.r[i]));
        continue;
      }
      const r = this.r[i];
      const rc = rCrit * (0.85 + 0.3 * this.seed[i]);
      if (r > rc) {
        // Running: in jerks (it catches on the glass and lets go), wandering a little across its way.
        const jerk = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * (2.2 + this.seed[i] * 2) + this.seed[i] * 40));
        const v = (10 + 24 * (r - rc)) * jerk;
        const wob = Math.sin(t * 0.9 + this.seed[i] * 17 + this.y[i] * 0.03) * 0.12;
        const tx = (dx - dy * wob) * v;
        const ty = (dy + dx * wob) * v;
        const e = Math.min(1, dt * 8);
        this.vx[i] += (tx - this.vx[i]) * e;
        this.vy[i] += (ty - this.vy[i]) * e;
        const mx = this.vx[i] * dt;
        const my = this.vy[i] * dt;
        this.x[i] += mx;
        this.y[i] += my;
        this.run[i] += Math.hypot(mx, my);
        // It leaves a bead behind every few pixels, and its trail through the fog.
        if (this.run[i] > 5 + 5 * this.seed[i]) {
          this.run[i] = 0;
          const rb = 0.4 + 0.4 * rng.next();
          if (r > 1.2) {
            this.r[i] = Math.sqrt(r * r - rb * rb * 0.8);
            this.add(this.x[i] - this.vx[i] * 0.04 + (rng.next() - 0.5), this.y[i] - this.vy[i] * 0.04 + (rng.next() - 0.5), rb, 0);
          }
        }
        this.stamp(this.x[i], this.y[i], Math.max(1.2, r * 0.6), 0.45, 0.8);
        this.sweep(i);
      } else {
        this.vx[i] *= 0.5;
        this.vy[i] *= 0.5;
        this.r[i] = r - evap * dt * (r < 1 ? 2.5 : 1);
      }
    }
    // Clear out the dead, the dried, and what has left the glass.
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.dead[i] || (this.f[i] <= 0 && this.r[i] < 0.4) || !this.onGlass(this.x[i], this.y[i], travel)) continue;
      if (w !== i) {
        this.x[w] = this.x[i];
        this.y[w] = this.y[i];
        this.r[w] = this.r[i];
        this.f[w] = this.f[i];
        this.melt[w] = this.melt[i];
        this.meltT[w] = this.meltT[i];
        this.kind[w] = this.kind[i];
        this.seed[w] = this.seed[i];
        this.vx[w] = this.vx[i];
        this.vy[w] = this.vy[i];
        this.run[w] = this.run[i];
      }
      this.dead[w] = 0;
      w++;
    }
    this.n = w;
  }

  /** The condensation's level now, and the demister. */
  private fog(dt: number, win: number, settle: boolean): void {
    const chill = clamp(env.snow * 1.3 + env.snowCover * 0.35 + winterness(env.season) * 0.45 + Math.max(0, env.fog - 0.4) * 0.3, 0, 1);
    const damp = clamp(env.rain * 0.9 + env.fog * 0.5 + env.snow * 0.5, 0, 1);
    let target = win * clamp(0.15 * damp + 0.85 * chill * (0.55 + 0.45 * damp) + 0.25 * damp * damp, 0, 0.95);
    // The demister: once it has been fogged a while, on for most of a minute.
    const c = this.u.cond.value;
    if (this.heatFor > 0) {
      this.heatFor -= dt;
      target *= 0.12;
      if (this.heatFor <= 0) this.fogFor = -40;
    } else if (c > 0.45) {
      if ((this.fogFor += dt) > 75) this.heatFor = 50;
    } else this.fogFor = Math.max(this.fogFor, 0) * 0.99;
    this.u.cond.value = settle ? target : c + (target - c) * Math.min(1, dt / (target > c ? 22 : 14));
  }

  /** The wiper: sweeps more often the harder it falls; where it passes, the windscreen is wiped. */
  private wipe(dt: number): void {
    const p = (env.rain + env.snow * 0.8) * (1 - tunnelLight.roof);
    const W = this.wiper;
    for (let b = 0; b < WIPE_BINS; b++) this.since[b] += dt;
    if (this.wipeT < 0) {
      // Parked: wait for the next sweep.
      const gap = p < 0.08 ? 1e9 : p < 0.3 ? 6 : p < 0.55 ? 2.6 : p < 0.85 ? 0.7 : 0.15;
      if ((this.wipeWait += dt) >= gap) (this.wipeWait = 0), (this.wipeT = 0);
    }
    let th = 0;
    if (this.wipeT >= 0) {
      const T = 0.55;
      this.wipeT += dt;
      const ph = this.wipeT / T;
      const e = (x: number) => x * x * (3 - 2 * x);
      th = W.max * (ph < 1 ? e(ph) : ph < 2 ? e(2 - ph) : 0);
      if (ph >= 2) this.wipeT = -1;
      const psi = W.psi(th);
      const [a0, a1] = [this.u.wsAng.value.x, this.u.wsAng.value.y];
      const prev = this.bladePsi ?? psi;
      const lo = Math.min(prev, psi);
      const hi = Math.max(prev, psi);
      for (let b = 0; b < WIPE_BINS; b++) {
        const c = a0 + ((a1 - a0) * (b + 0.5)) / WIPE_BINS;
        const half = Math.abs(a1 - a0) / WIPE_BINS / 2;
        if (c + half >= lo && c - half <= hi) {
          if (this.since[b] > 0.05) this.passes[b] = (this.passes[b] + 1) % 997;
          this.since[b] = 0;
        }
      }
      this.bladePsi = psi;
    } else this.bladePsi = null;
    const tip = W.at(th);
    this.u.wsTip.value.set(tip[0], tip[1]);
    this.u.wsBlade.value = th > 0.04 ? 1 : 0;
    for (let b = 0; b < WIPE_BINS; b++) {
      this.u.wsSince.value[b] = this.since[b];
      this.u.wsSeed.value[b] = this.passes[b];
    }
    const open = 1 - tunnelLight.roof;
    this.u.wsRain.value = env.rain * open;
    this.u.wsSnow.value = env.snow * open;
    // Snow builds up where the blade doesn't reach, and the defroster slowly melts it.
    this.u.wsCrust.value = clamp(this.u.wsCrust.value + (env.snow * open * dt) / 50 - dt / 400, 0, 0.85);
  }

  /**
   * Under the title card: the drops' and the finger's (stamps') shaders compiled for the targets they
   * draw into, so the first rain or the first line on the fogged glass doesn't stop to compile them.
   */
  warm(renderer: THREE.WebGLRenderer): void {
    const keep = renderer.getRenderTarget();
    renderer.setRenderTarget(this.drops);
    renderer.compile(this.dropScene, this.cam);
    renderer.setRenderTarget(this.mask);
    renderer.compile(this.stampScene, this.cam);
    renderer.compile(this.decayScene, this.cam);
    renderer.setRenderTarget(keep);
  }

  /** Each frame, before the finishing pass: run the glass on to now and draw its two textures. */
  render(renderer: THREE.WebGLRenderer, travel: number, win: number, cabin: boolean): void {
    let dt = this.lastT < 0 ? 0 : clock.t - this.lastT;
    this.lastT = clock.t;
    const up = win > 0.85;
    // Drops ride the pane as it moves.
    if (this.lastTravel >= 0 && travel !== this.lastTravel) {
      const d = travel - this.lastTravel;
      for (let i = 0; i < this.n; i++) if (inPoly(LAYOUT.rear, this.x[i], this.y[i])) this.y[i] -= d;
    }
    this.lastTravel = travel;
    if (!this.started) {
      // At the start, as wet (or fogged) as the weather already is: a while of it, run at once.
      this.started = true;
      this.fog(0, win, true);
      if (up && env.rain + env.snow > 0.05) for (let k = 0; k < 240; k++) this.step(0.1, travel, true), (this.stampN = 0);
      if (env.snow > 0.1) this.u.wsCrust.value = 0.35 + env.snow * 0.3;
      dt = 0;
    }
    dt = Math.min(dt, 3);
    this.fog(dt, win, false);
    this.wipe(dt);
    const bt = up ? Math.min(1, env.rain * 1.3 + env.snow * 0.2) * (1 - tunnelLight.roof) : 0;
    const b = this.u.beads.value;
    this.u.beads.value = dt === 0 && b === 0 ? bt : b + (bt - b) * Math.min(1, dt / (bt > b ? 12 : up ? 60 : 3));
    const sub = Math.ceil(dt / (1 / 30));
    for (let k = 0; k < sub; k++) this.step(dt / sub, travel, up);
    this.u.lens.value = 9;
    if (!cabin) return void (this.stampN = Math.min(this.stampN, 0));

    // Draw: the drops (cleared each frame) and the mask (kept, fogging back over).
    const keepC = renderer.getClearColor(new THREE.Color());
    const keepA = renderer.getClearAlpha();
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.drops);
    renderer.clear(true, false, false);
    for (let i = 0; i < this.n; i++) {
      this.dropPos[i * 3] = this.x[i];
      this.dropPos[i * 3 + 1] = this.y[i];
      this.dropA0[i * 4] = this.r[i];
      this.dropA0[i * 4 + 1] = this.f[i];
      this.dropA0[i * 4 + 2] = this.melt[i];
      this.dropA0[i * 4 + 3] = this.kind[i] + this.seed[i] * 0.99;
      const running = this.r[i] > 0 && Math.hypot(this.vx[i], this.vy[i]) > 0.5;
      this.dropA1[i * 4] = running ? this.vx[i] : 0;
      this.dropA1[i * 4 + 1] = running ? this.vy[i] : 0;
    }
    for (const k of ['position', 'a0', 'a1']) this.dropGeo.attributes[k].needsUpdate = true;
    this.dropGeo.setDrawRange(0, this.n);
    if (this.n) renderer.render(this.dropScene, this.cam);
    renderer.setRenderTarget(this.mask);
    // Wipes fog back over in half a minute or so (sooner the foggier it is); wet trails dry in a few seconds.
    // (In steps of a quarter second or more: a frame's tiny fraction would round away in half floats.)
    const c = this.u.cond.value;
    this.decayAcc += dt;
    if (this.decayAcc >= 0.25) {
      const d = this.decayAcc;
      this.decayAcc = 0;
      this.decayMat.uniforms.keep.value.set(Math.exp(-d * (0.008 + 0.03 * c)), Math.exp(-d / 6));
      renderer.render(this.decayScene, this.cam);
    }
    if (this.stampN) {
      for (const k of ['position', 'a0']) this.stampGeo.attributes[k].needsUpdate = true;
      this.stampGeo.setDrawRange(0, this.stampN);
      renderer.render(this.stampScene, this.cam);
    }
    this.stampN = 0;
    renderer.setRenderTarget(null);
    renderer.setClearColor(keepC, keepA);
    renderer.autoClear = auto;
  }

  // ---- Drawing on the window ----

  private zHeld = false;
  private penFor = 0;
  private lastTip: [number, number] | null = null;
  private drawn = 0;
  private ptsAcc = 0;
  private ptsT = 0;
  private doodle: { pts: [number, number, number][]; i: number; u: number } | null = null;
  private doodleWait = 8;
  private lastDoodle = '';

  /**
   * Each step, after the scoring: when the window is up and the finger is on the glass (Z in Play,
   * a finger on a touch screen, or a little drawing of the child's own riding along), what the hand
   * does and where it goes.
   */
  pen(i: PenIn): PenOut | undefined {
    const shut = env.window > 0.9 && !i.outside;
    const cond = this.u.cond.value;
    let goto: [number, number] | undefined;
    let down = false;
    if (!shut || i.mode === 'title') {
      this.doodle = null;
      this.penFor = 0;
      this.lastTip = null;
      return undefined;
    }
    if (i.mode === 'play' || !i.auto) {
      this.doodle = null;
      if (!((i.mode === 'play' && this.zHeld) || i.finger)) {
        this.penFor = 0;
        this.lastTip = null;
        return undefined;
      }
      down = true;
    } else {
      // Riding along: now and then, with the glass fogged, a little drawing.
      if (!this.doodle) {
        this.doodleWait -= i.dt;
        if (cond < 0.4 || this.doodleWait > 0) {
          this.lastTip = null;
          return undefined;
        }
        this.doodle = this.plan(i.tip);
        this.doodleWait = 25 + this.rng.next() * 30;
        if (!this.doodle) return undefined;
      }
      const d = this.doodle;
      // Along the path at a child's drawing pace (a quicker reach between strokes).
      let move = i.dt * (d.pts[d.i]?.[2] ? 130 : 260);
      while (move > 0 && d.i < d.pts.length - 1) {
        const a = d.pts[d.i];
        const b = d.pts[d.i + 1];
        const seg = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-3;
        const left = seg * (1 - d.u);
        if (move < left) {
          d.u += move / seg;
          move = 0;
        } else {
          move -= left;
          d.i++;
          d.u = 0;
        }
      }
      if (d.i >= d.pts.length - 1) {
        this.doodle = null;
        this.lastTip = null;
        return undefined;
      }
      const a = d.pts[d.i];
      const b = d.pts[d.i + 1];
      goto = [a[0] + (b[0] - a[0]) * d.u, a[1] + (b[1] - a[1]) * d.u];
      down = !!b[2];
    }
    // The finger reaches the glass a moment after it starts to point.
    this.penFor = down ? this.penFor + i.dt : 0;
    const tip: [number, number] = [i.tip[0], i.tip[1]];
    let pts = 0;
    if (down && this.penFor > 0.3 && this.onGlass(tip[0], tip[1], this.full)) {
      const from = this.lastTip ?? tip;
      const len = Math.hypot(tip[0] - from[0], tip[1] - from[1]);
      const n = Math.min(40, Math.ceil(len / 2));
      for (let k = 0; k <= n; k++) {
        const u = n ? k / n : 1;
        this.stamp(from[0] + (tip[0] - from[0]) * u, from[1] + (tip[1] - from[1]) * u, 8.5, 1, 0.6);
      }
      // A little for drawing where there's fog to draw in.
      const fog = this.fogAt(tip[0], tip[1]);
      if (fog > 0.25 && len < 60) this.drawn += len;
      this.lastTip = tip;
    } else if (!down) this.lastTip = null;
    while (this.drawn >= 70) (this.drawn -= 70), (this.ptsAcc += 1);
    this.ptsT += i.dt;
    if (this.ptsAcc > 0 && this.ptsT > 1.4) {
      pts = this.ptsAcc;
      this.ptsAcc = 0;
      this.ptsT = 0;
    }
    return { intent: { pose: 'point', aim: goto ?? tip, strength: 1 }, goto, pts: pts || undefined, at: pts ? tip : undefined };
  }

  /** A drawing to do: where the fog is, within the hand's comfortable reach. */
  private plan(from: readonly number[]): { pts: [number, number, number][]; i: number; u: number } | null {
    const rng = this.rng;
    let best: [number, number] | null = null;
    let bestK = 0;
    const size = 38 + rng.next() * 20;
    const e = size + 10;
    for (let k = 0; k < 48; k++) {
      // (Anywhere the arm reaches on the glass, the window up: hand3d.ts REACH_SHUT.)
      const c: [number, number] = [SHUT_X0 + rng.next() * (SHUT_X1 - SHUT_X0), SHUT_Y0 + rng.next() * (SHUT_Y1 - SHUT_Y0)];
      // All of it on the glass, in the fog, where the finger reaches.
      const at = [c, [c[0] - e, c[1]], [c[0] + e, c[1]], [c[0], c[1] - e], [c[0], c[1] + e]];
      if (!at.every(([x, y]) => this.onGlass(x, y, this.full) && this.frameDist(x, y) > 12 && inShutReach([x, y], 4))) continue;
      const f = Math.min(...at.map(([x, y]) => this.fogAt(x, y))) * 0.6 + this.fogAt(c[0], c[1]) * 0.4;
      if (f > bestK) (bestK = f), (best = c);
    }
    if (!best || bestK < 0.3) return null;
    const names = Object.keys(DOODLES).filter((n) => n !== this.lastDoodle);
    const name = names[Math.floor(rng.next() * names.length)];
    this.lastDoodle = name;
    const tilt = (rng.next() - 0.5) * 0.3;
    const pts: [number, number, number][] = [[from[0], from[1], 0]];
    for (const s of DOODLES[name]()) {
      s.forEach(([x, y], j) => {
        // (Written so that it reads from the child's own side: "hi".)
        const rx = side.dir(x * Math.cos(tilt) - y * Math.sin(tilt));
        const ry = x * Math.sin(tilt) + y * Math.cos(tilt);
        // A child's line: a little wobble.
        const wob = (rng.next() - 0.5) * 2.5;
        pts.push([best![0] + rx * size + wob, best![1] + ry * size * 0.9 + wob, j > 0 ? 1 : 0]);
      });
    }
    return { pts, i: 0, u: 0 };
  }

  /** For testing: drops and flakes on the glass, and the fog. */
  get stats() {
    let flakes = 0;
    let running = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.f[i] > 0) flakes++;
      else if (Math.hypot(this.vx[i], this.vy[i]) > 0.5) running++;
    }
    return { n: this.n, flakes, running, cond: +this.u.cond.value.toFixed(2), heater: this.heatFor > 0, crust: +this.u.wsCrust.value.toFixed(2), doodle: !!this.doodle, z: this.zHeld };
  }
}
