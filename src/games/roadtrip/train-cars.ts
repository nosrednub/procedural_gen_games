// The trains' rolling stock (train.ts runs them): engines, coaches and freight cars built from
// boxes and prisms in each car's own frame (x forward, y up from the rail heads, z to the right),
// one geometry per kind and livery, drawn instanced (one draw call per kind per train).
//
// Their own material: painted steel that weathers in the car's own frame (so it rides with the
// car rather than crawling over it): grime streaked down from the roof, road dirt thrown up from
// the trucks, rust blooms and faded panels, more on old freight than on a coach; the railway's
// name lettered along the side (a canvas of fictional lines' names, per region); windows lit at
// night, headlights and markers glowing.
import * as THREE from 'three';
import { PGeo, lamp } from './traffic-geo';
import { lettering as worded } from './side';

export type CarKind = 'loco' | 'coach' | 'boxcar' | 'tank' | 'hopper' | 'gondola' | 'logs' | 'container' | 'caboose';
export const LEN: Record<CarKind, number> = { loco: 19.5, coach: 22, boxcar: 15, tank: 13.5, hopper: 12.5, gondola: 14, logs: 16, container: 16, caboose: 10 };
/** The roof line's height (what the hand rides). */
export const ROOF: Record<CarKind, number> = { loco: 4.2, coach: 4.25, boxcar: 4.15, tank: 3.9, hopper: 4.2, gondola: 2.65, logs: 2.55, container: 3.95, caboose: 4.4 };
/** How far in from each end the trucks' centres are. */
export const TRUCK_IN: Record<CarKind, number> = { loco: 4.2, coach: 2.8, boxcar: 2.4, tank: 2.4, hopper: 2.4, gondola: 2.4, logs: 2.4, container: 2.4, caboose: 2.4 };
const GAUGE = 1.435;

/** Surfaces of the train material (aKind). */
export const TK = { glass: 1, head: 4, tail: 5, window: 8, interior: 16, body: 9, dark: 21, logo: 22, steel: 23 } as const;
const DARK = 0x2a2724;
const STEEL = 0x4a4642;
/** Painted surfaces are white in the geometry where the car's colour comes from the instance (freight). */
const BODY = 0xf0f0f0;

export interface Livery {
  loco: number;
  locoTrim: number;
  coach: number;
  coachTrim: number;
  freight: number[];
  caboose: boolean;
  /** Its name's row in the lettering canvas, and the colour of the lettering (LETTER). */
  row: number;
  ink: number;
}
/** Lettering colours. */
const LETTER = ['vec3(0.93, 0.92, 0.88)', 'vec3(0.95, 0.76, 0.2)', 'vec3(0.1, 0.1, 0.1)', 'vec3(0.72, 0.14, 0.1)'];
/** The lines' names (made up), by row; the last rows are the container lines'. */
const NAMES = ['SUMMIT & PLAINS', 'BIG SKY LINES', 'RED MESA RAILWAY', 'ALPENBAHN', 'NORDRAIL', 'JADE LINE', 'SILK ROAD RAIL', 'MERIDIAN', 'OCEANIC', 'HARBORLINE'];
const ROWS = 12;
export const CONTAINER_ROWS = [7, 8, 9];
export const LIVERIES: Record<'us' | 'eu' | 'asia', Livery[]> = {
  us: [
    { loco: 0xe0ac2a, locoTrim: 0x3a3a38, coach: 0xc4c8cc, coachTrim: 0xb02a22, freight: [0x8a3a26, 0x6a2a1e, 0x3e5a3a, 0x2e4a6a, 0xc89a3a, 0x5a4a3a, 0x7a7068], caboose: true, row: 0, ink: 0 },
    { loco: 0x2a4a8a, locoTrim: 0xd8d8d0, coach: 0xb8bcc0, coachTrim: 0x2a4a8a, freight: [0x8a3a26, 0x3a3a3a, 0x6a6a66, 0x2e4a6a, 0x9a6a3a, 0x7a2a22], caboose: false, row: 1, ink: 0 },
    { loco: 0xd8682a, locoTrim: 0x222222, coach: 0xc0c4c8, coachTrim: 0xd8682a, freight: [0x7a3424, 0x5a5048, 0x4a5a3a, 0xb8a050, 0x6a6a6a], caboose: true, row: 2, ink: 1 },
  ],
  eu: [
    { loco: 0xc4281e, locoTrim: 0xe8e4dc, coach: 0x2e6a42, coachTrim: 0xe0dcd0, freight: [0x6a4a3a, 0x7a7a78, 0x3e5a7a, 0x8a2a22, 0x5a6a4a], caboose: false, row: 3, ink: 0 },
    { loco: 0x2a5a8a, locoTrim: 0xe8e4dc, coach: 0x9a2a26, coachTrim: 0xe8e4dc, freight: [0x6a4a3a, 0x8a8a86, 0x4a4a4a, 0x8a5a2a], caboose: false, row: 4, ink: 0 },
  ],
  asia: [
    { loco: 0x2a6a4a, locoTrim: 0xe8c43a, coach: 0x2e6a46, coachTrim: 0xe8d08a, freight: [0x3a4a3a, 0x5a5a56, 0x6a3a2a, 0x2a3a4a], caboose: false, row: 5, ink: 1 },
    { loco: 0x8a2a24, locoTrim: 0xe8e0c8, coach: 0x3a5a8a, coachTrim: 0xe8e4dc, freight: [0x3a4a3a, 0x6a6a66, 0x5a3a2a], caboose: false, row: 6, ink: 0 },
  ],
};

// ---- The lettering canvas: one name to a row, white on clear (the shader colours it) ----

let letters: THREE.CanvasTexture | null = null;
function letterTex(): THREE.CanvasTexture {
  if (letters) return letters;
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 128 * ROWS;
  letters = new THREE.CanvasTexture(cv);
  worded(letters, (x) => {
    x.fillStyle = '#fff';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    NAMES.forEach((n, i) => {
      let size = 104;
      x.font = `bold ${size}px "Arial Black", Impact, "Helvetica Neue", Arial, sans-serif`;
      while (x.measureText(n).width > 980 && size > 40) x.font = `bold ${(size -= 4)}px "Arial Black", Impact, "Helvetica Neue", Arial, sans-serif`;
      x.fillText(n, 512, i * 128 + 66);
    });
    // Row 10: a herald (a ring round a winged wheel); row 11: stencilled car data.
    const cy = 10 * 128 + 64;
    x.lineWidth = 12;
    x.strokeStyle = '#fff';
    x.beginPath();
    x.arc(512, cy, 50, 0, Math.PI * 2);
    x.stroke();
    x.fillRect(330, cy - 8, 140, 16);
    x.fillRect(554, cy - 8, 140, 16);
    x.beginPath();
    x.arc(512, cy, 22, 0, Math.PI * 2);
    x.fill();
    x.font = 'bold 30px Arial, sans-serif';
    x.textAlign = 'left';
    ['CAPY 100000  LD LMT 129800', 'LT WT 63200  BLT 1978', 'EXW 10-8  EXH 15-1'].forEach((l, i) => x.fillText(l, 40, 11 * 128 + 22 + i * 40));
  });
  letters.anisotropy = 4;
  return letters;
}

