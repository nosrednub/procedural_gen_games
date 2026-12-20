// The rest of the child, below the view: the legs on the seat, the torso, and the seatbelt across it.
// Seen only at times: when the head glances down at the lap (head.ts look), slumps back bored, or
// leans far; mostly it sits just out of the frame. Drawn in the arm's pass (hand3d.ts), lit as the
// arm is (the sun through the windows, the sky, the dash and the tablet at night), in the arm's
// clothes: the T-shirt's colour on the torso, shorts, socks and trainers.
//
// The legs move with the mood (head.ts BODY_NOW, on the head's own phases, so each kick is the jolt
// the head feels): excited, they kick and bounce at the heels; bored, they swing, one then the other,
// kicking the seat in front; sleepy, the knees come up and they go still; calm, they shift now and
// then. The hips stay on the seat; the torso bends from them to the shoulders, which the arm's rig
// moves (hand3d.ts `lean`), so the arm's own shoulder stays where it is.
//
// All of it is one small mesh posed on the CPU each frame (a few thousand vertices: linear blend
// skinning of the legs' rings, the torso stretched between the hips and the shoulders, the belt a
// ribbon laid over the chest).
import * as THREE from 'three';
import { WINDOW_SUN_GLSL } from './hand3d-mat';
import { BODY_NOW } from './head';

type V3 = [number, number, number];
const DEG = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---- The body (car space, m: x forward, y up, z right). A 9- or 10-year-old, as the arm is. ----
/** The hip joints on the rear seat (right, left), and the seat's top under them. */
export const HIPS: V3[] = [
  [-0.71, 0.7, 0.605],
  [-0.71, 0.7, 0.435],
];
/** Thigh (hip to knee) and shin (knee to ankle). */
const L1 = 0.36;
const L2 = 0.33;

// Materials (aMat.x): what each vertex is.
const M_SKIN = 0;
const M_SHIRT = 1;
const M_SHORTS = 2;
const M_SOCK = 3;
const M_SHOE = 4;
const M_SOLE = 5;
const M_BELT = 6;
const M_METAL = 7;

/** Shorts that go with each T-shirt colour (hand3d.ts SLEEVE): denim, khaki, navy, grey. */
const SHORTS = [0x6b7f96, 0x9a8a68, 0x3e4a62, 0x77746e, 0x4a5a78];
const SHOES = [0x3a4a6a, 0xc0463a, 0x2a2a2e, 0x5a8a6a, 0xd8d4cc];

