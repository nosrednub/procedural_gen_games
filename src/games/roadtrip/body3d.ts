// The rest of the child, below the view: the legs on the seat, the torso, and the seatbelt across it.
// Seen only at times: when the head glances down at the lap (head.ts look), slumps back bored, or
// leans far; mostly it sits just out of the frame. Drawn in the arm's pass (hand3d.ts), lit as the
// arm is (the sun through the windows, the sky, the dash and the tablet at night), in the arm's
// clothes: the T-shirt's colour on the torso, shorts, socks and trainers.
//
// The legs move with the mood (head.ts BODY_NOW, on the head's own phases, so each kick is the jolt
// the head feels): excited, they kick and bounce at the heels; bored, they swing, one then the other,
// kicking the seat in front; sleepy, the knees come up and they go still; calm, they shift now and
// then. The hips stay on the seat (sliding forward only for a long reach); the chest hangs below the
// head, turned and tilted toward the right shoulder, and the right shoulder is the arm's own (hand3d.ts
// S): the sleeve always comes out of the ball of the shoulder, one T-shirt from the sleeve to the chest.
//
// All of it is one small mesh posed on the CPU each frame (a few thousand vertices: linear blend
// skinning of the legs' rings; the tummy stretching from the hips to the chest, which keeps its shape,
// the shoulder girdle carrying the ball of the shoulder the last few centimetres to the arm's; the belt
// a ribbon laid over the chest).
import * as THREE from 'three';
import { WINDOW_SUN_GLSL } from './hand3d-mat';
import { BODY_NOW } from './head';
import { CHILD } from './child-body';

type V3 = [number, number, number];
const DEG = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---- The body (car space, m: x forward, y up, z right). Its proportions are child-body.ts's, the arm's too. ----
/** The hip joints on the rear seat (right, left), and the seat's top under them. */
export const HIPS: V3[] = CHILD.hips;
/** Thigh (hip to knee) and shin (knee to ankle) (child-body.ts). */
const L1 = CHILD.thigh;
const L2 = CHILD.shin;
/** The shorts' hem down the thigh from the hip (m; lower behind by HEM_DROP), and the sock's top down the leg. */
const HEM0 = 0.232;
const HEM_DROP = 0.02;
const CUFF = L1 + 0.258;
/** The T-shirt's hem up the torso from the hips (m): below it, the shorts' waist. */
const WAIST = 0.025;
/** Where the neck comes out of the T-shirt's collar, at the top of the torso (bind x). */
const NECK_X = 0.399;

// Materials (aMat.x): what each vertex is. (Numbered so that what meets in one triangle is next in the
// count: shorts, skin, sock down the leg; the toe's rubber, the upper, the heel's trim round the shoe. The
// number is blended across a triangle, so between shorts and skin numbered 2 and 0 a band of 1, the
// T-shirt, ran round the hem, and between the sock and the skin bands of the T-shirt and the shorts.)
const M_SHORTS = 0;
const M_SKIN = 1;
const M_SOCK = 2;
const M_SOLE = 3;
const M_SHOE = 4;
const M_TRIM = 5;
const M_SHIRT = 6;
const M_BELT = 7;
const M_METAL = 8;
// Parts (aBind.w): what the bind-space coordinates are for (the shader's folds and creases).
const P_LEG = 0;
const P_TORSO = 1;
const P_SHOE = 2;
const P_OTHER = 3;

/** Shorts that go with each T-shirt colour (hand3d.ts SLEEVE): denim, khaki, navy, grey. */
const SHORTS = [0x6b7f96, 0x9a8a68, 0x3e4a62, 0x77746e, 0x4a5a78];
const SHOES = [0x3a4a6a, 0xc0463a, 0x2a2a2e, 0x5a8a6a, 0xd8d4cc];
/** The shoes' straps and heel tab: a colour that goes with each. */
const TRIMS = [0xe8e2d4, 0xf0e6d0, 0xd84a3a, 0xf2ecd8, 0x3a5a8a];