// ---- The material ----

let MAT: THREE.MeshLambertMaterial | null = null;
export function trainMaterial(): THREE.MeshLambertMaterial {
  if (MAT) return MAT;
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const uLetters = { value: letterTex() };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = lamp.night;
    sh.uniforms.uLetters = uLetters;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aKind;\nattribute vec4 aAux;\nvarying float vKind;\nvarying vec4 vAux;\nvarying vec3 vL;\nvarying float vSeed;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vKind = aKind;
        vAux = aAux;
        vL = position;
        #ifdef USE_INSTANCING
        vSeed = float(gl_InstanceID) * 1.618 + instanceMatrix[3].x * 0.0;
        #else
        vSeed = 0.0;
        #endif`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uNight;
        uniform sampler2D uLetters;
        varying float vKind;
        varying vec4 vAux;
        varying vec3 vL;
        varying float vSeed;
        float th(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float tn(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(th(i), th(i + vec2(1, 0)), f.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float k = floor(vKind + 0.5);
          vec3 c = diffuseColor.rgb;
          float sd = vSeed;
          float roof = vAux.x;
          if (k == 22.0) {
            // Lettering: aux is the rectangle (x0, y0, width; negative on the left side, read from outside) and row*4 + ink.
            float w = abs(vAux.z);
            float u = (vL.x - vAux.x) / w;
            if (vAux.z < 0.0) u = 1.0 - u;
            float v = (vL.y - vAux.y) / (w / 8.0);
            float code = floor(vAux.w + 0.5);
            float row = floor(code / 4.0);
            float ink = code - row * 4.0;
            float a = texture2D(uLetters, vec2(u, 1.0 - (row + 1.0 - v) / ${ROWS.toFixed(1)})).a;
            vec3 lc = ink < 0.5 ? ${LETTER[0]} : ink < 1.5 ? ${LETTER[1]} : ink < 2.5 ? ${LETTER[2]} : ${LETTER[3]};
            c = mix(c, lc, a * 0.92);
            roof = 4.1;
          }
          if (k == 9.0 || k == 22.0 || k == 21.0 || k == 23.0) {
            float y = vL.y;
            float hx = vL.x + vL.z * 0.37;
            float age = th(vec2(sd, 3.1));
            // Grime streaked down from the roof line: some columns long, most short.
            float col = th(vec2(floor(hx * 4.0), sd));
            float len = 0.25 + 2.8 * col * col;
            float streak = (1.0 - smoothstep(0.0, len, roof - y)) * smoothstep(0.35, 0.9, col) * (0.25 + 0.35 * age);
            // Road dirt thrown up off the wheels, thickest low down at the trucks.
            float dirt = (1.0 - smoothstep(0.9, 2.3 + age, y)) * (0.35 + 0.3 * age);
            // Faded, patched panels and rust blooms.
            float n = tn(vec2(hx * 2.3 + sd * 7.0, y * 3.2));
            float n2 = tn(vec2(hx * 6.1 - sd * 3.0, y * 7.0));
            float rust = smoothstep(0.74 - 0.1 * age, 0.92, n * 0.65 + n2 * 0.35) * (k == 9.0 || k == 22.0 ? 0.35 + 0.45 * age : 0.8);
            vec3 grime = vec3(0.3, 0.26, 0.22);
            if (k == 21.0 || k == 23.0) {
              // Underframe and trucks: brown with brake dust and rust, a little lighter on the edges.
              c = mix(c, vec3(0.24, 0.17, 0.12), 0.35 + 0.3 * n);
            } else {
              c *= 0.95 + 0.06 * th(floor(vec2(hx * 0.5, y * 0.6)) + sd);
              // (Toward road dust and soot: it darkens a pale car and greys a dark one.)
              c = mix(c, mix(c * grime * 1.7, vec3(0.3, 0.27, 0.23), 0.5), clamp(streak + dirt, 0.0, 0.75));
              c = mix(c, vec3(0.38, 0.2, 0.11) * (0.8 + 0.4 * n2), rust * 0.6);
            }
          } else if (k == 1.0) {
            // Cab glass: dark, the sky's gleam along the top.
            c *= 0.45 + 0.4 * smoothstep(0.0, 1.0, fract(vL.y * 0.9 + vL.x * 0.15));
          } else if (k == 8.0) {
            c = mix(c * 0.5, vec3(0.95, 0.8, 0.45), uNight);
          } else if (k == 16.0) {
            c *= 0.6;
          }
          diffuseColor.rgb = c;
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float k2 = floor(vKind + 0.5);
          if (k2 == 4.0) totalEmissiveRadiance += vec3(1.0, 0.95, 0.78) * (0.35 + 1.4 * uNight);
          if (k2 == 5.0) totalEmissiveRadiance += vec3(1.0, 0.12, 0.06) * (0.15 + 0.9 * uNight);
          if (k2 == 8.0) totalEmissiveRadiance += vec3(1.0, 0.75, 0.4) * uNight * 0.7;
        }`,
      );
  };
  m.customProgramCacheKey = () => 'rt-train-cars';
  MAT = m;
  return m;
}

// ---- Shapes ----

const N = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A cylinder along x (a tank, a log). */
function cylX(g: PGeo, x0: number, x1: number, yc: number, zc: number, r: number, color: number, kind: number, sides = 12, caps = true): void {
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const p = (x: number, a: number) => [x, yc + Math.sin(a) * r, zc + Math.cos(a) * r];
    g.quad([p(x0, a0), p(x1, a0), p(x1, a1), p(x0, a1)], color, kind, N(0, Math.sin(am), Math.cos(am)));
    if (caps) {
      g.quad([[x1, yc, zc], p(x1, a0), p(x1, a1), [x1, yc, zc]], color, kind, N(1, 0, 0));
      g.quad([[x0, yc, zc], p(x0, a1), p(x0, a0), [x0, yc, zc]], color, kind, N(-1, 0, 0));
    }
  }
}
/** A tank's dished head: a low cone from radius r at x0 to a small flat at x1. */
function dish(g: PGeo, x0: number, x1: number, yc: number, r: number, color: number, kind: number, sides = 14): void {
  const s = Math.sign(x1 - x0);
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const p = (x: number, a: number, rr: number) => [x, yc + Math.sin(a) * rr, Math.cos(a) * rr];
    g.quad([p(x0, a0, r), p(x1, a0, r * 0.55), p(x1, a1, r * 0.55), p(x0, a1, r)], color, kind, N(s * 0.7, Math.sin(am), Math.cos(am)));
    g.quad([[x1, yc, 0], p(x1, a0, r * 0.55), p(x1, a1, r * 0.55), [x1, yc, 0]], color, kind, N(s, 0, 0));
  }
}

/** The name along a side: a quad just proud of the side at z (s = which side), x0..x0+w, its foot at y. */
function lettering(g: PGeo, s: number, z: number, x0: number, w: number, y: number, row: number, ink: number, color: number): void {
  const h = w / 8;
  g.auxNow = [x0, y, s > 0 ? w : -w, row * 4 + ink];
  if (s > 0) g.quad([[x0, y, z], [x0 + w, y, z], [x0 + w, y + h, z], [x0, y + h, z]], color, TK.logo, N(0, 0, 1));
  else g.quad([[x0, y, z], [x0, y + h, z], [x0 + w, y + h, z], [x0 + w, y, z]], color, TK.logo, N(0, 0, -1));
}

/** A truck (bogie): bolster, side frames outside the wheels with journal boxes and a spring nest, the wheels on their axles. */
function truck(g: PGeo, x: number, axles = 2): void {
  const half = axles === 3 ? 2.0 : 1.3;
  const zf = GAUGE / 2 + 0.17;
  g.box(x - 0.28, x + 0.28, 0.6, 0.92, -1.2, 1.2, DARK, TK.dark);
  for (let k = 0; k < axles; k++) {
    const ax = x - half + 0.5 + (k * (2 * half - 1.0)) / Math.max(1, axles - 1);
    g.box(ax - 0.05, ax + 0.05, 0.4, 0.52, -zf, zf, STEEL, TK.steel);
    for (const z of [-GAUGE / 2 - 0.02, GAUGE / 2 + 0.02]) g.wheel(ax, 0.46, z, 0.46, 0.13, 0x24201c, TK.steel, 0x6a645c, 12);
    for (const s of [-1, 1]) g.box(ax - 0.2, ax + 0.2, 0.3, 0.68, s * zf - 0.13, s * zf + 0.13, 0x34302c, TK.dark);
  }
  for (const s of [-1, 1]) {
    const z = s * zf;
    // The side frame: a top member arching over, a bottom member, the spring nest between them in the middle.
    g.box(x - half + 0.25, x + half - 0.25, 0.68, 0.82, z - 0.07, z + 0.07, DARK, TK.dark);
    g.box(x - half * 0.55, x + half * 0.55, 0.26, 0.38, z - 0.07, z + 0.07, DARK, TK.dark);
    for (const dx of [-0.24, 0, 0.24]) g.post(x + dx, z, 0.09, 0.38, 0.68, 0x8a7e70, TK.steel, 6);
  }
}

/** The underframe: sill along each side, centre sill, end beams, couplers with their knuckles, the trucks. */
function frame(g: PGeo, L: number, y0 = 0.9, y1 = 1.15, inset = 2.4): void {
  const h = L / 2;
  g.box(-h + 0.3, h - 0.3, y0, y1, -1.38, 1.38, DARK, TK.dark);
  g.box(-h + 0.3, h - 0.3, y0 - 0.22, y0, -0.25, 0.25, DARK, TK.dark);
  for (const s of [-1, 1]) {
    // Coupler shank and knuckle, reaching half the gap to the next car.
    const e = s * h;
    g.box(Math.min(e, e + s * 0.42), Math.max(e, e + s * 0.42), 0.82, 1.0, -0.12, 0.12, 0x3a3632, TK.dark);
    g.box(Math.min(e + s * 0.3, e + s * 0.46), Math.max(e + s * 0.3, e + s * 0.46), 0.76, 1.06, -0.22, 0.16, 0x3a3632, TK.dark);
    // End beam with its yellow-tipped corner steps.
    g.box(Math.min(e, e - s * 0.3), Math.max(e, e - s * 0.3), 0.75, y1, -1.42, 1.42, DARK, TK.dark);
    for (const z of [-1.3, 1.3]) g.box(Math.min(e, e - s * 0.4), Math.max(e, e - s * 0.4), 0.45, 0.52, z - 0.18, z + 0.18, 0xc8a830, TK.body);
    // An air hose hanging under the coupler.
    g.box(Math.min(e, e + s * 0.3), Math.max(e, e + s * 0.3), 0.55, 0.82, 0.3, 0.36, 0x161616, TK.dark);
  }
  // The air reservoir and brake cylinder under the middle.
  cylX(g, -1.4, 1.0, y0 - 0.3, 0.55, 0.2, STEEL, TK.dark, 8);
  truck(g, -h + inset);
  truck(g, h - inset);
}

/** A ladder up a side at x (rails and rungs proud of the side at z). */
function ladder(g: PGeo, x: number, z: number, s: number, y0: number, y1: number): void {
  const o = s * 0.09;
  for (const dx of [-0.22, 0.22]) g.box(x + dx - 0.03, x + dx + 0.03, y0, y1, Math.min(z, z + o), Math.max(z, z + o) + 0.02, 0x2a2826, TK.dark);
  for (let y = y0 + 0.2; y < y1; y += 0.42) g.box(x - 0.22, x + 0.22, y - 0.025, y + 0.025, Math.min(z + o * 0.6, z + o), Math.max(z + o * 0.6, z + o) + 0.01, 0x3a3836, TK.dark);
}

/** Ribs (posts) along a side at z from x0 to x1, skipping the door's span. */
function ribs(g: PGeo, s: number, z: number, x0: number, x1: number, step: number, y0: number, y1: number, color: number, skip = 0): void {
  for (let x = x0; x <= x1 + 1e-6; x += step) {
    if (Math.abs(x) < skip) continue;
    g.box(x - 0.07, x + 0.07, y0, y1, Math.min(z, z + s * 0.07), Math.max(z, z + s * 0.07), color, TK.body);
  }
}

const geoCache = new Map<string, THREE.BufferGeometry>();
/** Trains using each cached shape, and when it was last asked for (freed once unused and beyond the spare few). */
const geoUse = new Map<THREE.BufferGeometry, { key: string; users: number; used: number }>();
const SPARE = 6;
let useTick = 0;
/**
 * A car's geometry (cached per kind and livery; freight is coloured per car by its instance).
 * Each call counts as a user: hand it back with releaseCarGeometry when the train goes.
 */
export function carGeometry(kind: CarKind, lv: Livery, row = lv.row): THREE.BufferGeometry {
  const key = `${kind}:${lv.loco}:${lv.coach}:${row}`;
  let hit = geoCache.get(key);
  if (!hit) {
    hit = buildCar(kind, lv, row);
    geoCache.set(key, hit);
    geoUse.set(hit, { key, users: 0, used: 0 });
  }
  const u = geoUse.get(hit)!;
  u.users++;
  u.used = ++useTick;
  return hit;
}

/** A train is gone: its car shapes may be freed once nothing uses them. */
export function releaseCarGeometry(geo: THREE.BufferGeometry): void {
  const u = geoUse.get(geo);
  if (!u) return;
  u.users = Math.max(0, u.users - 1);
  const idle = [...geoUse].filter(([, v]) => v.users === 0).sort((a, b) => a[1].used - b[1].used);
  for (const [g, v] of idle.slice(0, Math.max(0, idle.length - SPARE))) {
    g.dispose();
    geoCache.delete(v.key);
    geoUse.delete(g);
  }
}

function buildCar(kind: CarKind, lv: Livery, row: number): THREE.BufferGeometry {
  const g = new PGeo();
  const L = LEN[kind];
  const h = L / 2;
  const roofY = ROOF[kind];
  g.auxNow = [roofY, h, 0, 0];
  const plain = () => (g.auxNow = [roofY, h, 0, 0]);
  const sides = (fn: (s: number) => void) => [-1, 1].forEach((s) => (fn(s), plain()));
  switch (kind) {
    case 'boxcar': {
      frame(g, L);
      g.box(-h + 0.35, h - 0.35, 1.15, 4.0, -1.42, 1.42, BODY, TK.body);
      // A low peaked roof with its seams.
      g.quad([[-h + 0.3, 4.0, -1.5], [-h + 0.3, 4.15, 0], [h - 0.3, 4.15, 0], [h - 0.3, 4.0, -1.5]], 0xd8d8d8, TK.body, N(0, 1, -0.1));
      g.quad([[-h + 0.3, 4.0, 1.5], [h - 0.3, 4.0, 1.5], [h - 0.3, 4.15, 0], [-h + 0.3, 4.15, 0]], 0xd8d8d8, TK.body, N(0, 1, 0.1));
      for (let x = -h + 0.9; x < h - 0.5; x += 1.25) g.box(x - 0.05, x + 0.05, 4.0, 4.2, -1.45, 1.45, 0xc8c8c8, TK.body);
      for (const e of [-1, 1]) {
        // End posts and the corrugated end.
        for (const y of [1.6, 2.3, 3.0, 3.6]) g.box(Math.min(e * (h - 0.35), e * (h - 0.25)), Math.max(e * (h - 0.35), e * (h - 0.25)), y - 0.12, y + 0.12, -1.3, 1.3, 0xd0d0d0, TK.body);
      }
      // The brake wheel up on one end.
      g.wheel(-h + 0.12, 3.3, 0, 0.28, 0.04, 0x1e1e1e, TK.dark, undefined, 10);
      sides((s) => {
        const z = s * 1.42;
        // The sliding door: a plate proud of the side, its own ribs, its track top and bottom, bars and handles.
        g.box(-1.55, 1.55, 1.2, 3.92, Math.min(z, z + s * 0.1), Math.max(z, z + s * 0.1), 0xc4c4c4, TK.body);
        for (const x of [-1.05, -0.35, 0.35, 1.05]) g.box(x - 0.05, x + 0.05, 1.3, 3.85, Math.min(z + s * 0.1, z + s * 0.14), Math.max(z + s * 0.1, z + s * 0.14), 0xb0b0b0, TK.body);
        g.box(-1.7, 4.6, 3.92, 4.0, Math.min(z, z + s * 0.12), Math.max(z, z + s * 0.12), DARK, TK.dark);
        g.box(-1.7, 4.6, 1.15, 1.22, Math.min(z, z + s * 0.12), Math.max(z, z + s * 0.12), DARK, TK.dark);
        for (const x of [-1.4, 1.4]) g.box(x - 0.03, x + 0.03, 1.5, 3.4, Math.min(z + s * 0.1, z + s * 0.17), Math.max(z + s * 0.1, z + s * 0.17), 0x2a2826, TK.dark);
        ribs(g, s, z, -h + 0.9, h - 0.9, 1.05, 1.18, 3.98, 0xdadada, 1.75);
        ladder(g, -h + 0.75, z, s, 1.0, 3.9);
        ladder(g, h - 0.75, z, s, 1.0, 3.9);
        // The line's name to the left of the door, the car's data to the right.
        lettering(g, s, z + s * 0.08, -6.55, 4.6, 2.75, lv.row, lv.ink, BODY);
        lettering(g, s, z + s * 0.08, 2.1, 2.2, 1.45, 11, lv.ink === 2 ? 2 : 0, BODY);
      });
      break;
    }
    case 'tank': {
      frame(g, L, 0.9, 1.15);
      cylX(g, -h + 1.25, h - 1.25, 2.5, 0, 1.38, BODY, TK.body, 18, false);
      dish(g, h - 1.25, h - 0.75, 2.5, 1.38, BODY, TK.body);
      dish(g, -h + 1.25, -h + 0.75, 2.5, 1.38, BODY, TK.body);
      // Bands round it, the dome on top with its platform and railing.
      for (const x of [-h + 1.6, -2.2, 2.2, h - 1.6]) cylX(g, x - 0.06, x + 0.06, 2.5, 0, 1.42, 0xd0d0d0, TK.body, 18, false);
      g.post(0, 0, 0.42, 3.7, 4.1, 0xd8d8d8, TK.body, 10);
      g.box(-0.5, 0.5, 3.88, 3.96, -1.0, 1.0, DARK, TK.dark);
      for (const z of [-1.0, 1.0]) g.box(-0.5, 0.5, 4.45, 4.5, z - 0.03, z + 0.03, 0xc8c8c8, TK.dark);
      for (const [x, z] of [[-0.5, -1], [0.5, -1], [-0.5, 1], [0.5, 1]]) g.box(x - 0.03, x + 0.03, 3.96, 4.5, z - 0.03, z + 0.03, 0xc8c8c8, TK.dark);
      g.box(-h + 0.4, h - 0.4, 1.25, 1.35, -1.5, 1.5, DARK, TK.dark);
      sides((s) => {
        const z = s * 1.4;
        ladder(g, 0, s * 1.2, s, 1.2, 3.9);
        // A placard (diamond) and the name along the barrel.
        g.auxNow = [roofY, h, 0, 0];
        const pz = s * 1.43;
        g.quad(s > 0 ? [[-3.6, 2.1, pz], [-3.25, 2.45, pz], [-3.6, 2.8, pz], [-3.95, 2.45, pz]] : [[-3.6, 2.1, pz], [-3.95, 2.45, pz], [-3.6, 2.8, pz], [-3.25, 2.45, pz]], 0xd86a1a, TK.body, N(0, 0, s));
        lettering(g, s, z + s * 0.03, -2.0, 4.6, 2.2, lv.row, lv.ink === 2 ? 0 : lv.ink, BODY);
      });
      break;
    }
    case 'hopper': {
      frame(g, L, 0.9, 1.05);
      g.box(-h + 0.35, h - 0.35, 1.7, 3.85, -1.48, 1.48, BODY, TK.body);
      // A rounded roof with its running board of hatches.
      for (let i = 0; i < 4; i++) {
        const a0 = (i / 4) * (Math.PI / 2), a1 = ((i + 1) / 4) * (Math.PI / 2);
        for (const s of [-1, 1]) {
          const P = (x: number, a: number) => [x, 3.85 + Math.sin(a) * 0.3, s * Math.cos(a) * 1.48];
          if (s > 0) g.quad([P(-h + 0.35, a0), P(h - 0.35, a0), P(h - 0.35, a1), P(-h + 0.35, a1)], 0xdedede, TK.body, N(0, 1, s * 0.5));
          else g.quad([P(-h + 0.35, a0), P(-h + 0.35, a1), P(h - 0.35, a1), P(h - 0.35, a0)], 0xdedede, TK.body, N(0, 1, s * 0.5));
        }
      }
      for (let x = -h + 1.2; x < h - 1; x += 1.7) g.box(x - 0.6, x + 0.6, 4.12, 4.24, -0.42, 0.42, 0xb8b8b8, TK.body);
      for (const xc of [-3.6, 0, 3.6]) {
        const w = 1.5;
        g.quad([[xc - w, 1.7, -1.4], [xc + w, 1.7, -1.4], [xc + 0.45, 0.85, -0.7], [xc - 0.45, 0.85, -0.7]], 0xcfcfcf, TK.body, N(0, -0.5, -1));
        g.quad([[xc - w, 1.7, 1.4], [xc - 0.45, 0.85, 0.7], [xc + 0.45, 0.85, 0.7], [xc + w, 1.7, 1.4]], 0xcfcfcf, TK.body, N(0, -0.5, 1));
        g.box(xc - 0.45, xc + 0.45, 0.7, 0.85, -0.6, 0.6, DARK, TK.dark);
      }
      sides((s) => {
        const z = s * 1.48;
        ribs(g, s, z, -h + 1.0, h - 1.0, 1.2, 1.72, 3.85, 0xdcdcdc);
        ladder(g, -h + 0.7, z, s, 1.1, 3.9);
        lettering(g, s, z + s * 0.08, -4.4, 5.2, 2.85, lv.row, lv.ink, BODY);
        lettering(g, s, z + s * 0.08, 1.4, 2.0, 1.85, 11, 0, BODY);
      });
      break;
    }
    case 'gondola': {
      frame(g, L);
      g.box(-h + 0.3, h - 0.3, 1.15, 1.3, -1.45, 1.45, BODY, TK.body);
      sides((s) => {
        g.box(-h + 0.3, h - 0.3, 1.3, 2.6, s * 1.45 - 0.06, s * 1.45 + 0.06, BODY, TK.body);
        ribs(g, s, s * 1.51, -h + 0.6, h - 0.6, 1.1, 1.2, 2.62, 0xd4d4d4);
        g.box(-h + 0.3, h - 0.3, 2.55, 2.66, Math.min(s * 1.45, s * 1.6), Math.max(s * 1.45, s * 1.6), 0xc8c8c8, TK.body);
        lettering(g, s, s * 1.59, -2.6, 5.2, 1.6, lv.row, lv.ink, BODY);
      });
      g.box(-h + 0.3, -h + 0.42, 1.3, 2.6, -1.45, 1.45, BODY, TK.body);
      g.box(h - 0.42, h - 0.3, 1.3, 2.6, -1.45, 1.45, BODY, TK.body);
      // A heaped load of coal, lumpy along its ridge.
      for (let k = 0; k < 8; k++) {
        const x0 = -h + 0.45 + (k * (L - 0.9)) / 8;
        const x1 = x0 + (L - 0.9) / 8;
        const ra = 2.7 + ((k * 37) % 5) * 0.05;
        const rb = 2.7 + (((k + 1) * 37) % 5) * 0.05;
        g.quad([[x0, 2.35, -1.38], [x0, ra, 0], [x1, rb, 0], [x1, 2.35, -1.38]], 0x1e1e20, TK.interior, N(0, 1, -0.4));
        g.quad([[x0, ra, 0], [x0, 2.35, 1.38], [x1, 2.35, 1.38], [x1, rb, 0]], 0x262628, TK.interior, N(0, 1, 0.4));
      }
      break;
    }
    case 'logs': {
      frame(g, L, 0.9, 1.0);
      g.box(-h + 0.2, h - 0.2, 1.0, 1.3, -1.4, 1.4, 0x5a4634, TK.dark);
      // Bulkheads at the ends: a frame of posts and bars.
      for (const e of [-1, 1]) {
        const x = e * (h - 0.35);
        for (const z of [-1.3, -0.45, 0.45, 1.3]) g.box(x - 0.08, x + 0.08, 1.3, 3.3, z - 0.07, z + 0.07, BODY, TK.body);
        for (const y of [1.9, 2.6, 3.25]) g.box(x - 0.07, x + 0.07, y - 0.07, y + 0.07, -1.38, 1.38, BODY, TK.body);
      }
      sides((s) => {
        for (const x of [-h + 1.4, -h / 2, 0, h / 2, h - 1.4]) g.box(x - 0.07, x + 0.07, 1.3, 2.75, s * 1.34 - 0.07, s * 1.34 + 0.07, DARK, TK.dark);
        g.box(-h + 0.3, h - 0.3, 1.0, 1.3, s * 1.42 - 0.02, s * 1.42 + 0.02, BODY, TK.body);
        lettering(g, s, s * 1.45, -2.0, 4.0, 1.03, lv.row, lv.ink === 2 ? 0 : lv.ink, 0x5a4634);
      });
      const r = 0.33;
      const rows: [number, number][] = [[-0.97, 1.63], [-0.33, 1.63], [0.33, 1.63], [0.97, 1.63], [-0.65, 2.2], [0, 2.2], [0.65, 2.2], [-0.32, 2.77], [0.32, 2.77]];
      rows.forEach(([z, y], i) => cylX(g, -h + 0.7 + (i % 3) * 0.12, h - 0.7 - (i % 2) * 0.15, y, z, r * (0.9 + (i % 4) * 0.05), [0x7a5a3c, 0x6a4c32, 0x84643e][i % 3], TK.steel, 7));
      for (const [z, y] of rows) for (const x of [-h + 0.69, h - 0.69]) g.box(x - 0.01, x + 0.01, y - r * 0.75, y + r * 0.75, z - r * 0.75, z + r * 0.75, 0xc8a878, TK.interior);
      break;
    }
    case 'container': {
      frame(g, L, 0.9, 1.0);
      g.box(-h + 0.2, h - 0.2, 1.0, 1.3, -1.4, 1.4, DARK, TK.dark);
      g.box(-6.1, 6.1, 1.3, 3.9, -1.22, 1.22, BODY, TK.body);
      // Corner castings, top and bottom rails, the doors at the back with their lock bars.
      for (const x of [-6.1, 6.1]) for (const y of [1.3, 3.75]) for (const z of [-1.22, 1.22]) g.box(x - 0.12, x + 0.12, y, y + 0.16, z - 0.1, z + 0.1, 0x3a3836, TK.dark);
      for (const zz of [-0.95, -0.35, 0.35, 0.95]) g.box(6.1, 6.16, 1.4, 3.8, zz - 0.03, zz + 0.03, 0x4a4846, TK.dark);
      g.box(6.1, 6.13, 1.35, 3.85, -0.01, 0.01, 0x2a2826, TK.dark);
      sides((s) => {
        const z = s * 1.22;
        for (let x = -5.8; x < 5.9; x += 0.42) g.box(x - 0.06, x + 0.06, 1.38, 3.82, Math.min(z, z + s * 0.05), Math.max(z, z + s * 0.05), 0xd2d2d2, TK.body);
        for (const y of [1.3, 3.8]) g.box(-6.1, 6.1, y, y + 0.1, Math.min(z, z + s * 0.08), Math.max(z, z + s * 0.08), 0xc0c0c0, TK.body);
        lettering(g, s, z + s * 0.08, -4.6, 9.2, 2.0, row, 0, BODY);
      });
      break;
    }
    case 'caboose': {
      frame(g, L);
      g.box(-h + 1.2, h - 1.2, 1.15, 3.7, -1.4, 1.4, BODY, TK.body);
      g.box(-h + 1.0, h - 1.0, 3.7, 3.85, -1.5, 1.5, 0x3a3a3a, TK.dark);
      g.box(-1.1, 1.1, 3.85, 4.3, -1.25, 1.25, BODY, TK.body);
      g.box(-1.2, 1.2, 4.3, 4.4, -1.35, 1.35, 0x3a3a3a, TK.dark);
      g.post(1.6, 0, 0.08, 3.85, 4.3, 0x2a2a2a, TK.dark, 6);
      // End platforms with railings and steps; doors with windows.
      for (const e of [-1, 1]) {
        const x = e * (h - 0.6);
        g.box(x - 0.6, x + 0.6, 1.15, 1.25, -1.4, 1.4, DARK, TK.dark);
        for (const z of [-1.35, 1.35]) g.box(x - 0.03, x + 0.03, 1.25, 2.3, z - 0.03, z + 0.03, 0xe8e0c0, TK.body);
        g.box(e * (h - 0.05) - 0.03, e * (h - 0.05) + 0.03, 1.25, 2.3, -1.35, 1.35, 0xe8e0c0, TK.body);
        g.box(e * (h - 0.05) - 0.03, e * (h - 0.05) + 0.03, 2.25, 2.3, -1.35, 1.35, 0xe8e0c0, TK.body);
        g.box(e * (h - 1.2) - 0.02, e * (h - 1.2) + 0.02, 2.4, 3.1, -0.35, 0.35, 0x3a3a3c, TK.window);
      }
      sides((s) => {
        for (const x of [-2.4, 0, 2.4]) g.box(x - 0.4, x + 0.4, 2.3, 3.0, s * 1.4 - 0.03, s * 1.4 + 0.03, 0x3a3a3c, TK.window);
        g.box(-0.6, 0.6, 3.95, 4.2, s * 1.25 - 0.02, s * 1.25 + 0.02, 0x3a3a3c, TK.window);
        g.box(-h + 1.2, h - 1.2, 1.7, 1.82, s * 1.42 - 0.02, s * 1.42 + 0.02, 0xe8e0c0, TK.body);
        lettering(g, s, s * 1.44, -2.1, 4.2, 1.85, lv.row, 0, BODY);
      });
      break;
    }
    case 'coach': {
      frame(g, L, 0.85, 1.05, 2.8);
      const c = lv.coach;
      const t = lv.coachTrim;
      g.box(-h + 0.3, h - 0.3, 1.05, 2.2, -1.45, 1.45, c, TK.body);
      g.box(-h + 0.3, h - 0.3, 3.15, 3.75, -1.45, 1.45, c, TK.body);
      // A skirt of equipment boxes between the trucks.
      g.box(-h + 5, h - 5, 0.6, 1.05, -1.35, 1.35, 0x3a3a3a, TK.dark);
      for (let x = -h + 5.5; x < h - 5.5; x += 2.4) g.box(x - 0.9, x + 0.9, 0.62, 1.0, -1.38, 1.38, 0x444444, TK.dark);
      // The roof: a curve over in six facets, with vents along it.
      const arc = (a: number) => [Math.cos(a) * 1.45, 3.75 + Math.sin(a) * 0.5];
      for (let i = 0; i < 6; i++) {
        const [z0, y0] = arc((i / 6) * Math.PI);
        const [z1, y1] = arc(((i + 1) / 6) * Math.PI);
        const am = ((i + 0.5) / 6) * Math.PI;
        g.quad([[-h + 0.3, y0, z0], [h - 0.3, y0, z0], [h - 0.3, y1, z1], [-h + 0.3, y1, z1]], 0x8a8c8e, TK.body, N(0, Math.sin(am), Math.cos(am)));
      }
      for (let x = -h + 2.5; x < h - 2; x += 3.2) g.box(x - 0.35, x + 0.35, 4.18, 4.32, -0.3, 0.3, 0x6a6c6e, TK.body);
      // The gangway bellows at each end, dark.
      for (const e of [-1, 1]) g.box(Math.min(e * (h - 0.3), e * (h + 0.42)), Math.max(e * (h - 0.3), e * (h + 0.42)), 1.1, 3.6, -0.75, 0.75, 0x1e1e1e, TK.dark);
      sides((s) => {
        const z = s * 1.45;
        g.box(-h + 1.6, h - 1.6, 2.2, 3.15, s * 1.43 - 0.02, s * 1.43 + 0.02, 0x2e3236, TK.window);
        for (let x = -h + 2.4; x <= h - 2.2; x += 1.9) g.box(x - 0.16, x + 0.16, 2.2, 3.15, Math.min(z, z + s * 0.03), Math.max(z, z + s * 0.03), c, TK.body);
        // Doors at both ends, with their windows and handrails.
        for (const x of [-h + 0.95, h - 0.95]) {
          g.box(x - 0.55, x + 0.55, 1.05, 3.4, Math.min(z, z + s * 0.03), Math.max(z, z + s * 0.03), t, TK.body);
          g.box(x - 0.3, x + 0.3, 2.45, 3.1, Math.min(z + s * 0.03, z + s * 0.04), Math.max(z + s * 0.03, z + s * 0.04), 0x2e3236, TK.window);
          g.box(x - 0.6, x - 0.55, 1.3, 2.9, Math.min(z, z + s * 0.08), Math.max(z, z + s * 0.08), 0xc8c8c8, TK.dark);
          g.box(x - 0.45, x + 0.45, 0.72, 0.8, Math.min(z - s * 0.2, z), Math.max(z - s * 0.2, z), 0x3a3a3a, TK.dark);
        }
        // Stripes under the windows and along the bottom, the line's name over the windows.
        g.box(-h + 1.5, h - 1.5, 1.9, 2.05, Math.min(z, z + s * 0.04), Math.max(z, z + s * 0.04), t, TK.body);
        g.box(-h + 1.5, h - 1.5, 1.12, 1.3, Math.min(z, z + s * 0.04), Math.max(z, z + s * 0.04), t, TK.body);
        // (Dark lettering on a pale coach, pale on a dark one.)
        const pale = ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.55 + (c & 255) * 0.15 > 150;
        lettering(g, s, z + s * 0.035, -2.6, 5.2, 3.18, lv.row, pale ? 2 : 0, c);
      });
      break;
    }
    case 'loco': {
      const c = lv.loco;
      const t = lv.locoTrim;
      g.box(-h + 0.4, h - 0.4, 1.05, 1.35, -1.55, 1.55, DARK, TK.dark);
      truck(g, -h + 4.2, 3);
      truck(g, h - 4.2, 3);
      // The fuel tank between the trucks, the air tanks beside it.
      g.box(-3.3, 3.0, 0.55, 1.05, -1.2, 1.2, 0x3a3a3a, TK.dark);
      g.box(-3.3, 3.0, 0.5, 0.58, -1.1, 1.1, 0x2a2a2a, TK.dark);
      for (const z of [-1.0, 1.0]) cylX(g, 3.3, 4.6, 0.85, z, 0.22, STEEL, TK.dark, 8);
      // Couplers and pilots, with the snowplough's yellow stripes at the front.
      for (const e of [-1, 1]) {
        const x = e * (h - 0.4);
        g.box(Math.min(x, x + e * 0.8), Math.max(x, x + e * 0.8), 0.82, 1.02, -0.13, 0.13, 0x3a3632, TK.dark);
        g.box(Math.min(x, x + e * 0.35), Math.max(x, x + e * 0.35), 0.35, 1.05, -1.5, 1.5, DARK, TK.dark);
        for (const z of [-1.2, -0.6, 0, 0.6, 1.2]) g.box(Math.min(x + e * 0.35, x + e * 0.37), Math.max(x + e * 0.35, x + e * 0.37), 0.4, 0.95, z - 0.14, z + 0.14, 0xe0c030, TK.body);
        // Steps at the corners, a handrail round the deck.
        for (const z of [-1.35, 1.35]) for (const y of [0.55, 0.85]) g.box(Math.min(x, x - e * 0.6), Math.max(x, x - e * 0.6), y - 0.03, y + 0.03, z - 0.15, z + 0.15, 0xe0c030, TK.body);
      }
      // The long hood (behind the cab), the cab, the short nose.
      const cx0 = h - 5.6;
      const cx1 = h - 2.4;
      g.box(-h + 0.6, cx0, 1.35, 3.75, -1.15, 1.15, c, TK.body);
      g.box(-h + 0.6, cx0, 3.75, 3.92, -1.05, 1.05, c, TK.body);
      // On the hood's roof: the radiator fans at the back, the dynamic brake blister, the exhaust stack.
      for (const x of [-h + 1.6, -h + 3.0]) {
        g.post(x, 0, 0.55, 3.92, 4.0, 0x1e1e1e, TK.dark, 12);
        g.box(x - 0.6, x + 0.6, 3.99, 4.02, -0.04, 0.04, 0x4a4a4a, TK.dark);
      }
      g.box(-1.5, 1.6, 3.92, 4.18, -1.0, 1.0, c, TK.body);
      for (let x = -1.3; x < 1.5; x += 0.25) g.box(x - 0.06, x + 0.06, 4.18, 4.2, -0.8, 0.8, 0x2a2a2a, TK.dark);
      g.box(2.2, 2.9, 3.92, 4.28, -0.3, 0.3, 0x2a2a2a, TK.dark);
      g.box(cx0 - 0.8, cx0 - 0.1, 3.92, 4.0, -0.9, 0.9, 0x3a3a3a, TK.dark);
      sides((s) => {
        const z = s * 1.15;
        // Access doors along the hood (their seams and latches), the radiator grilles at the back end.
        for (let x = -h + 4.2; x < cx0 - 0.3; x += 1.15) {
          // (Seams and latches stop short of the lettering, so they never cut through it.)
          const under = x > -4.6 && x < 2.2;
          g.box(x - 0.025, x + 0.025, 1.45, under ? 2.3 : 3.65, Math.min(z, z + s * 0.025), Math.max(z, z + s * 0.025), 0x2a2a2a, TK.dark);
          if (under) g.box(x - 0.025, x + 0.025, 3.25, 3.65, Math.min(z, z + s * 0.025), Math.max(z, z + s * 0.025), 0x2a2a2a, TK.dark);
          else g.box(x + 0.45, x + 0.55, 2.5, 2.58, Math.min(z, z + s * 0.035), Math.max(z, z + s * 0.035), 0xc8c8c8, TK.dark);
        }
        g.box(-h + 0.8, -h + 3.8, 2.4, 3.65, Math.min(z, z + s * 0.015), Math.max(z, z + s * 0.015), 0x26282a, TK.dark);
        for (let y = 2.5; y < 3.6; y += 0.14) g.box(-h + 0.8, -h + 3.8, y - 0.025, y + 0.025, Math.min(z, z + s * 0.03), Math.max(z, z + s * 0.03), 0x4a4c4e, TK.dark);
        // The stripe along the hood, the line's name above it.
        g.box(-h + 0.6, cx0, 1.6, 1.92, Math.min(z, z + s * 0.02), Math.max(z, z + s * 0.02), t, TK.body);
        lettering(g, s, z + s * 0.045, -4.4, 6.4, 2.35, lv.row, lv.ink === 2 ? 2 : lv.loco === 0xe0ac2a ? 2 : 0, c);
        // The deck's handrail on stanchions.
        g.box(-h + 0.6, cx0, 2.35, 2.42, s * 1.52 - 0.025, s * 1.52 + 0.025, 0xd8d0b0, TK.body);
        for (let x = -h + 0.8; x < cx0; x += 2.2) g.box(x - 0.025, x + 0.025, 1.35, 2.4, s * 1.52 - 0.025, s * 1.52 + 0.025, 0xd8d0b0, TK.body);
      });
      // The cab: its side windows (the back half slid open: the engineer leans out of it), the front
      // windows in two panes, the horn and the headlight on the roof.
      g.box(cx0, cx1, 1.35, 2.75, -1.5, 1.5, c, TK.body);
      g.box(cx0, cx1, 3.55, 4.05, -1.5, 1.5, c, TK.body);
      g.box(cx0 - 0.1, cx1 + 0.1, 4.05, 4.2, -1.55, 1.55, t, TK.body);
      g.box(cx0 + 0.1, cx1 - 0.1, 2.75, 3.55, -0.05, 0.05, 0x141414, TK.interior);
      g.box(cx0, cx0 + 0.1, 2.75, 3.55, -1.5, 1.5, 0x141414, TK.interior);
      sides((s) => {
        const z = s * 1.5;
        const xm = (cx0 + cx1) / 2;
        g.box(xm, cx1 - 0.3, 2.75, 3.55, z - 0.02, z + 0.02, 0x22282c, TK.glass);
        g.box(cx0, cx0 + 0.25, 2.75, 3.55, z - 0.03, z + 0.03, c, TK.body);
        g.box(xm - 0.06, xm + 0.06, 2.75, 3.55, z - 0.04, z + 0.04, 0x2a2a2a, TK.dark);
        g.box(cx1 - 0.3, cx1, 2.75, 3.55, z - 0.03, z + 0.03, c, TK.body);
        g.box(cx0, cx1, 2.4, 2.55, z - 0.03, z + 0.03, t, TK.body);
        g.box(cx0 + 0.2, cx1 - 0.2, 2.72, 2.78, Math.min(z, z + s * 0.06), Math.max(z, z + s * 0.06), 0x2a2a2a, TK.dark);
        // The cab's ladder and grab irons.
        ladder(g, cx1 + 0.35, s * 1.1, s, 1.0, 2.7);
      });
      for (const z of [-0.65, 0.65]) g.box(cx1 - 0.02, cx1 + 0.02, 2.8, 3.5, z - 0.6, z + 0.6, 0x22282c, TK.glass);
      g.box(cx1 - 0.04, cx1 + 0.04, 2.75, 3.55, -0.06, 0.06, c, TK.body);
      g.post(cx0 + 1.4, 0, 0.06, 4.2, 4.45, 0x2a2a2a, TK.dark, 6);
      for (const z of [-0.12, 0, 0.12]) cylX(g, cx0 + 1.1, cx0 + 1.6, 4.5, z, 0.05, 0x2a2a2a, TK.dark, 6);
      // The nose: its "wings" (chevrons in the trim colour), number boards, headlight and ditch lights.
      g.box(cx1, h - 0.5, 1.35, 2.7, -1.05, 1.05, c, TK.body);
      g.box(h - 0.5, h - 0.35, 1.35, 2.7, -1.05, 1.05, t, TK.body);
      for (const s of [-1, 1]) {
        g.quad(s > 0 ? [[h - 0.34, 1.5, 0], [h - 0.34, 1.5, 1.05], [h - 0.34, 2.1, 1.05], [h - 0.34, 1.9, 0]] : [[h - 0.34, 1.5, 0], [h - 0.34, 1.9, 0], [h - 0.34, 2.1, -1.05], [h - 0.34, 1.5, -1.05]], c, TK.body, N(1, 0, 0));
        g.box(cx1 + 0.02, cx1 + 0.06, 3.6, 3.8, s * 0.75 - 0.3, s * 0.75 + 0.3, 0xf0f0e8, TK.body);
      }
      g.box(cx1 + 0.02, cx1 + 0.12, 3.82, 4.0, -0.22, 0.22, 0xfff4d0, TK.head);
      for (const z of [-0.75, 0.75]) g.box(h - 0.35, h - 0.25, 1.5, 1.7, z - 0.12, z + 0.12, 0xfff4d0, TK.head);
      g.box(-h + 0.5, -h + 0.6, 3.0, 3.25, -0.3, 0.3, 0xff3020, TK.tail);
      g.box(-h + 0.5, -h + 0.6, 3.0, 3.6, -0.06, 0.06, 0x2a2a2a, TK.dark);
      break;
    }
  }
  return g.geometry();
}

/**
 * The engineer, leaning on the sill of the cab's open side window (on +z: the caller turns the
 * group to the side the road is on): overalls, a striped cap, his arm on the sill; `arm` swings
 * up and waves, out of the window.
 */
export function engineer(): { root: THREE.Group; arm: THREE.Object3D; fore: THREE.Object3D } {
  const g = new PGeo();
  const shirt = 0x3a5a8a;
  const skin = 0xd8a888;
  // Shoulders and chest (in the window's frame), the head leaning a little out.
  g.box(-0.24, 0.24, -0.4, 0.12, -0.2, 0.2, shirt, TK.body);
  g.box(-0.08, 0.08, 0.12, 0.2, -0.07, 0.07, skin, TK.body);
  g.post(0, 0.04, 0.12, 0.2, 0.47, skin, TK.body, 8);
  g.box(-0.13, 0.13, 0.25, 0.33, 0.1, 0.17, skin, TK.body);
  // The cap: blue and white stripes, its peak forward.
  g.post(0, 0.04, 0.14, 0.43, 0.56, 0xe8e8f0, TK.body, 8);
  for (const y of [0.455, 0.505]) g.post(0, 0.04, 0.145, y - 0.012, y + 0.012, 0x2a4a8a, TK.body, 8);
  g.box(0.08, 0.26, 0.43, 0.46, -0.11, 0.11, 0x2a3a5a, TK.body);
  g.auxNow = [0.6, 0.3, 0, 0];
  const body = g.mesh(false)!;
  body.material = trainMaterial();
  // The arm: upper arm from the shoulder, the forearm and hand from the elbow.
  const a = new PGeo();
  a.box(-0.065, 0.065, 0, 0.32, -0.065, 0.065, shirt, TK.body);
  const f = new PGeo();
  f.box(-0.055, 0.055, 0, 0.28, -0.055, 0.055, shirt, TK.body);
  f.box(-0.06, 0.06, 0.28, 0.42, -0.03, 0.05, skin, TK.body);
  const arm = new THREE.Group();
  const upper = a.mesh(false)!;
  upper.material = trainMaterial();
  arm.add(upper);
  const fore = new THREE.Group();
  const fm = f.mesh(false)!;
  fm.material = trainMaterial();
  fore.add(fm);
  fore.position.set(0, 0.32, 0);
  arm.add(fore);
  arm.position.set(0, 0.06, 0.2);
  const root = new THREE.Group();
  root.add(body, arm);
  return { root, arm, fore };
}
