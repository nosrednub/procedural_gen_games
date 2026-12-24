// The rest of the child, below the view: the legs on the seat, the torso, and the seatbelt across it.
// Seen only at times: when the head glances down at the lap (head.ts look), slumps back bored, or
// leans far; mostly it sits just out of the frame. Drawn in the arm's pass (hand3d.ts), in the arm's own
// paint and ink (ink.ts: flat tones, a stippled seam, an outline, drawn folds and hems), in the arm's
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
import { CLOTH_FRAG, WINDOW_SUN_GLSL } from './hand3d-mat';
import { smoothNormals } from './hand3d-ink';
import { INK, INK_FRAG, INK_VERT } from './ink';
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
  ${INK_VERT}
  void main() {
    vPos = position;
    vN = normal;
    vMat = aMat;
    vBind = aBind;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    // (The belt lies on the T-shirt, whatever the T-shirt's folds do under it: it is weighed against the shirt
    // as if a few centimetres nearer the eye, so no fold comes up through the webbing and bites pieces out of it.)
    if (aMat.x > ${M_BELT - 0.5}) {
      vec4 c = projectionMatrix * vec4(mv.xyz * (1.0 - min(0.5, 0.045 / length(mv.xyz))), 1.0);
      gl_Position.z = c.z / c.w * gl_Position.w;
    }
    #ifdef INK
      // (The belt is a flat ribbon, near black itself: no outline.)
      gl_Position = inkOut(gl_Position, projectionMatrix * modelViewMatrix * vec4(normal, 0.0), aMat.x > ${M_BELT - 0.5} ? 0.0 : 1.0);
    #endif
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
  ${CLOTH_FRAG}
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
  ${WINDOW_SUN_GLSL}
  ${INK_FRAG}
  void main() {
    vec3 N = normalize(vN);
    vec3 V = normalize(uEye - vPos);
    if (dot(N, V) < 0.0 && vMat.x > ${M_BELT - 0.5} && vMat.x < ${M_BELT + 0.5}) N = -N;
    float nv0 = dot(N, V);
    if (nv0 < 0.02) N = normalize(N + V * (0.02 - nv0));
    vec3 L = normalize(uSunDir);
    int id = int(vMat.x + 0.5);
    int part = int(vBind.w + 0.5);
    vec3 b = vBind.xyz;
    // (Low in the car the door and the seat in front shade it more.)
    float low = mix(0.74, 1.0, smoothstep(0.3, 0.8, vPos.y));
    #ifdef INK
      float skinny = id == ${M_SKIN} ? 0.0 : 1.0;
      vec3 col = inkOn(skinny) * paintLight(0.0, 0.0) * low;
    #else
    float line = uInk.z;
    float px = max(length(fwidth(vPos)) * 0.7, 1e-6);
    float near = 1.0 - smoothstep(0.0011, 0.0026, px);
    float ink = 0.0;
    float ao = vMat.y;
    // Where one material meets the next down the leg and round the shoe (numbered in order: the number
    // passes the half between them).
    if (part != ${P_OTHER}) ink = stroke(fract(vMat.x) - 0.5, fwidth(vMat.x), line * 0.8) * step(1e-4, fwidth(vMat.x)) * 0.9;
    // (Where the T-shirt's hem lies over the shorts: to the pixel, from the bind-space point, so it is one clean
    // line, not the mesh's rings. Down the leg, the rings carry the shorts' hem and the
    // sock's top.)
    float waistUnder = 0.0;
    vec3 cloth = uCloth;
    if (part == ${P_TORSO}) {
      float at = atan(b.z, b.y - 0.01);
      float gx = fwidth(b.x);
      float wx = b.x - ${WAIST.toFixed(4)} - 0.006 * sin(at * 3.0 + 0.7);
      if (wx < 0.0) {
        id = ${M_SHORTS};
        // (In the T-shirt's shade just under its hem.)
        waistUnder = step(-0.012, wx);
      } else {
        // The T-shirt's hem: its edge and the stitches above it.
        // (Longer sleeves come with their own cloth, ribs, zip: hand3d-mat.ts CLOTH_FRAG.)
        vec3 knit;
        // (Over the shoulders, which face up, it lies the other way; and stripes stop short of them, at a plain yoke.)
        float yoke = step(0.285, b.x);
        cloth = clothAt(mix(vec2(b.x, at * 0.105), b.yz, yoke), wx, px, knit);
        if (uKind > 1.5 && uKind < 2.5) cloth = mix(cloth, uCloth, yoke);
        ink = max(ink, knit.x * 0.7 * (1.0 - step(3.5, uKind)));
        if (uKind > 3.5) cloth = uCloth, ink = max(ink, step(0.0, b.y) * (stroke(abs(b.z - 0.004) - 0.0035, fwidth(b.z), line * 0.7) + stroke(b.z - 0.026, fwidth(b.z), line * 0.6) * 0.6) * step(0.001, wx));
        ink = max(ink, stroke(wx - 0.011, gx, line * 0.5) * step(fract(at * 18.0), 0.62) * near * 0.55 * knit.y);
        // Bent forward, the T-shirt folds over the belly in a line or two across it; the arm's pull drags two or three
        // long ones down from the right shoulder: each a stroke that swells and thins.
        float front = smoothstep(0.0, 0.05, b.y);
        float r = b.x * 58.0 + sin(b.z * 22.0) * 1.4;
        float rw = front * (1.0 - smoothstep(0.13, 0.22, b.x)) * smoothstep(0.02, 0.05, b.x) * smoothstep(0.10, 0.03, abs(b.z - 0.02)) * (0.35 + 0.65 * uBend);
        ink = max(ink, stroke(turn(r, 1.2), fwidth(r), line * 0.9 * rw) * 0.75);
        float g = (b.x * 0.9 - b.z * 1.1) * 60.0;
        float gw = smoothstep(0.17, 0.28, b.x) * (1.0 - smoothstep(0.33, 0.38, b.x)) * smoothstep(0.0, -0.05, b.z) * (1.0 - smoothstep(-0.13, -0.10, -abs(b.z)));
        ink = max(ink, stroke(turn(g, 0.9), fwidth(g), line * 0.9 * gw) * 0.7);
      }
      ink = max(ink, stroke(wx, fwidth(wx), line * 0.8) * 0.9);
    }
    float a = atan(b.z, b.y);
    if (id == ${M_SHORTS} && part == ${P_LEG}) {
      // A few folds up from the hem, and a row of stitches round it.
      float hx = b.x - ${HEM0.toFixed(4)} - ${(HEM_DROP / 2).toFixed(4)} * (1.0 - cos(a));
      float gx = fwidth(b.x);
      ink = max(ink, stroke(hx + 0.012, gx, line * 0.5) * step(fract(a * 11.0), 0.62) * near * 0.55);
      float f = a * 3.0 + b.x * 16.0;
      float up = -hx - 0.016;
      float len = 0.05 + 0.02 * sin(floor((f + 3.14159265) / 6.2831853) * 2.4);
      float s = clamp(up / len, 0.0, 1.0);
      ink = max(ink, stroke(turn(f, 0.0), length(vec2(dFdx(b.x), dFdy(b.x))) * 16.0 + 3.0 * px / 0.06, line * 0.95 * sin(PI * pow(s, 0.7))) * step(0.0, up) * 0.75);
    } else if (id == ${M_SKIN} && part == ${P_LEG}) {
      // The kneecap: two short curves, one either side under it; and the crease behind the knee.
      vec2 k = vec2(b.x - KNEE - 0.012, a * 0.045);
      float d = length(k * vec2(1.0, 0.9)) - 0.021;
      float arc = smoothstep(0.35, 0.9, abs(k.y) / 0.021) * smoothstep(-0.004, 0.010, k.x);
      ink = max(ink, stroke(d, fwidth(d), line * 0.7 * arc) * step(abs(a), 1.2) * 0.6);
      float bk = smoothstep(0.5, 0.95, -b.y / max(0.02, length(b.yz)));
      ink = max(ink, stroke(b.x - KNEE, fwidth(b.x), line * 0.8 * bk) * 0.75);
    } else if (id == ${M_SOCK}) {
      // The rib knit down the sock, a line every so often; its cuff's fold.
      ink = max(ink, stroke(turn(a * 14.0, 0.0), 14.0 * px / 0.026, line * 0.4) * near * 0.3);
      ink = max(ink, stroke(b.x - ${(CUFF + 0.018).toFixed(4)}, fwidth(b.x), line * 0.6) * 0.6);
    }
    // ---- What it is ----
    mat3 T;
    if (id == ${M_SKIN}) T = skinTones(uSkin, 0.0);
    else if (id == ${M_SHIRT}) T = clothTones(cloth);
    else if (id == ${M_SHORTS}) T = clothTones(uShorts);
    else if (id == ${M_SHOE}) T = clothTones(uShoe);
    else if (id == ${M_TRIM}) T = clothTones(uTrim);
    else if (id == ${M_BELT}) T = clothTones(vec3(0.026, 0.024, 0.026));
    else if (id == ${M_METAL}) T = clothTones(vec3(0.42, 0.41, 0.40));
    else T = clothTones(vec3(0.72, 0.71, 0.67));
    // ---- Light, as the arm's: the sun only through the windows ----
    float sunIn = L.z > 0.0 ? through(vPos, L, uWinZ) : throughFar(vPos, L, -uWinZ) * 0.85;
    sunIn = max(sunIn, smoothstep(0.35, 0.6, L.x) * (1.0 - smoothstep(0.3, 0.55, L.y)) * 0.8);
    sunIn *= smoothstep(0.35, 0.6, vPos.y);
    vec2 k = tones(N, V, L, sunIn, ao, 0.0) * (1.0 - waistUnder);
    vec3 light = paintLight(0.0, k.x) * low;
    vec3 toTab = uTabPos - vPos;
    float dTab = length(toTab);
    light += vec3(0.5, 0.78, 1.0) * uTab * 0.3 * seam(dot(N, toTab / dTab) - 0.25) / (1.0 + dTab * dTab * 6.0);
    light += vec3(0.62, 0.9, 0.72) * uGlow * 0.07 * seam(dot(N, normalize(vec3(1.0, -0.1, -0.55))) - 0.35);
    // A tunnel's lamps, sweeping in through the side window.
    light += uTun * 0.5 * seam(N.z * 0.6 + N.y * 0.3 - 0.1) * smoothstep(0.35, 0.85, vPos.y);
    vec3 col = pick(T, k);
    // (The belt's webbing: a paler thread along each edge.)
    if (id == ${M_BELT}) col *= 1.0 + 0.9 * stroke(abs(b.x - 0.5) - 0.4, fwidth(b.x), line * 0.8);
    col = mix(col, inkOn(id == ${M_SKIN} ? 0.0 : 1.0), ink) * light;
    #endif
    col = toLinear(clamp(col, 0.0, 1.0)) * uDim;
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
 * folded cuff; a trainer with a rubber sole and toe cap, two straps and a heel tab. (Returns how many rings the leg has.)
 */
const LEG_SEG = 22;
const TORSO_SEG = 48;
function legBind(B: Bind, bone0: number, inner: number): number {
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
  sweep(B, xs, LEG_SEG, ring, what, (u, v, w, a) => [at(u, a), v, w], P_LEG, [true, false]);
  shoeBind(B, bone0 + 2, A);
  return xs.length;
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
function torsoBind(B: Bind, lower: number, upper: number): number {
  // (Rings closer together up at the shoulders, and more of each ring's points round the sides, where the
  // shoulders' balls are.)
  const lin = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
  const xs = [...lin(TORSO_BOT, 0.25, 17), ...lin(0.257, TORSO_TOP, 19)];
  sweep(
    B,
    xs,
    TORSO_SEG,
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
  return xs.length;
}

// ---- Where the child's own skin and clothes are, for the arm that lies on them (hand3d-lap.ts) ----
/** The legs' and the torso's thickness round their bones, read off the bind shapes: rows along the bone every GRID m, GRID_A round. */
const GRID = 0.01;
const GRID_A = 48;
interface Round {
  x0: number;
  rows: number;
  /** Across (y): where the middle is that the radius is measured from. */
  y0: number;
  r: Float64Array;
}
/** The table for one swept part: its rings from vertex `from`, `rings` of them, `seg` points a ring. */
function roundOf(B: Bind, from: number, rings: number, seg: number, y0: number): Round {
  // (A ring's points aren't all at one x, near the shorts' hem, nor evenly round: each column is read along x, then across.)
  const x0 = B.pos[from * 3];
  const x1 = B.pos[(from + (rings - 1) * seg) * 3];
  const rows = Math.floor((x1 - x0) / GRID) + 1;
  const r = new Float64Array(rows * GRID_A);
  const ang = new Float64Array(seg);
  const col = new Float64Array(seg);
  for (let n = 0; n < rows; n++) {
    const x = x0 + n * GRID;
    for (let i = 0; i < seg; i++) {
      let k = from + i;
      for (let j = 0; j < rings - 2 && B.pos[(k + seg) * 3] < x; j++) k += seg;
      const a = B.pos[k * 3];
      const b = B.pos[(k + seg) * 3];
      const t = b > a ? clamp((x - a) / (b - a), 0, 1) : 0;
      const y = B.pos[k * 3 + 1] + (B.pos[(k + seg) * 3 + 1] - B.pos[k * 3 + 1]) * t - y0;
      const z = B.pos[k * 3 + 2] + (B.pos[(k + seg) * 3 + 2] - B.pos[k * 3 + 2]) * t;
      const an = Math.atan2(z, y);
      ang[i] = an < -1e-9 ? an + Math.PI * 2 : Math.max(0, an);
      col[i] = Math.hypot(y, z);
    }
    for (let q = 0; q < GRID_A; q++) {
      const a = (q / GRID_A) * Math.PI * 2;
      let i = 0;
      while (i < seg - 1 && ang[i + 1] <= a) i++;
      const j = (i + 1) % seg;
      const d = (j === 0 ? Math.PI * 2 : ang[j]) - ang[i];
      r[n * GRID_A + q] = col[i] + (col[j] - col[i]) * clamp((a - ang[i]) / (d || 1), 0, 1);
    }
  }
  // (Past an edge, the shorts' hem, a hand bridges the step down to the skin: the thickness falls away from it no steeper
  // than this, so a finger laid over the hem doesn't have its middle in the cloth.)
  for (let n = 1; n < rows; n++) for (let q = 0; q < GRID_A; q++) r[n * GRID_A + q] = Math.max(r[n * GRID_A + q], r[(n - 1) * GRID_A + q] - GRID * 0.3);
  for (let n = rows - 2; n >= 0; n--) for (let q = 0; q < GRID_A; q++) r[n * GRID_A + q] = Math.max(r[n * GRID_A + q], r[(n + 1) * GRID_A + q] - GRID);
  return { x0, rows, y0, r };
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
  readonly inkMat: THREE.ShaderMaterial;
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
    const legN = legBind(B, 0, 1);
    this.legR = [roundOf(B, 0, legN, LEG_SEG, 0)];
    const leg1 = B.pos.length / 3;
    legBind(B, 3, -1);
    this.legR.push(roundOf(B, leg1, legN, LEG_SEG, 0));
    const torso0 = B.pos.length / 3;
    this.torsoR = roundOf(B, torso0, torsoBind(B, 6, 7), TORSO_SEG, 0.01);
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
    // (Evened out a little, so a tone's edge runs over a fold or a knee in one line.)
    {
      const n = new Float32Array(B.nrm);
      smoothNormals(n, B.idx, (v) => (B.bnd[v * 4 + 3] === P_TORSO ? 5 : B.bnd[v * 4 + 3] === P_LEG ? 2 : 0), (v) => B.bnd[v * 4 + 3]);
      for (let k = 0; k < n.length; k++) B.nrm[k] = n[k];
    }
    this.beltStart = B.pos.length / 3;
    // The belt: a ribbon of BELT_N pairs (shoulder strap and lap strap), posed each frame.
    for (let i = 0; i < BELT_N; i++)
      for (let s = 0; s < 2; s++) {
        B.pos.push(0, 0, 0);
        B.nrm.push(0, 1, 0);
        B.bnd.push(s, 0, 0, P_OTHER);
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
        uKind: shared.uKind,
        uCloth2: shared.uCloth2,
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
        ...INK,
      },
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    // (The outline: the same surface inside out, a line's width bigger; hidden with the mesh.)
    this.inkMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, defines: { INK: 1 } });
    this.inkMat.uniforms = this.mat.uniforms;
    const outline = new THREE.Mesh(g, this.inkMat);
    outline.frustumCulled = false;
    this.mesh.add(outline);
    this.root.add(this.mesh);
    this.wan = Array.from({ length: 8 }, (_, i) => new Wander(((seed * 31 + i * 7919) % 2147483646) + 1));
  }
  private buckleStart = 0;
  private buckleN = 0;
  /** The legs' (right, left) and the torso's thickness round their bones. */
  private legR: Round[];
  private torsoR: Round;

  /** The left shoulder joint as posed (car space): the mirror of the right one on the chest, which no reach has carried off. */
  leftShoulder(out: THREE.Vector3): THREE.Vector3 {
    return out.set(SH_X, SH_Y, -SH_Z).applyMatrix4(this.mats[7]);
  }

  /**
   * A spot on a leg's top (0 the right leg, 1 the left), `u` m down it from the hip (past the knee: on the shin) and `a`
   * radians round it from its front (toward the child's right): into `o`, the point, the way out of the skin there, and
   * the way down the leg along the skin (three numbers each, car space).
   */
  legSpot(leg: number, u: number, a: number, o: Float64Array): void {
    const T = this.legR[leg];
    const e = this.mats[leg * 3 + (u > L1 ? 1 : 0)].elements;
    const g = clamp((u - T.x0) / GRID, 0, T.rows - 1.001);
    const n = Math.floor(g);
    const f = g - n;
    let q = (a / (Math.PI * 2)) * GRID_A;
    q -= Math.floor(q / GRID_A) * GRID_A;
    const i = Math.floor(q) % GRID_A;
    const j = (i + 1) % GRID_A;
    const h = q - Math.floor(q);
    const at = (row: number) => T.r[row * GRID_A + i] * (1 - h) + T.r[row * GRID_A + j] * h;
    const r = at(n) * (1 - f) + at(n + 1) * f;
    // (The skin's slope along the leg, over a hand's breadth: the palm bridges the small folds. Between the rows' own, as
    // the skin is: a spot sliding along the leg would tip the hand from one row to the next with a jerk.)
    const slope = (row: number) => {
      const lo = Math.max(0, row - 3);
      const hi = Math.min(T.rows - 1, row + 4);
      return (at(hi) - at(lo)) / ((hi - lo) * GRID);
    };
    const sl = slope(n) * (1 - f) + slope(Math.min(T.rows - 2, n + 1)) * f;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const x = u - (u > L1 ? L1 : 0);
    const k = 1 / Math.sqrt(1 + sl * sl);
    for (let m = 0; m < 3; m++) {
      const X = e[m];
      const R = e[4 + m] * c + e[8 + m] * s;
      o[m] = e[12 + m] + X * x + R * r;
      o[3 + m] = (R - X * sl) * k;
      o[6 + m] = (X + R * sl) * k;
    }
  }

  /**
   * How far clear of the child's own body each of `n` balls is (m; below 0 inside it): `P` holds five numbers a ball, its
   * middle (car space), its radius, and 0 where the torso isn't to be asked about (the top of the arm comes out of it);
   * the gaps go into `out`. (All at once and in and out through arrays: numbers handed over one at a time make garbage.)
   */
  gaps(P: Float64Array, n: number, out: Float64Array): void {
    for (let i = 0; i < n; i++) out[i] = 9;
    for (let part = 0; part < 6; part++) {
      const torso = part > 3;
      const T = torso ? this.torsoR : this.legR[part >> 1];
      const e = this.mats[torso ? part + 2 : (part >> 1) * 3 + (part & 1)].elements;
      const x0 = torso ? (part === 4 ? TORSO_BOT : CHEST_X) : part & 1 ? L1 : T.x0;
      const x1 = torso ? (part === 4 ? CHEST_X : TORSO_TOP) : part & 1 ? L1 + L2 : L1;
      const off = part === 1 || part === 3 ? L1 : 0;
      // (The tummy's bone is stretched along itself.)
      const sx = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
      const str = Math.sqrt(sx);
      for (let i = 0; i < n; i++) {
        const b = i * 5;
        if (torso && P[b + 4] === 0) continue;
        const dx = P[b] - e[12];
        const dy = P[b + 1] - e[13];
        const dz = P[b + 2] - e[14];
        const x = (dx * e[0] + dy * e[1] + dz * e[2]) / sx + off;
        const y = dx * e[4] + dy * e[5] + dz * e[6] - T.y0;
        const z = dx * e[8] + dy * e[9] + dz * e[10];
        const rho = Math.sqrt(y * y + z * z);
        const past = (x < x0 ? x0 - x : x > x1 ? x - x1 : 0) * str;
        if (rho - 0.17 - P[b + 3] > out[i] || past - P[b + 3] > out[i]) continue;
        const cx = x < x0 ? x0 : x > x1 ? x1 : x;
        let g = (cx - T.x0) / GRID;
        g = g < 0 ? 0 : g > T.rows - 1.001 ? T.rows - 1.001 : g;
        const m = Math.floor(g);
        const f = g - m;
        let q = (Math.atan2(z, y) / (Math.PI * 2)) * GRID_A;
        if (q < 0) q += GRID_A;
        const j = Math.floor(q) % GRID_A;
        const j1 = (j + 1) % GRID_A;
        const h = q - Math.floor(q);
        const r =
          (T.r[m * GRID_A + j] * (1 - h) + T.r[m * GRID_A + j1] * h) * (1 - f) + (T.r[(m + 1) * GRID_A + j] * (1 - h) + T.r[(m + 1) * GRID_A + j1] * h) * f;
        // (Past the end at the knee, the round of the kneecap: a ball about the joint. Anywhere else, a flat end.)
        const knee = !torso && past > 0 && (part & 1 ? x < x0 : x > x1);
        const d = (knee ? Math.sqrt(rho * rho + past * past) : rho) - r;
        const gap = (past > 0 && !knee ? (d > 0 ? Math.sqrt(d * d + past * past) : past) : d) - P[b + 3];
        if (gap < out[i]) out[i] = gap;
      }
    }
  }
  /** The belt's points in the torso's bind space (constructor). */
  private beltOver: V3 = [0, 0, 0];
  private beltChest: number[] = [];
  private beltBuckle: V3 = [0, 0, 0];
  /** The right shoulder joint as posed (car space): where the arm's root is (hand3d.ts S). For testing. */
  readonly shoulderAt = new THREE.Vector3();
  /** How far the hips have slid forward on the seat after a shoulder reaching far (car space, m). */
  readonly scoot = new THREE.Vector3();
  /** The moods as the legs have them by now (they follow what is felt). */
  private legsFeel = { excite: 0, bored: 0, sleepy: 0 };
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
    // (Excitement comes at once, and sends sleep off at once, as felt; the legs take a moment to be got going, or knees
    // drawn up asleep would start down at full speed within a frame, and the hand that lies on them with them.)
    const L = this.legsFeel;
    const e = Math.min(1, dt * 14);
    L.excite += (BODY_NOW.excite - L.excite) * e;
    L.bored += (BODY_NOW.bored - L.bored) * e;
    L.sleepy += (BODY_NOW.sleepy - L.sleepy) * e;
    const ex = F?.excite ?? L.excite;
    const bo = (F?.bored ?? L.bored) * (1 - ex);
    const sl = (F?.sleepy ?? L.sleepy) * (1 - ex);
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

  /** The left arm is in the picture. */
  withArm = false;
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
    // (And wherever some of the left arm shows, so it never comes out of nothing: hand3d-lap.ts asks.)
    if (this.withArm) return true;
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