const VERT = /* glsl */ `
  in vec2 aMat;
  in vec4 aBind;
  out vec3 vPos;
  out vec3 vN;
  out vec2 vMat;
  out vec4 vBind;
  void main() {
    vPos = position;
    vN = normal;
    vMat = aMat;
    vBind = aBind;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const FRAG = /* glsl */ `
  precision highp float;
  in vec3 vPos;
  in vec3 vN;
  in vec2 vMat;
  in vec4 vBind;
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
  uniform vec3 uTrim;
  uniform vec4 uWinX;
  uniform vec4 uWinY;
  uniform float uWinZ;
  uniform float uGlow;
  uniform float uTab;
  uniform vec3 uTabPos;
  uniform float uDim;
  uniform float uNight;
  // How far the child is bent forward (0 upright .. 1): the T-shirt bunches over the belly.
  uniform float uBend;
  // A tunnel's lamps passing (compose.ts tunC): their light through the windows.
  uniform vec3 uTun;
  const float PI = 3.14159265;
  const float KNEE = ${L1.toFixed(3)};
  const float ANKLE = ${(L1 + L2).toFixed(3)};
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
    if (dot(N, V) < 0.0 && vMat.x > ${M_BELT - 0.5} && vMat.x < ${M_BELT + 0.5}) N = -N;
    vec3 L = normalize(uSunDir);
    int id = int(vMat.x + 0.5);
    int part = int(vBind.w + 0.5);
    vec3 b = vBind.xyz;
    float ao = vMat.y;
    // (Where the T-shirt's hem lies over the shorts, and the collar: to the pixel, from the bind-space point,
    // so each is one clean line, not the mesh's rings. Down the leg, the rings carry the shorts' hem and the
    // sock's top.)
    float waistUnder = 1.0;
    float collar = 0.0;
    if (part == ${P_TORSO}) {
      float at = atan(b.z, b.y - 0.01);
      // The T-shirt's collar, ribbed, round the base of the neck (the neck itself is never in the picture: the
      // chest hangs below and behind the eye).
      if (b.x > ${(NECK_X - 0.009).toFixed(4)}) collar = 1.0;
      float wx = ${WAIST.toFixed(4)} + 0.006 * sin(at * 3.0 + 0.7);
      if (b.x < wx) {
        id = ${M_SHORTS};
        // (In the T-shirt's shade just under its hem.)
        waistUnder = mix(0.62, 1.0, smoothstep(0.0, 0.018, wx - b.x));
      }
    }
    // How big a pixel is here (m): fine detail fades where it can't be held.
    float px = length(fwidth(vPos));
    float fine = 1.0 - smoothstep(0.0008, 0.002, px);
    // ---- Relief, in bind space so it rides the pose: folds and creases, bumped through the screen's derivatives ----
    float h = 0.0;
    if (id == ${M_SHIRT}) {
      // Bent forward, the T-shirt bunches over the belly in soft rolls across it; the arm's pull and
      // the belt drag a few long diagonal folds down from the right shoulder; the knit's fine grain.
      float front = smoothstep(-0.01, 0.04, b.y);
      float roll = pow(0.5 + 0.5 * sin(b.x * 58.0 + sin(b.z * 22.0) * 1.4), 2.0) * (1.0 - smoothstep(0.14, 0.27, b.x)) * smoothstep(-0.02, 0.03, b.x);
      float drag = pow(0.5 + 0.5 * sin((b.x * 0.9 - b.z * 1.1) * 52.0), 2.0) * smoothstep(0.2, 0.38, b.x) * smoothstep(0.02, -0.1, b.z);
      h = roll * front * (0.35 + 0.9 * uBend) + drag * 0.5 + (vnoise(b * 700.0) - 0.5) * 0.015 * fine;
    } else if (id == ${M_SHORTS}) {
      // Folds hanging from the hem and gathered at the hip.
      float a = atan(b.z, b.y);
      float hang = pow(0.5 + 0.5 * sin(a * 6.0 + b.x * 30.0 + 1.3), 2.0) * smoothstep(0.08, 0.22, b.x);
      float hip = pow(0.5 + 0.5 * sin(a * 9.0 - b.x * 60.0), 3.0) * (1.0 - smoothstep(-0.04, 0.06, b.x));
      // (Denim's twill.)
      float tw = fract((b.x * 0.7 + a * 0.012) * 1300.0);
      h = hang * 0.9 + hip * 0.5 + (smoothstep(0.35, 0.65, tw) - 0.5) * 0.08 * fine;
    } else if (id == ${M_SKIN} && part == ${P_LEG}) {
      // A child's skin: barely any pores; a soft crease behind the knee.
      float back = smoothstep(0.2, -0.6, b.y / max(0.02, length(b.yz)));
      h = (vnoise(b * 1600.0) - 0.5) * 0.15 * fine - exp(-pow((b.x - KNEE) / 0.012, 2.0)) * back * 0.8;
    } else if (id == ${M_SOCK}) {
      // The rib knit running down the sock.
      float a = atan(b.z, b.y);
      h = (0.5 + 0.5 * sin(a * 40.0)) * 0.3 * fine;
    } else if (id == ${M_SOLE}) {
      // The tread's grooves round the side of the sole.
      h = step(0.6, fract(b.y * 120.0)) * 0.3 * step(0.07, b.x) - step(0.074, b.x) * 0.0;
    }
    {
      vec3 dpx = dFdx(vPos), dpy = dFdy(vPos);
      float hb = h * (id == ${M_SHIRT} ? 0.0035 : 0.0022);
      float dhx = dFdx(hb), dhy = dFdy(hb);
      vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
      float det = dot(dpx, r1);
      if (abs(det) > 1e-12) N = normalize(abs(det) * N - sign(det) * (dhx * r1 + dhy * r2));
    }
    float nv0 = dot(N, V);
    if (nv0 < 0.02) N = normalize(N + V * (0.02 - nv0));
    // ---- What it is ----
    float cloth = id == ${M_SKIN} ? 0.0 : 1.0;
    float mott = vnoise(vPos * 240.0) * 0.6 + vnoise(vPos * 800.0) * 0.4;
    vec3 alb = uSkin * (0.95 + 0.08 * mott) * mix(vec3(1.0, 0.97, 0.98), vec3(1.03, 0.96, 0.93), vnoise(vPos * 70.0 + 3.1));
    float rough = 0.5;
    float sheenK = 0.15;
    if (id == ${M_SKIN}) {
      sheenK = 1.0;
      // Knees and shins flushed and a little rougher (a child's knees), the ankle bones too.
      if (part == ${P_LEG}) {
        float fr = smoothstep(0.0, 0.8, b.y / max(0.02, length(b.yz)));
        float flush = exp(-pow((b.x - KNEE - 0.005) / 0.03, 2.0)) * fr + exp(-pow((b.x - ANKLE + 0.01) / 0.015, 2.0)) * 0.5;
        alb = mix(alb, alb * vec3(1.02, 0.8, 0.78), clamp(flush, 0.0, 1.0) * 0.5);
      }
    }
    if (id == ${M_SHIRT}) {
      alb = uCloth * (0.9 + 0.15 * vnoise(vPos * 1400.0)) * (1.0 - 0.18 * clamp(h, 0.0, 1.5) * 0.4);
      // (The collar's rib knit, a shade darker, and its stitched edge.)
      if (collar > 0.5) alb *= 0.82 + 0.1 * smoothstep(0.3, 0.7, fract(atan(b.z, b.y - 0.01) * 40.0 / 6.2832));
    }
    else if (id == ${M_SHORTS}) alb = uShorts * (0.88 + 0.1 * vnoise(vPos * 600.0)) * (1.0 - 0.12 * h) * waistUnder;
    else if (id == ${M_SOCK}) alb = vec3(0.86, 0.85, 0.82) * (0.92 + 0.1 * vnoise(vPos * 1200.0));
    else if (id == ${M_SHOE}) { alb = uShoe * (0.92 + 0.08 * vnoise(vPos * 500.0)); rough = 0.5; sheenK = 0.6; }
    else if (id == ${M_SOLE}) { alb = vec3(0.86, 0.85, 0.81) * (1.0 - 0.25 * h); rough = 0.7; sheenK = 0.3; }
    else if (id == ${M_TRIM}) { alb = uTrim * (0.9 + 0.12 * vnoise(vPos * 2500.0)); rough = 0.8; }
    else if (id == ${M_BELT}) {
      // (The webbing's weave: fine ribs along it, a stitched edge.)
      alb = vec3(0.075, 0.07, 0.068) * (0.85 + 0.3 * vnoise(vPos * 2600.0));
      rough = 0.65;
    } else if (id == ${M_METAL}) { alb = vec3(0.32, 0.31, 0.3); rough = 0.3; sheenK = 1.0; }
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
    light += vec3(1.0, 0.62, 0.32) * uGlow * 0.07 * max(0.0, dot(N, normalize(vec3(1.0, -0.2, -0.55))) * 0.6 + 0.4) * ao;
    // A tunnel's lamps, sweeping in through the side window.
    light += uTun * 0.5 * max(0.0, N.z * 0.6 + N.y * 0.3 + 0.3) * smoothstep(0.35, 0.85, vPos.y);
    vec3 col = alb * light / PI;
    // Sheen (skin's oil, the shoes' leather, the buckle), and the sky in the rims, coloured by what it lies on.
    vec3 H = normalize(L + V);
    float NH = max(dot(N, H), 0.0);
    float NV = max(dot(N, V), 1e-3);
    float a = rough * rough;
    float a2 = a * a;
    float dd = NH * NH * (a2 - 1.0) + 1.0;
    float D = a2 / (PI * dd * dd);
    float F = 0.028 + 0.972 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    col += uSunCol * sunIn * max(NL, 0.0) * D * F * 0.25 * sheenK;
    col += uAmb * mix(alb * 1.6, vec3(0.6), 0.25) * pow(1.0 - NV, 3.0) * 0.1 * ao;
    // (Skin: the warm band along the shadow line, light through the thin edges.)
    float term = smoothstep(-0.38, 0.02, NL) * (1.0 - smoothstep(0.02, 0.5, NL));
    col += uSunCol * sunIn * vec3(0.5, 0.12, 0.05) * term * 0.55 * (1.0 - cloth) * alb / PI;
    col *= uDim;
    outA = vec4(0.0);
    outB = vec4(col, 1.0);
    outC = vec4(0.0);
  }`;

// ---- Building: surfaces swept along an axis, in bind space ----
interface Bind {
  pos: number[];
  /** Bind-space coordinates and part, for the shader (folds, creases): x, y, z, part. */
  bnd: number[];
  /** Two bones and the second's weight. */
  b0: number[];
  b1: number[];
  w1: number[];
  mat: number[];
  idx: number[];
  nrm: number[];
}
const newBind = (): Bind => ({ pos: [], bnd: [], nrm: [], b0: [], b1: [], w1: [], mat: [], idx: [] });

/**
 * A surface swept along an axis u (rings round it, `seg` a ring): `ring(u, a)` gives the ring's
 * point at angle a (a = 0 toward +v, π/2 toward +w), `what(u, a, p)` its material, occlusion and
 * bones; `place(u, v, w)` puts it in the part's bind space. Normals come later, from the whole mesh.
 */
function sweep(
  B: Bind,
  us: number[],
  seg: number,
  ring: (u: number, a: number) => [number, number],
  what: (u: number, a: number) => { m: number; ao: number; b0: number; b1: number; w: number },
  place: (u: number, v: number, w: number, a: number) => V3,
  part: number,
  caps: [boolean, boolean],
): void {
  const base = B.pos.length / 3;
  const idx0 = B.idx.length;
  for (const u of us)
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const [v, w] = ring(u, a);
      const p = place(u, v, w, a);
      B.pos.push(p[0], p[1], p[2]);
      B.bnd.push(p[0], p[1], p[2], part);
      B.nrm.push(0, 0, 0);
      const q = what(u, a);
      B.b0.push(q.b0);
      B.b1.push(q.b1);
      B.w1.push(q.w);
      B.mat.push(q.m, q.ao);
    }
  for (let r = 0; r < us.length - 1; r++)
    for (let i = 0; i < seg; i++) {
      const a = base + r * seg + i;
      const b = base + r * seg + ((i + 1) % seg);
      B.idx.push(a, a + seg, b, b, a + seg, b + seg);
    }
  // (Facing out: check one face against the ring's centre, and turn them all if it faces in.)
  const P = (k: number) => new THREE.Vector3(B.pos[k * 3], B.pos[k * 3 + 1], B.pos[k * 3 + 2]);
  {
    const r0 = Math.floor(us.length / 2);
    const ka = base + r0 * seg;
    const n = new THREE.Vector3().crossVectors(P(ka + seg).sub(P(ka)), P(ka + 1).sub(P(ka)));
    const c = new THREE.Vector3();
    for (let i = 0; i < seg; i++) c.add(P(ka + i));
    c.multiplyScalar(1 / seg);
    if (n.dot(P(ka).sub(c)) < 0)
      for (let k = idx0; k < B.idx.length; k += 3) {
        const t = B.idx[k + 1];
        B.idx[k + 1] = B.idx[k + 2];
        B.idx[k + 2] = t;
      }
  }
  const cap = (r: number, dir: number) => {
    // (A small dome: the ring's centre, pushed out a little.)
    let cv = 0;
    let cw = 0;
    for (let i = 0; i < seg; i++) {
      const [v, w] = ring(us[r], (i / seg) * Math.PI * 2);
      cv += v / seg;
      cw += w / seg;
    }
    const step = Math.abs(us[Math.min(us.length - 1, r + 1)] - us[Math.max(0, r - 1)]) * 0.5 || 0.01;
    const p = place(us[r] + dir * step * 0.8, cv, cw, 0);
    const ci = B.pos.length / 3;
    B.pos.push(p[0], p[1], p[2]);
    B.bnd.push(p[0], p[1], p[2], part);
    B.nrm.push(0, 0, 0);
    const q = what(us[r], 0);
    B.b0.push(q.b0);
    B.b1.push(q.b1);
    B.w1.push(q.w);
    B.mat.push(q.m, q.ao);
    // (Facing out, away from the ring: each cap checked on its own.)
    const k0 = B.idx.length;
    for (let i = 0; i < seg; i++) {
      const a = base + r * seg + i;
      const b = base + r * seg + ((i + 1) % seg);
      B.idx.push(ci, a, b);
    }
    const c = new THREE.Vector3();
    for (let i = 0; i < seg; i++) c.add(P(base + r * seg + i));
    c.multiplyScalar(1 / seg);
    const out = P(ci).sub(c);
    let face = 0;
    for (let k = k0; k < B.idx.length; k += 3) {
      const a = P(B.idx[k]);
      face += new THREE.Vector3().crossVectors(P(B.idx[k + 1]).sub(a), P(B.idx[k + 2]).sub(a)).dot(out);
    }
    if (face < 0)
      for (let k = k0; k < B.idx.length; k += 3) {
        const t = B.idx[k + 1];
        B.idx[k + 1] = B.idx[k + 2];
        B.idx[k + 2] = t;
      }
  };
  if (caps[0]) cap(0, -1);
  if (caps[1]) cap(us.length - 1, 1);
}

/** Piecewise-linear lookup in [x, ...values] rows. */
function lerpRows(rows: number[][], x: number): number[] {
  if (x <= rows[0][0]) return rows[0].slice(1);
  for (let i = 1; i < rows.length; i++)
    if (x <= rows[i][0]) {
      const t = (x - rows[i - 1][0]) / (rows[i][0] - rows[i - 1][0]);
      const s = t * t * (3 - 2 * t);
      return rows[i].slice(1).map((v, k) => rows[i - 1][k + 1] + (v - rows[i - 1][k + 1]) * s);
    }
  return rows[rows.length - 1].slice(1);
}
const range = (a: number, b: number, step: number) => Array.from({ length: Math.round((b - a) / step) + 1 }, (_, i) => a + i * step);
/** A gaussian bump. */
const bump = (d: number, w: number) => Math.exp(-(d * d) / (w * w));
/** Angle difference, wrapped. */
const adiff = (a: number, b: number) => {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

/**
 * One leg, in bind space: straight along +x from the hip joint (0) through the knee (L1) to the
 * ankle (L1 + L2); the front of the leg (the kneecap, the shin) +y, +z its right side; bones 0 thigh,
 * 1 shin, 2 foot. A child's leg: a soft round thigh, a small kneecap standing proud, the shin's
 * ridge down the front, the calf full behind and a little inside, the ankle bones each side. Shorts
 * to above the knee, their hem rolled and hanging lower behind, folds falling from it; a sock with a
 * folded cuff; a trainer with a rubber sole and toe cap, two straps and a heel tab.
 */
function legBind(B: Bind, bone0: number, inner: number): void {
  const K = L1;
  const A = L1 + L2;
  // [x, half depth (front/back), half width]
  const base: number[][] = [
    [-0.08, 0.055, 0.066],
    [-0.04, 0.068, 0.078],
    [0.02, 0.07, 0.078],
    [0.12, 0.064, 0.07],
    [0.22, 0.056, 0.06],
    [0.3, 0.049, 0.051],
    [K - 0.02, 0.044, 0.047],
    [K + 0.02, 0.042, 0.045],
    [K + 0.06, 0.04, 0.041],
    [K + 0.13, 0.039, 0.038],
    [K + 0.2, 0.031, 0.031],
    [K + 0.27, 0.025, 0.026],
    [A, 0.026, 0.028],
    [A + 0.02, 0.027, 0.028],
  ];
  const hem = (a: number) => HEM0 + HEM_DROP * (1 - Math.cos(a)) * 0.5;
  const cuff = CUFF;
  // (The rings near the hem follow it round the leg, lower behind: the shorts end on one ring, HEM_U, so
  // their edge is one clean line, not a step at each ring the hem crosses. u is the ring, x where it is.)
  const HEM_U = HEM0 + HEM_DROP / 2;
  const at = (u: number, a: number) => u + (hem(a) - HEM_U) * (1 - smooth(0.012, 0.03, Math.abs(u - HEM_U)));
  const ring = (u: number, a: number): [number, number] => {
    const x = at(u, a);
    const [ry, rz] = lerpRows(base, x);
    const c = Math.cos(a);
    const s = Math.sin(a);
    let r = 1;
    const r0 = Math.hypot(ry * c, rz * s);
    let add = 0;
    // The kneecap, the shin's ridge, the calf (fuller on the inner side), the ankle bones.
    add += 0.009 * bump(x - (K + 0.004), 0.022) * bump(adiff(a, 0), 0.55);
    add += 0.004 * bump(x - (K + 0.03), 0.012) * bump(Math.abs(adiff(a, 0)) - 0.9, 0.35);
    add += 0.0035 * smooth(K + 0.05, K + 0.09, x) * (1 - smooth(A - 0.09, A - 0.04, x)) * bump(adiff(a, 0), 0.3);
    add += 0.011 * bump(x - (K + 0.1), 0.055) * bump(adiff(a, Math.PI + 0.35 * inner), 0.95);
    add += 0.006 * bump(x - (A - 0.008), 0.014) * (bump(adiff(a, Math.PI / 2), 0.4) + bump(adiff(a, -Math.PI / 2), 0.4));
    // (The thigh a little flattened underneath, where it rests on the seat.)
    add -= 0.008 * (1 - smooth(0.2, 0.3, x)) * bump(adiff(a, Math.PI), 0.7);
    // The shorts: a cloth's thickness over the leg, a rolled hem, folds.
    if (u < HEM_U) {
      add += 0.007 + 0.003 * bump(u - (HEM_U - 0.004), 0.004);
      add += 0.0035 * Math.sin(a * 6 + x * 30 + 1.3) * smooth(0.08, 0.22, x);
      // (Wider toward the hem: shorts stand off a child's thigh.)
      add += 0.012 * smooth(0.1, HEM_U, u);
    }
    // The sock: a little thicker, its cuff folded over.
    if (x > cuff) add += 0.0025 + 0.003 * bump(x - (cuff + 0.008), 0.008);
    r = (r0 + add) / r0;
    return [ry * c * r, rz * s * r];
  };
  const what = (u: number, a: number) => {
    const x = at(u, a);
    // (The hem's edge, turning in to the leg, is the shorts' too.)
    const m = u < HEM_U + 0.0009 ? M_SHORTS : x > cuff ? M_SOCK : M_SKIN;
    // Occlusion: under the hem, behind the knee, at the sock's cuff, up at the hip.
    let ao = 0.95 - 0.35 * (1 - smooth(-0.08, 0.02, x));
    if (m === M_SKIN) ao -= 0.3 * bump(u - HEM_U, 0.012);
    ao -= 0.25 * bump(x - K, 0.02) * bump(adiff(a, Math.PI), 0.8);
    if (m === M_SOCK) ao -= 0.25 * bump(x - (A + 0.01), 0.012);
    const foot = smooth(A - 0.012, A + 0.012, x);
    if (foot > 0) return { m, ao, b0: bone0 + 1, b1: bone0 + 2, w: foot };
    return { m, ao, b0: bone0, b1: bone0 + 1, w: x < K + 0.1 ? smooth(K - 0.05, K + 0.045, x) : 1 };
  };
  // (Close together at the hem: its roll, and its edge between two rings a millimetre apart.)
  const hemRings = [-0.028, -0.022, -0.016, -0.011, -0.007, -0.0035, -0.0006, 0.0006, 0.0012, 0.004, 0.009, 0.015, 0.022, 0.03].map((d) => HEM_U + d);
  const xs = [...range(-0.08, 0.2, 0.028), ...hemRings, ...range(0.285, K + 0.25, 0.017), ...range(K + 0.255, A + 0.02, 0.007)];
  sweep(B, xs, 22, ring, what, (u, v, w, a) => [at(u, a), v, w], P_LEG, [true, false]);
  shoeBind(B, bone0 + 2, A);
}

/**
 * The trainer, in the foot's frame (the ankle at the origin, +x down the leg, +y toward the toes, +z
 * the leg's right): the upper swept from the heel to the toe, a rubber sole under it wrapping up at
 * the toe into a cap and round the heel, two straps across the instep, a tab at the heel.
 */
function shoeBind(B: Bind, bone: number, A: number): void {
  // [y, top (x of the upper's top), bottom (x), half width, centre z]
  const prof: number[][] = [
    [-0.058, 0.0, 0.066, 0.024, 0.0],
    [-0.052, -0.016, 0.068, 0.032, 0.0],
    [-0.035, -0.022, 0.068, 0.036, 0.0],
    [-0.01, -0.012, 0.068, 0.037, 0.0],
    [0.02, 0.006, 0.068, 0.039, 0.002],
    [0.06, 0.022, 0.068, 0.042, 0.004],
    [0.1, 0.034, 0.068, 0.043, 0.005],
    [0.13, 0.04, 0.068, 0.041, 0.005],
    [0.155, 0.046, 0.068, 0.034, 0.004],
    [0.172, 0.052, 0.066, 0.022, 0.003],
    [0.18, 0.056, 0.064, 0.01, 0.002],
  ];
  const at = (y: number) => lerpRows(prof, y);
  // A rounded box section: flatter sides and bottom than an ellipse.
  const sec = (a: number, top: number, bot: number, hw: number, cz: number, e = 0.55): [number, number] => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const cx = (top + bot) / 2;
    const rx = (bot - top) / 2;
    return [cx + rx * Math.sign(c) * Math.abs(c) ** e, cz + hw * Math.sign(s) * Math.abs(s) ** e];
  };
  const place = (u: number, v: number, w: number): V3 => [A + v, u, w];
  const ys = range(-0.058, 0.18, 0.009);
  // The upper. (Ring angle 0 toward +x: down, the sole's side; π up toward the laces.)
  sweep(
    B,
    ys,
    18,
    (y, a) => {
      const [top, , hw, cz] = at(y);
      return sec(a, top, 0.066, hw, cz);
    },
    (y, a) => {
      // The toe cap: rubber over the front of the toe; the heel's counter a little darker (trim).
      const toe = y > 0.13 && Math.cos(a) > -0.5;
      const heel = y < -0.03 && Math.cos(a) > -0.7;
      return { m: toe ? M_SOLE : heel ? M_TRIM : M_SHOE, ao: 0.95, b0: bone, b1: bone, w: 0 };
    },
    place,
    P_SHOE,
    [true, true],
  );
  // The sole: wider than the upper, flat underneath, its edge rising round the toe and the heel.
  sweep(
    B,
    range(-0.062, 0.186, 0.0093),
    18,
    (y, a) => {
      const yy = clamp(y, -0.058, 0.18);
      const [, , hw, cz] = at(yy);
      const rise = 0.012 * smooth(0.12, 0.186, y) + 0.008 * (1 - smooth(-0.062, -0.04, y));
      const end = y > 0.18 || y < -0.058 ? 0.6 : 1;
      return sec(a, 0.052 - rise, 0.082, (hw + 0.004) * end, cz, 0.35);
    },
    () => ({ m: M_SOLE, ao: 0.85, b0: bone, b1: bone, w: 0 }),
    place,
    P_SHOE,
    [true, true],
  );
  // Two straps across the instep, and the tab at the heel.
  const strap = (y0: number, wy: number) => {
    sweep(
      B,
      [y0, y0 + wy * 0.25, y0 + wy * 0.75, y0 + wy],
      20,
      (y, a) => {
        const [top, , hw, cz] = at(y);
        // (Over the top half of the upper only: the ring squashed onto it.)
        const [v, w] = sec(a, top - 0.004, 0.05, hw + 0.003, cz);
        return [Math.min(v, 0.05), w];
      },
      () => ({ m: M_TRIM, ao: 0.9, b0: bone, b1: bone, w: 0 }),
      place,
      P_SHOE,
      [true, true],
    );
  };
  strap(0.03, 0.02);
  strap(0.075, 0.02);
  sweep(
    B,
    [-0.068, -0.062, -0.058],
    12,
    (y, a) => [-0.012 + 0.016 * Math.cos(a), 0.006 * Math.sin(a)],
    () => ({ m: M_TRIM, ao: 0.9, b0: bone, b1: bone, w: 0 }),
    place,
    P_SHOE,
    [true, true],
  );
}

/** The torso in bind space: from the hips (0) up the spine (+x) to the line of the shoulders (TORSO_H), the chest +y, the left side +z. */
const TORSO_H = 0.37;
/**
 * The right shoulder joint in the torso's bind space (m): high on the chest's side, half the shoulders' width
 * out (child-body.ts). The pose puts it exactly where the arm's own root is (hand3d.ts S), so the sleeve
 * always comes out of the shoulder. The left one mirrors it.
 */
const SH_X = 0.339; // (An 8-year-old's hip joints to shoulder joints: about 0.34 m.)
const SH_Y = 0.012;
const SH_Z = CHILD.chestFromShoulder[2];
/**
 * The ball of the shoulder (the deltoid under the T-shirt) round each joint: a little bigger than the
 * sleeve's own domed end (hand3d-mesh.ts, 0.039 m about the joint), so the sleeve comes out of it however the
 * arm is turned, and the end of the sleeve is never seen.
 */
const DELT_R = 0.049;
/**
 * Below CHEST_B0 the tummy stretches or squashes with the pose, above CHEST_B1 the chest and the shoulders keep
 * their shape (between, the waist bends from the one to the other); CHEST_X is where the tummy's bone ends.
 */
const CHEST_X = 0.23;
const CHEST_B0 = 0.15;
const CHEST_B1 = 0.285;
/** How far the tummy stretches before the hips slide forward on the seat, and the most they slide (m). */
const STRETCH_MAX = 1.3;
const SCOOT_MAX = 0.14;
/** The chest's up, from the spine's lean (0) to straight up (1): the child sits up in the chest, the tummy rounding. */
const CHEST_UPRIGHT = 0.5;
/** The most the line of the shoulders tilts (the right shoulder raised or dropped) and turns from square to the car (radians). */
const TILT_MAX = 0.3;
const TURN_MAX = 0.6;
/** The shoulder girdle's reach: all of the shoulder's ball moves with the joint, nothing past GIRDLE_OUT from it (bind space, m). */
/** The most the girdle carries the shoulder (m): further, the chest itself goes after it. */
const GIRDLE_MAX = 0.06;
const GIRDLE_IN = DELT_R + 0.004;
const GIRDLE_OUT = DELT_R + 0.075;
/** How much of the girdle's move a bind-space point of the torso takes. */
function girdleW(x: number, y: number, z: number): number {
  // (hypot3: called for the belt's points every frame, and the engine's own hypot makes a little garbage.)
  const d = hypot3(x - SH_X, y - SH_Y, z - SH_Z);
  return 1 - smooth(GIRDLE_IN, GIRDLE_OUT, d);
}
// [x, depth front, depth back, half width]
// (A child's shape: the tummy rounder than the chest, the chest sloping back to the collarbones; the tops of
// the shoulders sloping in to the neck's base, where the T-shirt's collar is.)
const TORSO_ROWS: number[][] = [
  [-0.06, 0.058, 0.062, 0.122],
  [-0.02, 0.066, 0.068, 0.13],
  [0.04, 0.07, 0.066, 0.126],
  [0.1, 0.072, 0.062, 0.117],
  [0.17, 0.069, 0.063, 0.117],
  [0.24, 0.063, 0.065, 0.124],
  [0.29, 0.056, 0.064, 0.13],
  [0.33, 0.049, 0.059, 0.13],
  [0.36, 0.042, 0.052, 0.124],
  [0.38, 0.036, 0.045, 0.112],
  [0.395, 0.032, 0.038, 0.075],
  [0.405, 0.03, 0.034, 0.046],
];
const TORSO_BOT = TORSO_ROWS[0][0];
const TORSO_TOP = TORSO_ROWS[TORSO_ROWS.length - 1][0];
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
/**
 * The torso's surface as a field (bind space, m; < 0 inside): the trunk's rounded-square section about the
 * spine (its middle a centimetre forward), with the two shoulders' balls blended in smoothly (the slope of the
 * shoulders up to the neck, the armpit's crease below).
 */
function torsoField(x: number, y: number, z: number): number {
  const [df, db, hw] = lerpRows(TORSO_ROWS, clamp(x, TORSO_BOT, TORSO_TOP));
  const yy = y - 0.01;
  const rho = Math.hypot(yy, z);
  let trunk = rho;
  if (rho > 1e-9) {
    const c = yy / rho;
    const s = z / rho;
    // (Squarer than an ellipse toward the shoulders: |y/a|^p + |z/b|^p = 1.)
    const p = 2 / (0.85 - 0.2 * smooth(0.22, 0.34, x));
    const r = (Math.abs(c / (c > 0 ? df : db)) ** p + Math.abs(s / hw) ** p) ** (-1 / p);
    trunk = rho - r;
  }
  // (Past the ends, the field rises: the caps close it.)
  trunk = Math.max(trunk, TORSO_BOT - 0.01 - x, x - TORSO_TOP - 0.01);
  const dr = Math.hypot(x - SH_X, y - SH_Y, z - SH_Z) - DELT_R;
  const dl = Math.hypot(x - SH_X, y - SH_Y, z + SH_Z) - DELT_R;
  return smin(smin(trunk, dr, 0.026), dl, 0.026);
}
/** Where a ray out from the spine's middle at height x, angle a (0 front, π/2 left) leaves the torso (its outermost crossing). */
function torsoRay(x: number, a: number): number {
  const c = Math.cos(a);
  const s = Math.sin(a);
  let lo = 0;
  let hi = 0.3;
  for (let t = 0.3; t > 0; t -= 0.002)
    if (torsoField(x, 0.01 + t * c, t * s) < 0) {
      lo = t;
      hi = t + 0.002;
      break;
    }
  for (let i = 0; i < 16; i++) {
    const m = (lo + hi) / 2;
    if (torsoField(x, 0.01 + m * c, m * s) < 0) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
/** The torso's surface along a line from outside inward (bind space): the first point inside, from p + d·0.3 toward p. */
function torsoHit(p: V3, d: V3): V3 {
  let lo = 0.3;
  let hi = 0.3;
  for (let t = 0.3; t > -0.3; t -= 0.002)
    if (torsoField(p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t) < 0) {
      lo = t;
      hi = t + 0.002;
      break;
    }
  for (let i = 0; i < 16; i++) {
    const m = (lo + hi) / 2;
    if (torsoField(p[0] + d[0] * m, p[1] + d[1] * m, p[2] + d[2] * m) < 0) lo = m;
    else hi = m;
  }
  const t = (lo + hi) / 2;
  return [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
}
function torsoBind(B: Bind, lower: number, upper: number): void {
  // (Rings closer together up at the shoulders, and more of each ring's points round the sides, where the
  // shoulders' balls are.)
  const lin = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
  const xs = [...lin(TORSO_BOT, 0.25, 17), ...lin(0.257, TORSO_TOP, 19)];
  sweep(
    B,
    xs,
    48,
    (x, a) => {
      const th = a + 0.2 * Math.sin(2 * a);
      const t = torsoRay(x, th);
      return [0.01 + t * Math.cos(th), t * Math.sin(th)];
    },
    (x) => ({ m: M_SHIRT, ao: 0.55 + 0.4 * smooth(-0.07, 0.05, x), b0: lower, b1: upper, w: smooth(CHEST_B0, CHEST_B1, x) }),
    (u, v, w) => [u, v, w],
    P_TORSO,
    [true, true],
  );
}

/** A slow random walk, eased (calm fidgets). */
const WAN_EVERY_A: [number, number] = [3, 9];
const WAN_EVERY_B: [number, number] = [2, 7];
const WAN_EVERY_C: [number, number] = [5, 14];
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
  /** The torso's lean as the arm's rig has it (hand3d.ts `body`): the head follows it, and moves on its own besides. (The chest hangs below the head as it is, head.ts BODY_NOW.offset, which has this in it.) */
  body: THREE.Vector3;
  /** The eye as it is (car.view, in the car's body): the body is posed only when some of it can be in the picture. */
  view?: THREE.PerspectiveCamera | null;
}

/**
 * Math.hypot(x, y) and Math.hypot(x, y, z) as Chrome's engine works them out (Kahan's sum of the squares, scaled by the
 * largest: the same numbers to the last bit there, checked on millions of values; another browser's hypot may differ in the
 * very last bit, which no one could see), but without the engine's call, which makes a little garbage each time it is
 * made, and the skinning and the arm's solve make it thousands of times a frame.
 */
export function hypot2(x: number, y: number): number {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  let max = 0;
  if (ax > max) max = ax;
  if (ay > max) max = ay;
  if (max === Infinity) return Infinity;
  if (x !== x || y !== y) return NaN;
  if (max === 0) return 0;
  let sum = 0;
  let comp = 0;
  let n = ax / max;
  let summand = n * n - comp;
  let prelim = sum + summand;
  comp = prelim - sum - summand;
  sum = prelim;
  n = ay / max;
  summand = n * n - comp;
  prelim = sum + summand;
  sum = prelim;
  return Math.sqrt(sum) * max;
}
export function hypot3(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  let max = 0;
  if (ax > max) max = ax;
  if (ay > max) max = ay;
  if (az > max) max = az;
  if (max === Infinity) return Infinity;
  if (x !== x || y !== y || z !== z) return NaN;
  if (max === 0) return 0;
  let sum = 0;
  let comp = 0;
  let n = ax / max;
  let summand = n * n - comp;
  let prelim = sum + summand;
  comp = prelim - sum - summand;
  sum = prelim;
  n = ay / max;
  summand = n * n - comp;
  prelim = sum + summand;
  comp = prelim - sum - summand;
  sum = prelim;
  n = az / max;
  summand = n * n - comp;
  prelim = sum + summand;
  sum = prelim;
  return Math.sqrt(sum) * max;
}
/**
 * m.makeBasis(x, y, z), the same numbers: written straight into the matrix, since the engine's version passes sixteen
 * numbers to `set`, and each call of that made a good deal of garbage.
 */
export function basisInto(m: THREE.Matrix4, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3): THREE.Matrix4 {
  const te = m.elements;
  te[0] = x.x;
  te[4] = y.x;
  te[8] = z.x;
  te[12] = 0;
  te[1] = x.y;
  te[5] = y.y;
  te[9] = z.y;
  te[13] = 0;
  te[2] = x.z;
  te[6] = y.z;
  te[10] = z.z;
  te[14] = 0;
  te[3] = 0;
  te[7] = 0;
  te[11] = 0;
  te[15] = 1;
  return m;
}
const BELT_ANCHOR = new THREE.Vector3(-0.98, 1.22, 0.79);
const NB = 8; // bones: 0-2 right leg, 3-5 left leg, 6 the tummy (stretching), 7 the chest and shoulders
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
  /** Each bone's matrix with its bind frame taken off (what the vertices are posed by), and their elements. */
  private skin: THREE.Matrix4[] = Array.from({ length: NB }, () => new THREE.Matrix4());
  private skinE: number[][] = [];
  private bPos!: Float64Array;
  private bNrm!: Float64Array;
  private bB0!: Int8Array;
  private bB1!: Int8Array;
  private bW1!: Float64Array;
  private bWg!: Float64Array;
  // Scratch, so posing the legs, the torso and the belt makes no garbage.
  private lk = new THREE.Vector3();
  private lx2 = new THREE.Vector3();
  private ly2 = new THREE.Vector3();
  private la = new THREE.Vector3();
  private lx3 = new THREE.Vector3();
  private ly3 = new THREE.Vector3();
  private tPel = new THREE.Vector3();
  private tPel0 = new THREE.Vector3();
  private tS = new THREE.Vector3();
  private tTop = new THREE.Vector3();
  private tPiv = new THREE.Vector3();
  private tZ0 = new THREE.Vector3();
  private tZw = new THREE.Vector3();
  private tR0 = new THREE.Vector3();
  private tR1 = new THREE.Vector3();
  private tCX = new THREE.Vector3();
  private tCY = new THREE.Vector3();
  private tCZ = new THREE.Vector3();
  /** How far the shoulder girdle has carried the right shoulder from where the chest alone would have it (car space, m). */
  readonly girdle = new THREE.Vector3();
  private tSX = new THREE.Vector3();
  private tSY = new THREE.Vector3();
  private tSZ = new THREE.Vector3();
  private tV = new THREE.Vector3();
  private pc = new THREE.Vector3();
  private seenView: THREE.PerspectiveCamera | null = null;
  private bPts: THREE.Vector3[] = Array.from({ length: BELT_N }, () => new THREE.Vector3());
  private bNrmV: THREE.Vector3[] = Array.from({ length: BELT_N }, () => new THREE.Vector3());
  private bOver = new THREE.Vector3();
  private bBuckle = new THREE.Vector3();
  private bRight = new THREE.Vector3();
  private bT = new THREE.Vector3();
  private bW = new THREE.Vector3();
  private bN = new THREE.Vector3();
  private bQ = new THREE.Vector3();
  private bD = new THREE.Vector3();
  private bUp = new THREE.Vector3();
  private bSide = new THREE.Vector3();
  private bV = new THREE.Vector3();
  private bNn = new THREE.Vector3();
  private bM = new THREE.Matrix4();
  private inv: THREE.Matrix4[] = [];
  private lastT = -1;
  private wan: Wander[];
  /** The pose as last set, for testing (__body). */
  pose = { flex: [0, 0], pitch: [0, 0], ankle: [0, 0] };
  /** Force the moods for the legs (testing), or null. */
  static force: { excite?: number; bored?: number; sleepy?: number } | null = null;

  constructor(seed: number, shared: Record<string, THREE.IUniform>) {
    const B = this.bind;
    legBind(B, 0, 1);
    legBind(B, 3, -1);
    const torso0 = B.pos.length / 3;
    torsoBind(B, 6, 7);
    const torso1 = B.pos.length / 3;
    // Smooth normals for the bind shapes, from the faces.
    {
      const g0 = new THREE.BufferGeometry();
      g0.setAttribute('position', new THREE.BufferAttribute(new Float32Array(B.pos), 3));
      g0.setIndex(B.idx.slice());
      g0.computeVertexNormals();
      const nn = g0.getAttribute('normal');
      for (let k = 0; k < nn.count; k++) {
        B.nrm[k * 3] = nn.getX(k);
        B.nrm[k * 3 + 1] = nn.getY(k);
        B.nrm[k * 3 + 2] = nn.getZ(k);
      }
      g0.dispose();
    }
    this.beltStart = B.pos.length / 3;
    // The belt: a ribbon of BELT_N pairs (shoulder strap and lap strap), posed each frame.
    for (let i = 0; i < BELT_N; i++)
      for (let s = 0; s < 2; s++) {
        B.pos.push(0, 0, 0);
        B.nrm.push(0, 1, 0);
        B.bnd.push(0, 0, 0, P_OTHER);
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
      B.bnd.push(0, 0, 0, P_OTHER);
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
    g.setAttribute('aBind', new THREE.BufferAttribute(new Float32Array(B.bnd), 4));
    g.setIndex(B.idx);
    this.geo = g;
    // (The bind shapes as typed arrays: the per-vertex loop each frame then runs on unboxed numbers, with no garbage.)
    this.bPos = Float64Array.from(B.pos);
    this.bNrm = Float64Array.from(B.nrm);
    this.bB0 = Int8Array.from(B.b0);
    this.bB1 = Int8Array.from(B.b1);
    this.bW1 = Float64Array.from(B.w1);
    // (How much each of the torso's vertices goes with the shoulder girdle.)
    this.bWg = new Float64Array(this.beltStart);
    for (let i = torso0; i < torso1; i++) this.bWg[i] = girdleW(B.pos[i * 3], B.pos[i * 3 + 1], B.pos[i * 3 + 2]);
    this.skinE = this.skin.map((m) => m.elements);
    // The belt's points on the torso (bind space): over the right shoulder by the neck, down the chest to the
    // buckle by the left hip, a little proud of the T-shirt.
    {
      const over = torsoHit([TORSO_H, -0.01, -0.075], [1, 0, 0]);
      this.beltOver = [over[0] + 0.008, over[1], over[2]];
      const n2 = BELT_N / 2 - 3;
      for (let i = 0; i < n2; i++) {
        const k = i / (n2 - 1);
        const x = TORSO_H - 0.03 - k * (TORSO_H - 0.03 + 0.005);
        const z = -0.07 + k * 0.19;
        const p = torsoHit([x, 0.01, z], [0, 1, 0]);
        this.beltChest.push(x, p[1] + 0.009, z);
      }
      const bk = torsoHit([-0.005, 0.01, 0.12], [0, 1, 0]);
      this.beltBuckle = [-0.005, bk[1] + 0.006, 0.12];
    }
    // Bind frames: thigh at the hip, shin at the knee, foot at the ankle; the torso at the hips.
    const bindAt = [0, L1, L1 + L2, 0, L1, L1 + L2, 0, 0];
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
        uTrim: { value: new THREE.Color(TRIMS[Math.abs(seed * 13 + 5) % SHOES.length]) },
        uNight: shared.uNight,
        uBend: { value: 0 },
        uTun: { value: new THREE.Color(0, 0, 0) },
      },
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);
    this.wan = Array.from({ length: 8 }, (_, i) => new Wander(((seed * 31 + i * 7919) % 2147483646) + 1));
  }
  private buckleStart = 0;
  private buckleN = 0;
  /** The belt's points in the torso's bind space (constructor). */
  private beltOver: V3 = [0, 0, 0];
  private beltChest: number[] = [];
  private beltBuckle: V3 = [0, 0, 0];
  /** The right shoulder joint as posed (car space): where the arm's root is (hand3d.ts S). For testing. */
  readonly shoulderAt = new THREE.Vector3();
  /** How far the hips have slid forward on the seat after a shoulder reaching far (car space, m). */
  readonly scoot = new THREE.Vector3();
  /** The torso's stretch below the chest (1 as built). */
  stretch = 1;
  /** The shoulders' ball, the joint in the torso's bind space and its radius, and the T-shirt's and the shorts' hems (for testing). */
  static readonly shape = { shoulder: [SH_X, SH_Y, SH_Z], deltoid: DELT_R, top: TORSO_TOP, hem: [HEM0, HEM_DROP], cuff: CUFF, waist: WAIST, girdleMax: GIRDLE_MAX, mat: { shorts: M_SHORTS, skin: M_SKIN, sock: M_SOCK } };

  private X = new THREE.Vector3();
  private Y = new THREE.Vector3();
  private Z = new THREE.Vector3();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();

  /** A bone's frame: x along it, y its front, from (origin, x, y). */
  private frame(m: THREE.Matrix4, o: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, sx = 1): void {
    const z = this.Z.crossVectors(x, y).normalize();
    basisInto(m, this.v.copy(x).multiplyScalar(sx), y, z).setPosition(o);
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
    // (Bored, the child has slid forward on the seat: the hips go with it.)
    const slide = 0.05 * bo + 0.015 * ex - 0.02 * sl;
    // ---- The torso: from between the hips up to the chest, which hangs below the head; the right shoulder is the arm's ----
    const pel = this.tPel.set((HIPS[0][0] + HIPS[1][0]) / 2 + slide * 0.8, HIPS[0][1] - 0.005, (HIPS[0][2] + HIPS[1][2]) / 2);
    this.tPel0.copy(pel);
    const S = this.tS.copy(o.shoulder).add(o.lean);
    // (The middle of the shoulders below the head, wherever the head has gone with the body or on its own: the
    // eye a hand's breadth in front of the collarbones, as a child's is leaning to look out, so looking down
    // shows the chest and the belt across it, never the top of the neck. Looking down, the neck bends and the
    // chest stays where it is.)
    const cfs = CHILD.chestFromShoulder;
    const top = this.tTop
      .copy(o.shoulder)
      .add(BODY_NOW.offset)
      .sub(BODY_NOW.lookBack)
      .add(this.v.set(cfs[0], cfs[1], cfs[2]));
    this.poseTorso(pel, S, top);
    // (The shoulder girdle reaches only so far: past GIRDLE_MAX the chest goes with the shoulder, leaning
    // with it, and is posed again. Riding, with the shoulder well forward of the head, the chest leans with
    // it; looking down, the child sits back (hand3d.ts SIT_BACK) and the chest stays under the head.)
    const gl = this.girdle.length();
    if (gl > GIRDLE_MAX) {
      top.addScaledVector(this.girdle, 1 - GIRDLE_MAX / gl);
      this.poseTorso(pel.copy(this.tPel0), S, top);
    }
    const scoot = this.scoot;
    // (How far forward the spine leans from upright: the T-shirt rolls over the belly as it bends.)
    this.mat.uniforms.uBend.value = smooth(0.12, 0.5, this.tSX.x);
    // ---- The legs (from the hips, slid forward with the torso if it has slid) ----
    for (let leg = 0; leg < 2; leg++) {
      const side = leg === 0 ? 1 : -1;
      const H = this.w.set(HIPS[leg][0] + slide + scoot.x, HIPS[leg][1] - 0.01 * bo, HIPS[leg][2] + scoot.z);
      // Thigh: up from horizontal (pitch), out from straight ahead (yaw, toward its own side), the knee rolled out.
      let pitch = 0.06;
      let yaw = 0.07 * side;
      let roll = 0.22 * side;
      // The knee's bend (0 straight) and the ankle (toes down +).
      let flex = 84 * DEG;
      let ankle = 0.22;
      // Calm: shifts now and then, a foot turning, the knees drifting apart and together.
      const wv = this.wan;
      flex += calm * wv[leg].at(t, dt, 14 * DEG, WAN_EVERY_A, 1.5);
      ankle += calm * wv[leg + 2].at(t, dt, 0.25, WAN_EVERY_B, 2);
      yaw += calm * wv[4].at(t, dt, 0.08, WAN_EVERY_C, 1) * side;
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
      const K = this.lk.copy(H).addScaledVector(X, L1);
      const c = Math.cos(flex);
      const s = Math.sin(flex);
      const X2 = this.lx2.copy(X).multiplyScalar(c).addScaledVector(Y, -s);
      const Y2 = this.ly2.copy(X).multiplyScalar(s).addScaledVector(Y, c);
      this.frame(this.mats[leg * 3 + 1], K, X2, Y2);
      // Foot: the shin's frame turned by the ankle (toes down +).
      const A = this.la.copy(K).addScaledVector(X2, L2);
      const ca = Math.cos(ankle);
      const sa = Math.sin(ankle);
      const X3 = this.lx3.copy(X2).multiplyScalar(ca).addScaledVector(Y2, -sa);
      const Y3 = this.ly3.copy(X2).multiplyScalar(sa).addScaledVector(Y2, ca);
      this.frame(this.mats[leg * 3 + 2], A, X3, Y3);
    }
    // ---- In the picture at all? (Mostly not: the legs and the chest are below the frame until the head
    // looks down, slumps or leans far.) The knees, the feet and the chest's front against the view, with a margin. ----
    if (o.view && !this.seen(o.view, S)) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    // ---- Pose the vertices ----
    const P = this.geo.getAttribute('position') as THREE.BufferAttribute;
    const N = this.geo.getAttribute('normal') as THREE.BufferAttribute;
    const pa = P.array as Float32Array;
    const na = N.array as Float32Array;
    for (let i = 0; i < NB; i++) this.skin[i].multiplyMatrices(this.mats[i], this.inv[i]);
    this.skinVerts(pa, na);
    this.poseBelt(pa, na, pel);
    P.needsUpdate = true;
    N.needsUpdate = true;
  }

  /**
   * The chest's and the tummy's bones. The chest keeps its shape, its middle at `top`, more upright than the
   * spine and turned so the line of the shoulders runs from the middle toward the arm's shoulder S (the child
   * turns in the seat, the right shoulder leading, and raises it as the arm reaches), as far as a body turns and
   * tilts; the tummy runs from the hips (pel: slid forward if it must) to the bottom of the chest, stretching or
   * squashing. The girdle (the shoulder's own, drawn forward, up and out) takes the shoulder's ball the rest of
   * the way to S.
   */
  private poseTorso(pel: THREE.Vector3, S: THREE.Vector3, top: THREE.Vector3): void {
    const LX = this.tSX;
    const LY = this.tSY;
    const LZ = this.tSZ;
    const CX = this.tCX;
    const CY = this.tCY;
    const CZ = this.tCZ;
    // (The chest's up: between straight up and the spine's lean.)
    const up = this.tR0.copy(top).sub(pel).normalize().lerp(this.v.set(0, 1, 0), CHEST_UPRIGHT).normalize();
    // (The shoulders' line: from the right shoulder to the middle, the chest's left.)
    CZ.copy(top).sub(S).normalize();
    // (Tilted no more than TILT_MAX against the chest's up...)
    let e = CZ.dot(up);
    const eMax = Math.sin(TILT_MAX);
    if (Math.abs(e) > eMax) {
      CZ.addScaledVector(up, -e).normalize().multiplyScalar(Math.sqrt(1 - eMax * eMax)).addScaledVector(up, e > 0 ? eMax : -eMax);
      e = e > 0 ? eMax : -eMax;
    }
    // (...and turned no more than TURN_MAX from square to the car, about it.)
    const flat = this.tR1.copy(CZ).addScaledVector(up, -e);
    const fl = flat.length();
    const z0 = this.tZ0.set(0, 0, -1).addScaledVector(up, up.z).normalize();
    if (fl > 1e-6) {
      flat.multiplyScalar(1 / fl);
      const c = clamp(flat.dot(z0), -1, 1);
      if (Math.acos(c) > TURN_MAX) {
        const side = this.tZw.copy(flat).addScaledVector(z0, -c).normalize();
        flat.copy(z0).multiplyScalar(Math.cos(TURN_MAX)).addScaledVector(side, Math.sin(TURN_MAX));
      }
      CZ.copy(flat).multiplyScalar(fl).addScaledVector(up, e).normalize();
    } else CZ.copy(z0);
    CX.copy(up).addScaledVector(CZ, -up.dot(CZ)).normalize();
    CY.crossVectors(CZ, CX).normalize();
    // (Its middle, at the joints' height a little in front of the spine, on `top`.)
    basisInto(this.mats[7], CX, CY, CZ).setPosition(this.w.copy(top).addScaledVector(CX, -SH_X).addScaledVector(CY, -SH_Y));
    // The tummy: from the hips to the bottom of the chest. (Reaching far, the hips slide forward along the seat
    // rather than the tummy stretching on.)
    const bot = this.tPiv.copy(top).addScaledVector(CX, CHEST_X - SH_X).addScaledVector(CY, -SH_Y);
    const scoot = this.scoot.set(0, 0, 0);
    let g = this.tV.copy(bot).sub(pel).length();
    if (g > CHEST_X * STRETCH_MAX) {
      const v = this.tV.copy(bot).sub(pel);
      const hl = Math.sqrt(v.x * v.x + v.z * v.z);
      if (hl > 1e-6) {
        let d = (g - CHEST_X * STRETCH_MAX) / Math.max(0.3, hl / g);
        if (d > SCOOT_MAX) d = SCOOT_MAX;
        scoot.set((v.x / hl) * d, 0, (v.z / hl) * d);
        pel.add(scoot);
        g = this.tV.copy(bot).sub(pel).length();
      }
    }
    LX.copy(bot).sub(pel).multiplyScalar(1 / g);
    LY.copy(CY).addScaledVector(LX, -CY.dot(LX)).normalize();
    LZ.crossVectors(LX, LY);
    const st = g / CHEST_X;
    this.stretch = st;
    basisInto(this.mats[6], this.v.copy(LX).multiplyScalar(st), LY, LZ).setPosition(pel);
    this.girdle.set(0, 0, 0);
    this.torsoPoint(SH_X, SH_Y, SH_Z, this.shoulderAt);
    this.girdle.copy(S).sub(this.shoulderAt);
    this.shoulderAt.copy(S);
  }

  /** Every vertex of the legs and the torso in its pose: the bones' skin matrices (above) on the bind shapes. (Its own method, so the engine tunes it up at once, not when the whole update has been run enough.) */
  private skinVerts(pa: Float32Array, na: Float32Array): void {
    const e = this.skinE;
    const bPos = this.bPos;
    const bNrm = this.bNrm;
    const bB0 = this.bB0;
    const bB1 = this.bB1;
    const bW1 = this.bW1;
    const bWg = this.bWg;
    const gx = this.girdle.x;
    const gy = this.girdle.y;
    const gz = this.girdle.z;
    for (let i = 0; i < this.beltStart; i++) {
      const b0 = bB0[i];
      const b1 = bB1[i];
      const w = bW1[i];
      const x = bPos[i * 3];
      const y = bPos[i * 3 + 1];
      const z = bPos[i * 3 + 2];
      const nx = bNrm[i * 3];
      const ny = bNrm[i * 3 + 1];
      const nz = bNrm[i * 3 + 2];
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
      // (Math.hypot(qx, qy, qz), written out: a call that hands back a number makes garbage, and this is the busiest line there is.)
      const ax = Math.abs(qx);
      const ay = Math.abs(qy);
      const az = Math.abs(qz);
      let hm = 0;
      if (ax > hm) hm = ax;
      if (ay > hm) hm = ay;
      if (az > hm) hm = az;
      let l = 1;
      if (hm === Infinity) l = Infinity;
      else if (qx === qx && qy === qy && qz === qz && hm !== 0) {
        let nn = ax / hm;
        let su = nn * nn;
        let pr = su;
        let cp = pr - 0 - su;
        let sum = pr;
        nn = ay / hm;
        su = nn * nn - cp;
        pr = sum + su;
        cp = pr - sum - su;
        sum = pr;
        nn = az / hm;
        su = nn * nn - cp;
        pr = sum + su;
        sum = pr;
        l = Math.sqrt(sum) * hm || 1;
      }
      const wg = bWg[i];
      pa[i * 3] = px + gx * wg;
      pa[i * 3 + 1] = py + gy * wg;
      pa[i * 3 + 2] = pz + gz * wg;
      na[i * 3] = qx / l;
      na[i * 3 + 1] = qy / l;
      na[i * 3 + 2] = qz / l;
    }
  }

  private pv = new THREE.Vector3();
  private pm = new THREE.Matrix4();
  private seen(view: THREE.PerspectiveCamera, S: THREE.Vector3): boolean {
    view.updateMatrix();
    this.pm.copy(view.matrix).invert();
    this.seenView = view;
    for (let i = 0; i < 6; i++) if (this.inPicture(this.pv.setFromMatrixPosition(this.mats[i]))) return true;
    // (The toes, the chest's front.)
    for (let leg = 2; leg < 6; leg += 3) if (this.inPicture(this.pv.set(0.02, 0.17, 0).applyMatrix4(this.mats[leg]))) return true;
    if (this.inPicture(this.torsoPoint(0.25, 0.08, 0, this.pc))) return true;
    // (The shoulder: where the arm's joint is in the picture, the sleeve's end would be, so the shoulder it
    // comes out of is drawn. Nearer the edge than that, the sleeve itself hides it.)
    const q = this.pc.copy(S).applyMatrix4(this.pm);
    if (q.z < -0.02) {
      q.applyMatrix4(view.projectionMatrix);
      if (Math.abs(q.x) < 1 && Math.abs(q.y) < 1) return true;
    }
    return false;
  }
  /** Whether car-space point p is in front of the eye and within the frame (with a margin), by the view `seen` is asking about. */
  private inPicture(p: THREE.Vector3): boolean {
    const q = this.pv.copy(p).applyMatrix4(this.pm);
    if (q.z > -0.02) return false;
    q.applyMatrix4(this.seenView!.projectionMatrix);
    return q.y > -1.35 && Math.abs(q.x) < 1.6;
  }

  /** A point of the torso's bind space as posed (car space): the tummy's and the chest's bones blended as its vertices are. */
  private torsoPoint(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const a = this.mats[6].elements;
    const b = this.mats[7].elements;
    const w = smooth(CHEST_B0, CHEST_B1, x);
    const u = 1 - w;
    out.x = (a[0] * x + a[4] * y + a[8] * z + a[12]) * u + (b[0] * x + b[4] * y + b[8] * z + b[12]) * w;
    out.y = (a[1] * x + a[5] * y + a[9] * z + a[13]) * u + (b[1] * x + b[5] * y + b[9] * z + b[13]) * w;
    out.z = (a[2] * x + a[6] * y + a[10] * z + a[14]) * u + (b[2] * x + b[6] * y + b[10] * z + b[14]) * w;
    const gw = girdleW(x, y, z);
    if (gw > 0) out.addScaledVector(this.girdle, gw);
    return out;
  }

  /**
   * The seatbelt: from the pillar behind the right shoulder, over the shoulder (in from the arm's
   * joint, clear of the sleeve), down across the chest to the buckle by the left hip; then the lap
   * strap from the buckle across the hips to the anchor by the door. On the torso's surface, a
   * little proud of it.
   */
  private poseBelt(pa: Float32Array, na: Float32Array, pel: THREE.Vector3): void {
    const HALF = BELT_N / 2;
    const pts = this.bPts;
    const nrm = this.bNrmV;
    // Shoulder strap: from behind the shoulder (the pillar's guide, fixed to the car) over the shoulder top.
    // (Bind z runs to the child's left here: the torso's frame has x up the spine, y forward.)
    const anchor = BELT_ANCHOR;
    // (The chest's bone, unstretched: the belt's way round the torso turned with it.)
    const T = this.mats[7];
    const bo = this.beltOver;
    const over = this.torsoPoint(bo[0], bo[1], bo[2], this.bOver);
    for (let i = 0; i < 3; i++) {
      const k = i / 3;
      pts[i].copy(anchor).lerp(over, 0.55 + 0.45 * k);
      nrm[i].set(1, -0.4, 0.2).transformDirection(T).normalize();
    }
    // Down the chest: from the shoulder's front to the left hip, on the shirt.
    const n2 = HALF - 3;
    const bc = this.beltChest;
    for (let i = 0; i < n2; i++) {
      const z = bc[i * 3 + 2];
      this.torsoPoint(bc[i * 3], bc[i * 3 + 1], z, pts[3 + i]);
      // (Outward from the surface: mostly the chest's front.)
      nrm[3 + i].set(0.1, 1, z * 2.5).transformDirection(T).normalize();
    }
    // Lap strap: from the buckle across over the thighs to the anchor by the door.
    const bb = this.beltBuckle;
    const buckle = this.torsoPoint(bb[0], bb[1], bb[2], this.bBuckle);
    const right = this.bRight.set(pel.x - 0.08, pel.y - 0.04, 0.8);
    for (let i = 0; i < HALF; i++) {
      const k = i / (HALF - 1);
      const p = pts[HALF + i].copy(buckle).lerp(right, k);
      // (Lifted over the thighs where they leave the hips.)
      p.y += Math.sin(Math.min(1, k * 1.25) * Math.PI) * 0.05 + 0.03 * (1 - k);
      p.x += 0.05 * Math.sin(k * Math.PI);
      nrm[HALF + i].set(0.45, 1, 0).normalize();
    }
    const hw = 0.023;
    for (let i = 0; i < BELT_N; i++) {
      const p = pts[i];
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(BELT_N - 1, i + 1)];
      const tng = this.bT.copy(b).sub(a);
      if (i === HALF - 1) tng.copy(p).sub(a);
      if (i === HALF) tng.copy(b).sub(p);
      tng.normalize();
      const n = nrm[i];
      const wv = this.bW.crossVectors(n, tng).normalize();
      const nn = this.bN.crossVectors(tng, wv).normalize();
      const j = (this.beltStart + i * 2) * 3;
      for (let s = 0; s < 2; s++) {
        const q = this.bQ.copy(p).addScaledVector(wv, s ? hw : -hw);
        pa[j + s * 3] = q.x;
        pa[j + s * 3 + 1] = q.y;
        pa[j + s * 3 + 2] = q.z;
        na[j + s * 3] = nn.x;
        na[j + s * 3 + 1] = nn.y;
        na[j + s * 3 + 2] = nn.z;
      }
    }
    // The latch plate in the buckle at the left hip, turned with the lap strap.
    const d = this.bD.copy(pts[HALF + 1]).sub(pts[HALF]).normalize();
    const up = this.bUp.set(0.45, 1, 0).normalize();
    const side = this.bSide.crossVectors(up, d).normalize();
    const m = basisInto(this.bM, d, side, up).setPosition(this.bQ.copy(buckle).addScaledVector(d, -0.01));
    const bPos = this.bPos;
    const bNrm = this.bNrm;
    for (let i = 0; i < this.buckleN; i++) {
      const k = this.buckleStart + i;
      const v = this.bV.set(bPos[k * 3], bPos[k * 3 + 1], bPos[k * 3 + 2]).applyMatrix4(m);
      const n = this.bNn.set(bNrm[k * 3], bNrm[k * 3 + 1], bNrm[k * 3 + 2]).transformDirection(m);
      pa[k * 3] = v.x;
      pa[k * 3 + 1] = v.y;
      pa[k * 3 + 2] = v.z;
      na[k * 3] = n.x;
      na[k * 3 + 1] = n.y;
      na[k * 3 + 2] = n.z;
    }
  }
}