const VERT = /* glsl */ `
  in vec2 aMat;
  out vec3 vPos;
  out vec3 vN;
  out vec2 vMat;
  void main() {
    vPos = position;
    vN = normal;
    vMat = aMat;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const FRAG = /* glsl */ `
  precision highp float;
  in vec3 vPos;
  in vec3 vN;
  in vec2 vMat;
  layout(location = 0) out vec4 outA;
  layout(location = 1) out vec4 outB;
  layout(location = 2) out vec4 outC;
  uniform vec3 uEye;
  uniform vec3 uSunDir;
  uniform vec3 uSunCol;
  uniform vec3 uAmb;
  uniform vec3 uSkin;
  uniform vec3 uCloth;
  uniform vec3 uShorts;
  uniform vec3 uShoe;
  uniform vec4 uWinX;
  uniform vec4 uWinY;
  uniform float uWinZ;
  uniform float uGlow;
  uniform float uTab;
  uniform vec3 uTabPos;
  uniform float uDim;
  const float PI = 3.14159265;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float vnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  ${WINDOW_SUN_GLSL}
  void main() {
    vec3 N = normalize(vN);
    vec3 V = normalize(uEye - vPos);
    if (dot(N, V) < 0.0 && vMat.x > 5.5) N = -N;
    float nv0 = dot(N, V);
    if (nv0 < 0.02) N = normalize(N + V * (0.02 - nv0));
    vec3 L = normalize(uSunDir);
    int id = int(vMat.x + 0.5);
    float ao = vMat.y;
    // ---- What it is ----
    float cloth = id == ${M_SKIN} ? 0.0 : 1.0;
    float mott = vnoise(vPos * 240.0) * 0.6 + vnoise(vPos * 800.0) * 0.4;
    vec3 alb = uSkin * (0.95 + 0.08 * mott);
    float rough = 0.5;
    if (id == ${M_SHIRT}) {
      // (Soft folds across the T-shirt where it bunches over the belly, and its knit.)
      float fold = vnoise(vec3(vPos.x * 14.0, vPos.y * 38.0, vPos.z * 14.0)) * 0.6 + vnoise(vPos * 60.0) * 0.4;
      alb = uCloth * (0.78 + 0.3 * fold) * (0.9 + 0.15 * vnoise(vPos * 1400.0));
    }
    else if (id == ${M_SHORTS}) {
      // (Denim's twill: a fine diagonal grain.)
      float tw = fract((vPos.x + vPos.y * 0.6 + vPos.z * 0.8) * 900.0);
      alb = uShorts * (0.88 + 0.1 * vnoise(vPos * 600.0) + 0.06 * smoothstep(0.3, 0.7, tw));
    } else if (id == ${M_SOCK}) alb = vec3(0.86, 0.85, 0.82) * (0.92 + 0.1 * vnoise(vPos * 1200.0));
    else if (id == ${M_SHOE}) { alb = uShoe * (0.92 + 0.08 * vnoise(vPos * 500.0)); rough = 0.55; }
    else if (id == ${M_SOLE}) { alb = vec3(0.85, 0.84, 0.8); rough = 0.7; }
    else if (id == ${M_BELT}) {
      // (The webbing's weave: fine ribs along it.)
      alb = vec3(0.075, 0.07, 0.068) * (0.85 + 0.3 * vnoise(vPos * 2600.0));
      rough = 0.65;
    } else if (id == ${M_METAL}) { alb = vec3(0.32, 0.31, 0.3); rough = 0.3; }
    // ---- Light, as the arm's (hand3d-mat.ts): the sun only through the windows, the sky dimmer in the car ----
    float sunIn = L.z > 0.0 ? through(vPos, L, uWinZ) : throughFar(vPos, L, -uWinZ) * 0.85;
    sunIn = max(sunIn, smoothstep(0.35, 0.6, L.x) * (1.0 - smoothstep(0.3, 0.55, L.y)) * 0.8);
    // (Low in the car the door and the seat in front shade it more.)
    sunIn *= smoothstep(0.35, 0.75, vPos.y);
    float NL = dot(N, L);
    vec3 wrap = mix(vec3(0.34, 0.14, 0.08), vec3(0.12), cloth);
    vec3 dif = clamp((NL + wrap) / ((1.0 + wrap) * (1.0 + wrap)), 0.0, 1.0);
    float up = N.y * 0.5 + 0.5;
    vec3 hemi = uAmb * mix(vec3(0.5, 0.42, 0.34), vec3(1.0, 1.04, 1.12), up * up);
    // (In the car: less sky, less still down by the floor and away from the window.)
    hemi *= (0.36 + 0.18 * up) * mix(0.55, 1.0, smoothstep(0.3, 0.8, vPos.y)) * mix(0.8, 1.0, smoothstep(0.3, 0.85, vPos.z));
    vec3 light = uSunCol * dif * sunIn + hemi * ao;
    vec3 toTab = uTabPos - vPos;
    float dTab = length(toTab);
    light += vec3(0.5, 0.78, 1.0) * uTab * 0.3 * max(0.0, dot(N, toTab / dTab) * 0.7 + 0.3) / (1.0 + dTab * dTab * 6.0) * ao;
    light += vec3(1.0, 0.62, 0.32) * uGlow * 0.05 * max(0.0, dot(N, normalize(vec3(1.0, -0.2, -0.55))) * 0.6 + 0.4) * ao;
    vec3 col = alb * light / PI;
    // A soft sheen (skin, the shoes' leather), and the sky in the rims.
    vec3 H = normalize(L + V);
    float NH = max(dot(N, H), 0.0);
    float NV = max(dot(N, V), 1e-3);
    float a = rough * rough;
    float a2 = a * a;
    float dd = NH * NH * (a2 - 1.0) + 1.0;
    float D = a2 / (PI * dd * dd);
    float F = 0.028 + 0.972 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    float sheen = (id == ${M_SKIN} || id == ${M_SHOE} || id == ${M_METAL}) ? 1.0 : 0.15;
    col += uSunCol * sunIn * max(NL, 0.0) * D * F * 0.25 * sheen;
    col += uAmb * alb * pow(1.0 - NV, 3.0) * 0.12 * ao;
    // (Skin: the warm band along the shadow line.)
    float term = smoothstep(-0.38, 0.02, NL) * (1.0 - smoothstep(0.02, 0.5, NL));
    col += uSunCol * sunIn * vec3(0.5, 0.12, 0.05) * term * 0.5 * (1.0 - cloth) * alb / PI;
    col *= uDim;
    outA = vec4(0.0);
    outB = vec4(col, 1.0);
    outC = vec4(0.0);
  }`;

// ---- Building: rings along a bone axis, in bind space ----
interface Bind {
  pos: number[];
  nrm: number[];
  /** Two bones and the second's weight. */
  b0: number[];
  b1: number[];
  w1: number[];
  mat: number[];
  idx: number[];
}
const newBind = (): Bind => ({ pos: [], nrm: [], b0: [], b1: [], w1: [], mat: [], idx: [] });

/**
 * A tube of rings along +x (bind space). Each ring: x, half-heights front/back (y) and sides (z),
 * the centre's shift in y, the material, its occlusion, the bones and the weight.
 */
interface Ring {
  x: number;
  ry: number;
  rz: number;
  cy: number;
  m: number;
  ao: number;
  b0: number;
  b1: number;
  w: number;
}
function tube(B: Bind, rings: Ring[], seg: number, cap0: boolean, cap1: boolean): void {
  const base = B.pos.length / 3;
  for (let r = 0; r < rings.length; r++) {
    const R = rings[r];
    // (Normals from the ring's own slope along the tube: d(radius)/dx.)
    const P = rings[Math.max(0, r - 1)];
    const Q = rings[Math.min(rings.length - 1, r + 1)];
    const dx = Math.max(1e-4, Q.x - P.x);
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const y = R.cy + c * R.ry;
      const z = s * R.rz;
      B.pos.push(R.x, y, z);
      // Ellipse normal, tilted by the change of radius along the tube.
      const ny = c / R.ry;
      const nz = s / R.rz;
      const l = Math.hypot(ny, nz);
      const dr = ((Q.ry * c * c + Q.rz * s * s) - (P.ry * c * c + P.rz * s * s) + (Q.cy - P.cy) * c) / dx;
      const n = new THREE.Vector3(-dr, ny / l, nz / l).normalize();
      B.nrm.push(n.x, n.y, n.z);
      B.b0.push(R.b0);
      B.b1.push(R.b1);
      B.w1.push(R.w);
      B.mat.push(R.m, R.ao);
    }
  }
  for (let r = 0; r < rings.length - 1; r++)
    for (let i = 0; i < seg; i++) {
      const a = base + r * seg + i;
      const b = base + r * seg + ((i + 1) % seg);
      const c = a + seg;
      const d = b + seg;
      B.idx.push(a, c, b, b, c, d);
    }
  const cap = (r: number, dir: number) => {
    const R = rings[r];
    const ci = B.pos.length / 3;
    B.pos.push(R.x + dir * Math.min(R.ry, R.rz) * 0.4, R.cy, 0);
    B.nrm.push(dir, 0, 0);
    B.b0.push(R.b0);
    B.b1.push(R.b1);
    B.w1.push(R.w);
    B.mat.push(R.m, R.ao);
    for (let i = 0; i < seg; i++) {
      const a = base + r * seg + i;
      const b = base + r * seg + ((i + 1) % seg);
      if (dir < 0) B.idx.push(ci, a, b);
      else B.idx.push(ci, b, a);
    }
  };
  if (cap0) cap(0, -1);
  if (cap1) cap(rings.length - 1, 1);
}

/**
 * One leg, in bind space: straight along +x from the hip joint (0) through the knee (L1) to the
 * ankle (L1 + L2); the front of the leg (the kneecap, the shin) +y; bones 0 thigh, 1 shin, 2 foot.
 * The shoe, in the foot's frame (the ankle at the origin, the leg's axis +x, the toes +y).
 */
function legBind(B: Bind, bone0: number): void {
  const K = L1;
  const A = L1 + L2;
  const wK = (x: number) => smooth(K - 0.05, K + 0.04, x);
  // [x, ry (front/back), rz (side), centre shift y, material, ao]
  const prof: [number, number, number, number, number, number][] = [
    [-0.075, 0.06, 0.07, -0.01, M_SHORTS, 0.55],
    [-0.03, 0.074, 0.082, -0.004, M_SHORTS, 0.75],
    [0.04, 0.074, 0.08, 0.0, M_SHORTS, 0.9],
    [0.12, 0.068, 0.073, 0.0, M_SHORTS, 0.92],
    [0.2, 0.062, 0.066, 0.0, M_SHORTS, 0.92],
    // The shorts' hem: a little proud of the leg, then the skin under it.
    [0.245, 0.062, 0.065, 0.0, M_SHORTS, 0.9],
    [0.252, 0.064, 0.067, 0.0, M_SHORTS, 0.85],
    [0.258, 0.056, 0.058, 0.0, M_SKIN, 0.6],
    [0.268, 0.054, 0.056, 0.0, M_SKIN, 0.85],
    [0.31, 0.05, 0.051, 0.002, M_SKIN, 0.95],
    // The knee: the kneecap forward, the hollow behind.
    [K - 0.02, 0.048, 0.049, 0.006, M_SKIN, 1],
    [K + 0.005, 0.049, 0.048, 0.009, M_SKIN, 1],
    [K + 0.03, 0.045, 0.046, 0.004, M_SKIN, 0.95],
    // The calf: full behind the shin, then down to the ankle.
    [K + 0.08, 0.046, 0.043, -0.009, M_SKIN, 0.95],
    [K + 0.13, 0.044, 0.04, -0.01, M_SKIN, 0.95],
    [K + 0.2, 0.036, 0.034, -0.005, M_SKIN, 0.95],
    [K + 0.255, 0.03, 0.029, -0.002, M_SKIN, 0.92],
    // The sock's top, folded over, then the sock to the shoe.
    [K + 0.26, 0.032, 0.031, -0.002, M_SOCK, 0.85],
    [K + 0.275, 0.031, 0.03, -0.002, M_SOCK, 0.92],
    [A - 0.01, 0.028, 0.028, 0.0, M_SOCK, 0.9],
    [A + 0.012, 0.028, 0.028, 0.0, M_SOCK, 0.7],
  ];
  const rings: Ring[] = prof.map(([x, ry, rz, cy, m, ao]) => {
    const w = x < K + 0.1 ? wK(x) : 1;
    const foot = smooth(A - 0.015, A + 0.01, x);
    // (Two bones at most: thigh/shin about the knee, shin/foot at the ankle.)
    if (foot > 0) return { x, ry, rz, cy, m, ao, b0: bone0 + 1, b1: bone0 + 2, w: foot };
    return { x, ry, rz, cy, m, ao, b0: bone0, b1: bone0 + 1, w };
  });
  tube(B, rings, 18, true, false);

  // The shoe: a trainer, lofted from the heel to the toe along +y (the foot's frame, the ankle at
  // the origin, +x down the leg): rounded sections, the sole a pale band under a darker upper.
  const shoe: Ring[] = [];
  const S = A;
  // [y along the foot, top (x of the upper's top), bottom (x of the sole's bottom), half width]
  const sp: [number, number, number, number][] = [
    [-0.055, 0.005, 0.075, 0.026],
    [-0.045, -0.012, 0.078, 0.034],
    [-0.02, -0.018, 0.08, 0.037],
    [0.02, 0.0, 0.08, 0.039],
    [0.06, 0.022, 0.08, 0.042],
    [0.1, 0.036, 0.08, 0.043],
    [0.135, 0.044, 0.079, 0.04],
    [0.16, 0.05, 0.077, 0.032],
    [0.175, 0.056, 0.074, 0.02],
  ];
  // Built as a tube along y: rings in (x, z), stored with x along the tube as for the legs, then
  // turned: bind (u along the tube, v, w) → foot frame (x = v, y = u, z = w), plus the ankle's place.
  const tmp = newBind();
  for (const [y, top, bot, hw] of sp) {
    const cy = (top + bot) / 2;
    const ry = (bot - top) / 2;
    shoe.push({ x: y, ry, rz: hw, cy, m: M_SHOE, ao: 0.95, b0: bone0 + 2, b1: bone0 + 2, w: 0 });
  }
  tube(tmp, shoe, 20, true, true);
  const base = B.pos.length / 3;
  for (let i = 0; i < tmp.pos.length / 3; i++) {
    const u = tmp.pos[i * 3];
    const v = tmp.pos[i * 3 + 1];
    const w = tmp.pos[i * 3 + 2];
    // (Squarer than an ellipse: a shoe's sides are fairly flat.)
    const nu = tmp.nrm[i * 3];
    const nv = tmp.nrm[i * 3 + 1];
    const nw = tmp.nrm[i * 3 + 2];
    B.pos.push(S + v, u, w * 1.0);
    B.nrm.push(nv, nu, nw);
    B.b0.push(bone0 + 2);
    B.b1.push(bone0 + 2);
    B.w1.push(0);
    // The sole: the lowest part of the shoe (toward +x, down the leg) and the toe's bumper.
    const ring = sp[Math.min(sp.length - 1, Math.floor(i / 20))];
    const sole = v > ring[2] - 0.016 || (u > 0.15 && v > ring[2] - 0.03);
    B.mat.push(sole ? M_SOLE : M_SHOE, sole ? 0.8 : 0.95);
  }
  for (const k of tmp.idx) B.idx.push(base + k);
}

/** The torso in bind space: from the hips (0) up the spine (+x) to the shoulders (TORSO_H), the chest +y, the left side +z. */
const TORSO_H = 0.42;
function torsoBind(B: Bind, bone: number): void {
  const prof: [number, number, number, number][] = [
    // x, depth (front/back), half width, ao
    [-0.06, 0.06, 0.12, 0.5],
    [0.0, 0.07, 0.13, 0.7],
    [0.08, 0.07, 0.125, 0.85],
    [0.16, 0.065, 0.118, 0.9],
    [0.25, 0.068, 0.125, 0.95],
    [0.33, 0.07, 0.132, 0.95],
    [0.39, 0.06, 0.13, 0.9],
    [0.43, 0.035, 0.1, 0.8],
  ];
  tube(
    B,
    prof.map(([x, ry, rz, ao]) => ({ x, ry, rz, cy: 0.01, m: M_SHIRT, ao, b0: bone, b1: bone, w: 0 })),
    20,
    true,
    true,
  );
}

/** The torso's front surface at a height and across (bind space: y out from the spine). */
function torsoFront(x: number, z: number): number {
  const ry = x < 0.16 ? 0.07 - (x / 0.16) * 0.005 : 0.065 + ((x - 0.16) / 0.17) * 0.005;
  const rz = 0.12 + (x > 0.16 ? ((x - 0.16) / 0.17) * 0.012 : 0);
  const q = clamp(z / rz, -0.98, 0.98);
  return 0.01 + ry * Math.sqrt(1 - q * q);
}

/** A slow random walk, eased (calm fidgets). */
class Wander {
  v = 0;
  private to = 0;
  private next = 0;
  constructor(private seed: number) {}
  at(t: number, dt: number, amp: number, every: [number, number], rate: number): number {
    if (t >= this.next) {
      this.seed = (this.seed * 16807) % 2147483647;
      const r = this.seed / 2147483647;
      this.seed = (this.seed * 16807) % 2147483647;
      this.to = (r * 2 - 1) * amp;
      this.next = t + every[0] + (this.seed / 2147483647) * (every[1] - every[0]);
    }
    this.v += (this.to - this.v) * Math.min(1, dt * rate);
    return this.v;
  }
}

export interface BodyInput {
  t: number;
  /** The shoulder's whole offset as drawn (hand3d.ts `lean`, car space). */
  lean: THREE.Vector3;
  /** The right shoulder at rest (car space). */
  shoulder: THREE.Vector3;
  /** The torso's lean as the arm's rig has it (hand3d.ts `body`): the head follows it, and moves on its own besides. */
  body: THREE.Vector3;
}

const NB = 7; // bones: 0-2 right leg, 3-5 left leg, 6 torso
const BELT_N = 26;

export class Body3D {
  readonly root = new THREE.Group();
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;
  private bind = newBind();
  private nV = 0;
  private beltStart = 0;
  private geo: THREE.BufferGeometry;
  private mats: THREE.Matrix4[] = Array.from({ length: NB }, () => new THREE.Matrix4());
  private inv: THREE.Matrix4[] = [];
  private lastT = -1;
  private wan: Wander[];
  /** The pose as last set, for testing (__body). */
  pose = { flex: [0, 0], pitch: [0, 0], ankle: [0, 0] };
  /** Force the moods for the legs (testing), or null. */
  static force: { excite?: number; bored?: number; sleepy?: number } | null = null;

  constructor(seed: number, shared: Record<string, THREE.IUniform>) {
    const B = this.bind;
    legBind(B, 0);
    legBind(B, 3);
    torsoBind(B, 6);
    this.beltStart = B.pos.length / 3;
    // The belt: a ribbon of BELT_N pairs (shoulder strap and lap strap), posed each frame.
    for (let i = 0; i < BELT_N; i++)
      for (let s = 0; s < 2; s++) {
        B.pos.push(0, 0, 0);
        B.nrm.push(0, 1, 0);
        B.b0.push(-1);
        B.b1.push(-1);
        B.w1.push(0);
        B.mat.push(M_BELT, 0.9);
      }
    for (let i = 0; i < BELT_N - 1; i++) {
      // (Between the shoulder strap's end and the lap strap's start: the buckle, no ribbon.)
      if (i === BELT_N / 2 - 1) continue;
      const a = this.beltStart + i * 2;
      B.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    // The buckle's latch plate (a small box, posed with the belt).
    this.buckleStart = B.pos.length / 3;
    const bx = new THREE.BoxGeometry(0.05, 0.03, 0.012).toNonIndexed();
    const bp = bx.getAttribute('position');
    const bn = bx.getAttribute('normal');
    for (let i = 0; i < bp.count; i++) {
      B.pos.push(bp.getX(i), bp.getY(i), bp.getZ(i));
      B.nrm.push(bn.getX(i), bn.getY(i), bn.getZ(i));
      B.b0.push(-2);
      B.b1.push(-2);
      B.w1.push(0);
      B.mat.push(M_METAL, 0.9);
      B.idx.push(B.pos.length / 3 - 1);
    }
    this.buckleN = bp.count;
    this.nV = B.pos.length / 3;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(B.pos), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(B.nrm), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(B.mat), 2));
    g.setIndex(B.idx);
    this.geo = g;
    // Bind frames: thigh at the hip, shin at the knee, foot at the ankle; the torso at the hips.
    const bindAt = [0, L1, L1 + L2, 0, L1, L1 + L2, 0];
    this.inv = bindAt.map((x) => new THREE.Matrix4().makeTranslation(-x, 0, 0));
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
      uniforms: {
        uEye: shared.uEye,
        uSunDir: shared.uSunDir,
        uSunCol: shared.uSunCol,
        uAmb: shared.uAmb,
        uSkin: shared.uSkin,
        uCloth: shared.uCloth,
        uWinX: shared.uWinX,
        uWinY: shared.uWinY,
        uWinZ: shared.uWinZ,
        uGlow: shared.uGlow,
        uTab: shared.uTab,
        uTabPos: shared.uTabPos,
        uDim: shared.uDim,
        uShorts: { value: new THREE.Color(SHORTS[Math.abs(seed * 7 + 3) % SHORTS.length]) },
        uShoe: { value: new THREE.Color(SHOES[Math.abs(seed * 13 + 5) % SHOES.length]) },
      },
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);
    this.wan = Array.from({ length: 8 }, (_, i) => new Wander(((seed * 31 + i * 7919) % 2147483646) + 1));
  }
  private buckleStart = 0;
  private buckleN = 0;

  private X = new THREE.Vector3();
  private Y = new THREE.Vector3();
  private Z = new THREE.Vector3();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();

  /** A bone's frame: x along it, y its front, from (origin, x, y). */
  private frame(m: THREE.Matrix4, o: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, sx = 1): void {
    const z = this.Z.crossVectors(x, y).normalize();
    m.makeBasis(this.v.copy(x).multiplyScalar(sx), y, z).setPosition(o);
  }

  update(o: BodyInput): void {
    const t = o.t;
    const dt = this.lastT < 0 ? 1 / 60 : clamp(t - this.lastT, 0, 0.1);
    this.lastT = t;
    const F = Body3D.force;
    const ex = F?.excite ?? BODY_NOW.excite;
    const bo = (F?.bored ?? BODY_NOW.bored) * (1 - ex);
    const sl = (F?.sleepy ?? BODY_NOW.sleepy) * (1 - ex);
    const calm = clamp(1 - ex - bo - sl, 0, 1);
    const bP = BODY_NOW.bounceP;
    const sP = BODY_NOW.swingP;
    const bounce = Math.max(0, Math.sin(bP)) ** 2;
    // ---- The legs ----
    // (Bored, the child has slid forward on the seat: the hips go with it.)
    const slide = 0.05 * bo + 0.015 * ex - 0.02 * sl;
    for (let leg = 0; leg < 2; leg++) {
      const side = leg === 0 ? 1 : -1;
      const H = this.w.set(HIPS[leg][0] + slide, HIPS[leg][1] - 0.01 * bo, HIPS[leg][2]);
      // Thigh: up from horizontal (pitch), out from straight ahead (yaw, toward its own side), the knee rolled out.
      let pitch = 0.06;
      let yaw = 0.07 * side;
      let roll = 0.22 * side;
      // The knee's bend (0 straight) and the ankle (toes down +).
      let flex = 84 * DEG;
      let ankle = 0.22;
      // Calm: shifts now and then, a foot turning, the knees drifting apart and together.
      const wv = this.wan;
      flex += calm * wv[leg].at(t, dt, 14 * DEG, [3, 9], 1.5);
      ankle += calm * wv[leg + 2].at(t, dt, 0.25, [2, 7], 2);
      yaw += calm * wv[4].at(t, dt, 0.08, [5, 14], 1) * side;
      // Excited: kicking, one then the other, the heels bouncing with the head's bounce.
      const kick = Math.max(0, Math.sin(bP / 2 + leg * Math.PI)) ** 2;
      flex -= ex * (55 * DEG * kick);
      pitch += ex * (0.1 * kick + 0.05 * bounce);
      ankle -= ex * 0.3 * kick;
      // Bored: swinging, one then the other, slowly; each swing kicks the seat in front (as the head jolts).
      const sw = 0.5 + 0.5 * Math.sin(sP + 0.985 + leg * Math.PI);
      flex += bo * (18 * DEG - 52 * DEG * sw);
      pitch -= bo * 0.04;
      roll += bo * 0.12 * side;
      ankle += bo * (0.15 - 0.2 * sw);
      // Sleepy: knees drawn up and together, turned toward the door, the feet tucked in; still.
      pitch += sl * 0.42;
      yaw += sl * (0.16 - 0.07 * side);
      roll -= sl * 0.1 * side;
      flex += sl * 38 * DEG;
      ankle += sl * 0.35;
      // (Breathing, barely.)
      pitch += sl * Math.sin(t * 1.1) * 0.006;
      this.pose.flex[leg] = +(flex / DEG).toFixed(1);
      this.pose.pitch[leg] = +(pitch / DEG).toFixed(1);
      this.pose.ankle[leg] = +ankle.toFixed(2);
      const cp = Math.cos(pitch);
      const X = this.X.set(cp * Math.cos(yaw), Math.sin(pitch), cp * Math.sin(yaw)).normalize();
      // (Front: up, square to the thigh, rolled out about it.)
      const Y = this.Y.set(0, 1, 0).addScaledVector(X, -X.y).normalize().applyAxisAngle(X, roll);
      const m0 = this.mats[leg * 3];
      this.frame(m0, H, X, Y);
      // Shin: the thigh's axis turned back by the bend, about the knee's hinge (the thigh's z).
      const K = H.clone().addScaledVector(X, L1);
      const c = Math.cos(flex);
      const s = Math.sin(flex);
      const X2 = X.clone().multiplyScalar(c).addScaledVector(Y, -s);
      const Y2 = X.clone().multiplyScalar(s).addScaledVector(Y, c);
      this.frame(this.mats[leg * 3 + 1], K, X2, Y2);
      // Foot: the shin's frame turned by the ankle (toes down +).
      const A = K.clone().addScaledVector(X2, L2);
      const ca = Math.cos(ankle);
      const sa = Math.sin(ankle);
      const X3 = X2.clone().multiplyScalar(ca).addScaledVector(Y2, -sa);
      const Y3 = X2.clone().multiplyScalar(sa).addScaledVector(Y2, ca);
      this.frame(this.mats[leg * 3 + 2], A, X3, Y3);
    }
    // ---- The torso: from between the hips, bending to the shoulders the arm's rig places ----
    const pel = new THREE.Vector3((HIPS[0][0] + HIPS[1][0]) / 2 + slide * 0.8, HIPS[0][1] - 0.005, (HIPS[0][2] + HIPS[1][2]) / 2);
    // (The shoulders' middle: in from the right shoulder, a little lower, as the arm leans it.)
    const top = o.shoulder.clone().add(o.lean).add(this.v.set(-0.03, -0.045, -0.165));
    // (The head's own moves beyond the torso's lean, slumping back or sitting up, are the upper body's too:
    // the shoulders go with the head, so the eye stays above the chest.)
    top.add(this.v.copy(BODY_NOW.offset).sub(o.body).multiplyScalar(0.85));
    const spine = top.clone().sub(pel);
    const len = spine.length();
    const SX = spine.normalize();
    // (The chest faces forward and a little toward the window, the way the child sits turned.)
    const fwd = new THREE.Vector3(Math.cos(0.25), 0, Math.sin(0.25));
    const SY = fwd.addScaledVector(SX, -fwd.dot(SX)).normalize();
    this.frame(this.mats[6], pel, SX, SY, len / TORSO_H);
    // ---- Pose the vertices ----
    const P = this.geo.getAttribute('position') as THREE.BufferAttribute;
    const N = this.geo.getAttribute('normal') as THREE.BufferAttribute;
    const pa = P.array as Float32Array;
    const na = N.array as Float32Array;
    const Bd = this.bind;
    const skin = this.mats.map((m, i) => m.clone().multiply(this.inv[i]));
    const e = skin.map((m) => m.elements);
    for (let i = 0; i < this.beltStart; i++) {
      const b0 = Bd.b0[i];
      const b1 = Bd.b1[i];
      const w = Bd.w1[i];
      const x = Bd.pos[i * 3];
      const y = Bd.pos[i * 3 + 1];
      const z = Bd.pos[i * 3 + 2];
      const nx = Bd.nrm[i * 3];
      const ny = Bd.nrm[i * 3 + 1];
      const nz = Bd.nrm[i * 3 + 2];
      const a = e[b0];
      let px = a[0] * x + a[4] * y + a[8] * z + a[12];
      let py = a[1] * x + a[5] * y + a[9] * z + a[13];
      let pz = a[2] * x + a[6] * y + a[10] * z + a[14];
      let qx = a[0] * nx + a[4] * ny + a[8] * nz;
      let qy = a[1] * nx + a[5] * ny + a[9] * nz;
      let qz = a[2] * nx + a[6] * ny + a[10] * nz;
      if (w > 0) {
        const b = e[b1];
        const u = 1 - w;
        px = px * u + (b[0] * x + b[4] * y + b[8] * z + b[12]) * w;
        py = py * u + (b[1] * x + b[5] * y + b[9] * z + b[13]) * w;
        pz = pz * u + (b[2] * x + b[6] * y + b[10] * z + b[14]) * w;
        qx = qx * u + (b[0] * nx + b[4] * ny + b[8] * nz) * w;
        qy = qy * u + (b[1] * nx + b[5] * ny + b[9] * nz) * w;
        qz = qz * u + (b[2] * nx + b[6] * ny + b[10] * nz) * w;
      }
      const l = Math.hypot(qx, qy, qz) || 1;
      pa[i * 3] = px;
      pa[i * 3 + 1] = py;
      pa[i * 3 + 2] = pz;
      na[i * 3] = qx / l;
      na[i * 3 + 1] = qy / l;
      na[i * 3 + 2] = qz / l;
    }
    this.poseBelt(pa, na, this.mats[6], len / TORSO_H, pel);
    P.needsUpdate = true;
    N.needsUpdate = true;
  }

  /**
   * The seatbelt: from the pillar behind the right shoulder, over the shoulder (in from the arm's
   * joint, clear of the sleeve), down across the chest to the buckle by the left hip; then the lap
   * strap from the buckle across the hips to the anchor by the door. On the torso's surface, a
   * little proud of it.
   */
  private poseBelt(pa: Float32Array, na: Float32Array, T: THREE.Matrix4, sx: number, pel: THREE.Vector3): void {
    const HALF = BELT_N / 2;
    const tb = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(T);
    const tn = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).transformDirection(T);
    const pts: THREE.Vector3[] = [];
    const nrm: THREE.Vector3[] = [];
    // Shoulder strap: from behind the shoulder (the pillar's guide, fixed to the car) over the shoulder top.
    // (Bind z runs to the child's left here: the torso's frame has x up the spine, y forward.)
    const anchor = new THREE.Vector3(-0.98, 1.22, 0.79);
    const over = tb(TORSO_H + 0.008, -0.01, -0.075);
    for (let i = 0; i < 3; i++) {
      const k = i / 3;
      pts.push(anchor.clone().lerp(over, 0.55 + 0.45 * k));
      nrm.push(tn(1, -0.4, 0.2).normalize());
    }
    // Down the chest: from the shoulder's front to the left hip, on the shirt.
    const n2 = HALF - 3;
    for (let i = 0; i < n2; i++) {
      const k = i / (n2 - 1);
      const x = TORSO_H - 0.03 - k * (TORSO_H - 0.03 + 0.005);
      const z = -0.07 + k * 0.19;
      const y = torsoFront(x, z) + 0.006;
      pts.push(tb(x, y, z));
      // (Outward from the surface: mostly the chest's front.)
      nrm.push(tn(0.1, 1, z * 2.5).normalize());
    }
    // Lap strap: from the buckle across over the thighs to the anchor by the door.
    const buckle = tb(-0.005, torsoFront(0, 0.12) + 0.006, 0.12);
    const right = new THREE.Vector3(pel.x - 0.08, pel.y - 0.04, 0.8);
    for (let i = 0; i < HALF; i++) {
      const k = i / (HALF - 1);
      const p = buckle.clone().lerp(right, k);
      // (Lifted over the thighs where they leave the hips.)
      p.y += Math.sin(Math.min(1, k * 1.25) * Math.PI) * 0.05 + 0.03 * (1 - k);
      p.x += 0.05 * Math.sin(k * Math.PI);
      pts.push(p);
      nrm.push(new THREE.Vector3(0.45, 1, 0).normalize());
    }
    void sx;
    const hw = 0.023;
    for (let i = 0; i < BELT_N; i++) {
      const p = pts[i];
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(BELT_N - 1, i + 1)];
      const tng = b.clone().sub(a);
      if (i === HALF - 1) tng.copy(p).sub(a);
      if (i === HALF) tng.copy(b).sub(p);
      tng.normalize();
      const n = nrm[i];
      const wv = new THREE.Vector3().crossVectors(n, tng).normalize();
      const nn = new THREE.Vector3().crossVectors(tng, wv).normalize();
      const j = (this.beltStart + i * 2) * 3;
      for (let s = 0; s < 2; s++) {
        const q = p.clone().addScaledVector(wv, s ? hw : -hw);
        pa[j + s * 3] = q.x;
        pa[j + s * 3 + 1] = q.y;
        pa[j + s * 3 + 2] = q.z;
        na[j + s * 3] = nn.x;
        na[j + s * 3 + 1] = nn.y;
        na[j + s * 3 + 2] = nn.z;
      }
    }
    // The latch plate in the buckle at the left hip, turned with the lap strap.
    const d = pts[HALF + 1].clone().sub(pts[HALF]).normalize();
    const up = new THREE.Vector3(0.45, 1, 0).normalize();
    const side = new THREE.Vector3().crossVectors(up, d).normalize();
    const m = new THREE.Matrix4().makeBasis(d, side, up).setPosition(buckle.clone().addScaledVector(d, -0.01));
    const Bd = this.bind;
    for (let i = 0; i < this.buckleN; i++) {
      const k = this.buckleStart + i;
      const v = new THREE.Vector3(Bd.pos[k * 3], Bd.pos[k * 3 + 1], Bd.pos[k * 3 + 2]).applyMatrix4(m);
      const n = new THREE.Vector3(Bd.nrm[k * 3], Bd.nrm[k * 3 + 1], Bd.nrm[k * 3 + 2]).transformDirection(m);
      pa[k * 3] = v.x;
      pa[k * 3 + 1] = v.y;
      pa[k * 3 + 2] = v.z;
      na[k * 3] = n.x;
      na[k * 3 + 1] = n.y;
      na[k * 3 + 2] = n.z;
    }
  }
}
