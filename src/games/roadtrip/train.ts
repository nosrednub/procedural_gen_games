// A railway beside the road, and its trains (route.ts lays the line: it comes in from far off or
// across the road at a level crossing, runs alongside on the child's side, and leaves). Here: the
// ballast, sleepers and rails, the telegraph poles along it with their wires (a line to ride, and
// they swing when plucked like the power lines), the level crossings with their lights and gates,
// and the trains.
//
// A train comes from somewhere and goes somewhere: it enters at one end of the line (beyond what
// the child can see) and leaves by the other. A long freight (boxcars, tank cars, hoppers, coal
// cars, flatcars of logs or containers, perhaps a caboose) or a short passenger train with its
// windows lit at night. One from behind catches the car up and runs beside it for a while, then
// draws ahead or drops back; one from ahead rushes past the other way; one may be due at a level
// crossing just as the car comes to it, and then the lights flash, the gates come down and the car
// waits while it goes by.
//
// The child can wave (V in Play; riding along, the hand waves when the cab comes by) and the
// engineer waves back and sounds the horn. The roofs of the cars are a line to ride (each pair of
// cars under the fingers is a point). Sounds: trainSound, read by soundscape.ts.
import * as THREE from 'three';
import { RNG, clamp, lerp } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { RailwayPlan } from './sights-plan';
import type { Sight, SightCtx } from './sights';
import type { Track } from './track';
import { RAIL_STEP, RAIL_TOP, RANK, ROAD, Railway } from './route';
import { PGeo, SK, PAINTED } from './traffic-geo';
import { wirePluck } from './strips';
import { moment } from './moments';
import { limitSpeed } from './drive';
import { stopSpeed } from './traffic-lib';

/** What the soundscape plays for the trains (soundscape.ts reads it every frame). */
export const trainSound = {
  /** 0..1 the nearest train's wheels on the rails, and how many clicks a second. */
  clatter: 0,
  rate: 0,
  /** Where it is (-1 left .. 1 right). */
  pan: 0.7,
  /** Bumped each time a horn should sound, with its pattern: 'crossing' (long, long, short, long) or 'wave' (two toots). */
  horn: 0,
  hornKind: 'wave' as 'wave' | 'crossing',
  /** 0..1 a crossing's bell ringing near the car. */
  bell: 0,
};

const SAMPLES_PER_SECTION = 64;
const BUILD_R = 1350;
const DROP_R = 1700;
const GAUGE = 1.435;
/** Telegraph poles: every this many samples, this far beside the rail (toward the road), this tall. */
const POLE_EVERY = 22;
const POLE_OFF = 4.4;
const POLE_H = 7.3;
/** The wire the hand rides: the top arm's road-side end. */
const WIRE_OFF = POLE_OFF + 0.95;
const WIRE_Y = POLE_H + 0.1;

// ---- The telegraph wires: lines that swing when plucked (the power lines' own pluck, strips.ts) ----

const TELE = new THREE.LineBasicMaterial({ color: 0x2a2622 });
TELE.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, wirePluck);
  const n = wirePluck.uPa.value.length;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\nattribute float aU;\nuniform vec4 uPl[${n}];\nuniform float uPa[${n}];\nuniform float uT;`)
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
float node = sin(3.14159 * clamp(aU, 0.0, 1.0));
for (int i = 0; i < ${n}; i++) {
  float age = uT - uPl[i].w;
  if (age < 0.0 || age > 3.5 || uPa[i] <= 0.0) continue;
  float d = distance(position.xz, uPl[i].xz);
  float front = smoothstep(age * 22.0 + 1.0, age * 22.0 - 4.0, d);
  float a = uPa[i] * exp(-age * 1.2) * exp(-d * 0.012) * front * node;
  transformed.y += a * sin(d * 0.6 - age * 15.0);
}`,
    );
};
TELE.customProgramCacheKey = () => 'rt-tele-wire';

// ---- Rolling stock: one geometry per kind (local frame: x forward, y up from the rail heads, z to the right) ----

type CarKind = 'loco' | 'coach' | 'boxcar' | 'tank' | 'hopper' | 'gondola' | 'logs' | 'container' | 'caboose';
const LEN: Record<CarKind, number> = { loco: 19.5, coach: 22, boxcar: 15, tank: 13.5, hopper: 12.5, gondola: 14, logs: 16, container: 16, caboose: 10 };
/** The roof line's height (what the hand rides). */
const ROOF: Record<CarKind, number> = { loco: 4.2, coach: 4.15, boxcar: 4.15, tank: 3.9, hopper: 3.95, gondola: 2.65, logs: 2.55, container: 3.95, caboose: 4.3 };
const WORD: Record<CarKind, string> = { loco: 'the engine', coach: 'coaches', boxcar: 'boxcars', tank: 'tank cars', hopper: 'hoppers', gondola: 'coal cars', logs: 'log cars', container: 'containers', caboose: 'the caboose!' };
const DARK = 0x262422;
const BODY = 0xf0f0f0;

interface Livery {
  loco: number;
  locoTrim: number;
  coach: number;
  coachTrim: number;
  freight: number[];
  caboose: boolean;
}
const LIVERIES: Record<'us' | 'eu' | 'asia', Livery[]> = {
  us: [
    { loco: 0xe0ac2a, locoTrim: 0x7a7a78, coach: 0xc4c8cc, coachTrim: 0xb02a22, freight: [0x8a3a26, 0x6a2a1e, 0x3e5a3a, 0x2e4a6a, 0xc89a3a, 0x5a4a3a, 0x7a7068], caboose: true },
    { loco: 0x2a4a8a, locoTrim: 0xd8d8d0, coach: 0xb8bcc0, coachTrim: 0x2a4a8a, freight: [0x8a3a26, 0x3a3a3a, 0x6a6a66, 0x2e4a6a, 0x9a6a3a, 0x7a2a22], caboose: false },
    { loco: 0xd8682a, locoTrim: 0x222222, coach: 0xc0c4c8, coachTrim: 0xd8682a, freight: [0x7a3424, 0x5a5048, 0x4a5a3a, 0xb8a050, 0x6a6a6a], caboose: true },
  ],
  eu: [
    { loco: 0xc4281e, locoTrim: 0xe8e4dc, coach: 0x2e6a42, coachTrim: 0xe0dcd0, freight: [0x6a4a3a, 0x7a7a78, 0x3e5a7a, 0x8a2a22, 0x5a6a4a], caboose: false },
    { loco: 0x2a5a8a, locoTrim: 0xe8e4dc, coach: 0x9a2a26, coachTrim: 0xe8e4dc, freight: [0x6a4a3a, 0x8a8a86, 0x4a4a4a, 0x8a5a2a], caboose: false },
  ],
  asia: [
    { loco: 0x2a6a4a, locoTrim: 0xe8c43a, coach: 0x2e6a46, coachTrim: 0xe8d08a, freight: [0x3a4a3a, 0x5a5a56, 0x6a3a2a, 0x2a3a4a], caboose: false },
    { loco: 0x8a2a24, locoTrim: 0xe8e0c8, coach: 0x3a5a8a, coachTrim: 0xe8e4dc, freight: [0x3a4a3a, 0x6a6a66, 0x5a3a2a], caboose: false },
  ],
};

/** A cylinder along x (a tank, a log, a boiler). */
function cylX(g: PGeo, x0: number, x1: number, yc: number, zc: number, r: number, color: number, kind: number, sides = 12, caps = true): void {
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const p = (x: number, a: number) => [x, yc + Math.sin(a) * r, zc + Math.cos(a) * r];
    g.quad([p(x0, a0), p(x1, a0), p(x1, a1), p(x0, a1)], color, kind, new THREE.Vector3(0, Math.sin(am), Math.cos(am)));
    if (caps) {
      g.quad([[x1, yc, zc], p(x1, a0), p(x1, a1), [x1, yc, zc]], color, kind, new THREE.Vector3(1, 0, 0));
      g.quad([[x0, yc, zc], p(x0, a1), p(x0, a0), [x0, yc, zc]], color, kind, new THREE.Vector3(-1, 0, 0));
    }
  }
}

function truck(g: PGeo, x: number, axles = 2): void {
  const half = axles === 3 ? 2.1 : 1.4;
  g.box(x - half, x + half, 0.3, 0.8, -1.05, 1.05, DARK, SK.plain);
  for (let k = 0; k < axles; k++) {
    const ax = x - half + 0.55 + (k * (2 * half - 1.1)) / Math.max(1, axles - 1);
    for (const z of [-GAUGE / 2, GAUGE / 2]) g.wheel(ax, 0.46, z, 0.46, 0.14, 0x1a1816, SK.plain, undefined, 10);
  }
}

function frame(g: PGeo, L: number, y0 = 0.9, y1 = 1.15): void {
  g.box(-L / 2 + 0.3, L / 2 - 0.3, y0, y1, -1.35, 1.35, DARK, SK.plain);
  g.box(-L / 2, -L / 2 + 0.3, 0.75, 1.0, -0.2, 0.2, DARK, SK.plain);
  g.box(L / 2 - 0.3, L / 2, 0.75, 1.0, -0.2, 0.2, DARK, SK.plain);
  truck(g, -L / 2 + 2.4);
  truck(g, L / 2 - 2.4);
}

const geoCache = new Map<string, THREE.BufferGeometry>();
function carGeometry(kind: CarKind, lv: Livery): THREE.BufferGeometry {
  const key = kind === 'loco' || kind === 'coach' ? `${kind}:${lv.loco}:${lv.coach}` : kind;
  const hit = geoCache.get(key);
  if (hit) return hit;
  const g = new PGeo();
  const L = LEN[kind];
  const h = L / 2;
  const sides = (fn: (s: number) => void) => [-1, 1].forEach(fn);
  switch (kind) {
    case 'boxcar': {
      frame(g, L);
      g.box(-h + 0.35, h - 0.35, 1.15, 4.05, -1.45, 1.45, BODY, SK.plain);
      g.box(-h + 0.3, h - 0.3, 4.05, 4.15, -1.5, 1.5, 0xd2d2d2, SK.plain);
      sides((s) => {
        g.box(-1.5, 1.5, 1.3, 3.9, s * 1.45 - 0.03, s * 1.45 + 0.03, 0xb4b4b4, SK.plain);
        for (let x = -h + 1; x < h - 0.8; x += 1.25) if (Math.abs(x) > 1.8) g.box(x - 0.04, x + 0.04, 1.2, 4.0, s * 1.45 - 0.02, s * 1.45 + 0.02, 0xd8d8d8, SK.plain);
      });
      break;
    }
    case 'tank': {
      frame(g, L, 0.9, 1.25);
      cylX(g, -h + 0.9, h - 0.9, 2.55, 0, 1.35, BODY, SK.plain, 14);
      g.post(0, 0, 0.45, 3.6, 4.0, 0xd8d8d8, SK.plain, 8);
      g.box(-h + 0.4, h - 0.4, 1.25, 1.35, -1.5, 1.5, DARK, SK.plain);
      sides((s) => g.box(-h + 1.2, h - 1.2, 1.9, 1.98, s * 1.42 - 0.04, s * 1.42 + 0.04, 0x3a3a3a, SK.plain));
      break;
    }
    case 'hopper': {
      frame(g, L, 0.9, 1.05);
      g.box(-h + 0.35, h - 0.35, 1.7, 3.9, -1.5, 1.5, BODY, SK.plain);
      for (const xc of [-3.6, 0, 3.6]) {
        const w = 1.5;
        g.quad([[xc - w, 1.7, -1.4], [xc + w, 1.7, -1.4], [xc + 0.45, 0.85, -0.7], [xc - 0.45, 0.85, -0.7]], 0xdcdcdc, SK.plain, new THREE.Vector3(0, -0.5, -1));
        g.quad([[xc - w, 1.7, 1.4], [xc - 0.45, 0.85, 0.7], [xc + 0.45, 0.85, 0.7], [xc + w, 1.7, 1.4]], 0xdcdcdc, SK.plain, new THREE.Vector3(0, -0.5, 1));
      }
      sides((s) => {
        for (let x = -h + 1; x < h - 0.8; x += 1.4) g.box(x - 0.05, x + 0.05, 1.7, 3.9, s * 1.5 - 0.03, s * 1.5 + 0.03, 0xd0d0d0, SK.plain);
      });
      break;
    }
    case 'gondola': {
      frame(g, L);
      g.box(-h + 0.3, h - 0.3, 1.15, 1.3, -1.45, 1.45, BODY, SK.plain);
      sides((s) => g.box(-h + 0.3, h - 0.3, 1.3, 2.6, s * 1.45 - 0.06, s * 1.45 + 0.06, BODY, SK.plain));
      g.box(-h + 0.3, -h + 0.42, 1.3, 2.6, -1.45, 1.45, BODY, SK.plain);
      g.box(h - 0.42, h - 0.3, 1.3, 2.6, -1.45, 1.45, BODY, SK.plain);
      // A heaped load of coal.
      for (let k = 0; k < 4; k++) {
        const x0 = -h + 0.45 + (k * (L - 0.9)) / 4;
        const x1 = x0 + (L - 0.9) / 4;
        g.quad([[x0, 2.35, -1.38], [x0, 2.75, 0], [x1, 2.75, 0], [x1, 2.35, -1.38]], 0x1e1e20, SK.plain, new THREE.Vector3(0, 1, -0.4));
        g.quad([[x0, 2.75, 0], [x0, 2.35, 1.38], [x1, 2.35, 1.38], [x1, 2.75, 0]], 0x242426, SK.plain, new THREE.Vector3(0, 1, 0.4));
      }
      break;
    }
    case 'logs': {
      frame(g, L, 0.9, 1.0);
      g.box(-h + 0.2, h - 0.2, 1.0, 1.3, -1.4, 1.4, 0x5a4634, SK.plain);
      sides((s) => {
        for (const x of [-h + 0.6, -h / 2, 0, h / 2, h - 0.6]) g.box(x - 0.06, x + 0.06, 1.3, 2.5, s * 1.34 - 0.06, s * 1.34 + 0.06, DARK, SK.plain);
      });
      const r = 0.33;
      const rows: [number, number][] = [[-0.97, 1.63], [-0.33, 1.63], [0.33, 1.63], [0.97, 1.63], [-0.65, 2.2], [0, 2.2], [0.65, 2.2], [-0.32, 2.77], [0.32, 2.77]];
      for (const [z, y] of rows) cylX(g, -h + 0.5, h - 0.5, y - 0.0, z, r, 0x7a5a3c, SK.plain, 7);
      // Sawn ends, pale.
      for (const [z, y] of rows) for (const x of [-h + 0.49, h - 0.49]) g.box(x - 0.01, x + 0.01, y - r * 0.8, y + r * 0.8, z - r * 0.8, z + r * 0.8, 0xc8a878, SK.plain);
      break;
    }
    case 'container': {
      frame(g, L, 0.9, 1.0);
      g.box(-h + 0.2, h - 0.2, 1.0, 1.3, -1.4, 1.4, DARK, SK.plain);
      g.box(-6.1, 6.1, 1.3, 3.9, -1.22, 1.22, BODY, SK.plain);
      sides((s) => {
        for (let x = -5.8; x < 5.9; x += 0.5) g.box(x - 0.04, x + 0.04, 1.35, 3.85, s * 1.22 - 0.02, s * 1.22 + 0.02, 0xd6d6d6, SK.plain);
      });
      break;
    }
    case 'caboose': {
      frame(g, L);
      g.box(-h + 1.2, h - 1.2, 1.15, 3.7, -1.4, 1.4, BODY, SK.plain);
      g.box(-h + 1.0, h - 1.0, 3.7, 3.85, -1.5, 1.5, 0x3a3a3a, SK.plain);
      g.box(-1.1, 1.1, 3.85, 4.3, -1.2, 1.2, BODY, SK.plain);
      g.box(-1.2, 1.2, 4.3, 4.4, -1.3, 1.3, 0x3a3a3a, SK.plain);
      sides((s) => {
        for (const x of [-2.4, 2.4]) g.box(x - 0.4, x + 0.4, 2.3, 3.0, s * 1.4 - 0.03, s * 1.4 + 0.03, 0x3a3a3c, SK.window);
        g.box(-0.6, 0.6, 3.95, 4.2, s * 1.2 - 0.02, s * 1.2 + 0.02, 0x3a3a3c, SK.window);
      });
      for (const x of [-h + 0.2, h - 1.0]) g.box(x, x + 0.8, 1.15, 1.25, -1.4, 1.4, DARK, SK.plain);
      break;
    }
    case 'coach': {
      frame(g, L, 0.85, 1.05);
      const c = lv.coach;
      const t = lv.coachTrim;
      g.box(-h + 0.3, h - 0.3, 1.05, 2.2, -1.45, 1.45, c, SK.plain);
      g.box(-h + 0.3, h - 0.3, 3.15, 3.75, -1.45, 1.45, c, SK.plain);
      // The window band: glass between pillars (lit at night), doors at both ends.
      sides((s) => {
        g.box(-h + 0.3, h - 0.3, 2.2, 3.15, s * 1.43 - 0.02, s * 1.43 + 0.02, 0x2e3236, SK.window);
        for (let x = -h + 2.4; x <= h - 2.2; x += 1.9) g.box(x - 0.14, x + 0.14, 2.2, 3.15, s * 1.45 - 0.03, s * 1.45 + 0.03, c, SK.plain);
        for (const x of [-h + 0.9, h - 0.9]) g.box(x - 0.55, x + 0.55, 1.05, 3.4, s * 1.45 - 0.03, s * 1.45 + 0.03, t, SK.plain);
        g.box(-h + 0.3, h - 0.3, 1.9, 2.05, s * 1.46 - 0.02, s * 1.46 + 0.02, t, SK.plain);
      });
      g.quad([[-h + 0.3, 3.75, -1.45], [-h + 0.3, 4.15, -0.7], [h - 0.3, 4.15, -0.7], [h - 0.3, 3.75, -1.45]], 0x8a8c8e, SK.plain, new THREE.Vector3(0, 1, -1));
      g.quad([[-h + 0.3, 3.75, 1.45], [h - 0.3, 3.75, 1.45], [h - 0.3, 4.15, 0.7], [-h + 0.3, 4.15, 0.7]], 0x8a8c8e, SK.plain, new THREE.Vector3(0, 1, 1));
      g.box(-h + 0.3, h - 0.3, 4.1, 4.15, -0.7, 0.7, 0x8a8c8e, SK.plain);
      for (const x of [-h + 0.3, h - 0.3]) g.box(x - 0.02, x + 0.02, 1.05, 3.75, -1.45, 1.45, c, SK.plain);
      break;
    }
    case 'loco': {
      const c = lv.loco;
      const t = lv.locoTrim;
      g.box(-h + 0.4, h - 0.4, 1.05, 1.35, -1.55, 1.55, DARK, SK.plain);
      truck(g, -h + 4.2, 3);
      truck(g, h - 4.2, 3);
      // The long hood, the cab near the front, the short nose.
      g.box(-h + 0.6, h - 5.6, 1.35, 3.75, -1.15, 1.15, c, SK.plain);
      g.box(-h + 0.6, h - 5.6, 3.75, 3.95, -1.0, 1.0, t, SK.plain);
      sides((s) => g.box(-h + 0.6, h - 5.6, 1.7, 1.95, s * 1.15 - 0.02, s * 1.15 + 0.02, t, SK.plain));
      const cx0 = h - 5.6;
      const cx1 = h - 2.4;
      g.box(cx0, cx1, 1.35, 2.75, -1.5, 1.5, c, SK.plain);
      g.box(cx0, cx1, 3.55, 4.05, -1.5, 1.5, c, SK.plain);
      g.box(cx0 - 0.1, cx1 + 0.1, 4.05, 4.2, -1.55, 1.55, t, SK.plain);
      sides((s) => {
        g.box(cx0 + 0.25, cx1 - 0.3, 2.75, 3.55, s * 1.5 - 0.02, s * 1.5 + 0.02, 0x22282c, SK.glass);
        g.box(cx0, cx0 + 0.25, 2.75, 3.55, s * 1.5 - 0.03, s * 1.5 + 0.03, c, SK.plain);
        g.box(cx1 - 0.3, cx1, 2.75, 3.55, s * 1.5 - 0.03, s * 1.5 + 0.03, c, SK.plain);
        g.box(cx0, cx1, 2.4, 2.55, s * 1.5 - 0.03, s * 1.5 + 0.03, t, SK.plain);
      });
      g.box(cx1 - 0.02, cx1 + 0.02, 2.75, 3.55, -1.3, 1.3, 0x22282c, SK.glass);
      g.box(cx1, h - 0.5, 1.35, 2.7, -1.05, 1.05, c, SK.plain);
      g.box(h - 0.5, h - 0.35, 1.35, 2.7, -1.05, 1.05, t, SK.plain);
      // Headlights: on the cab roof and two ditch lights low on the nose; number boards.
      g.box(cx1 + 0.02, cx1 + 0.12, 3.75, 3.95, -0.22, 0.22, 0xfff4d0, SK.head);
      for (const z of [-0.75, 0.75]) g.box(h - 0.35, h - 0.25, 1.6, 1.78, z - 0.12, z + 0.12, 0xfff4d0, SK.head);
      g.box(-h + 0.4, -h + 0.5, 3.0, 3.25, -0.3, 0.3, 0xff3020, SK.tail);
      // The exhaust stack and radiator grilles on the hood.
      g.box(-1.4, -0.6, 3.95, 4.25, -0.35, 0.35, 0x2a2a2a, SK.plain);
      g.box(-h + 1.2, -h + 4.2, 3.95, 4.05, -0.9, 0.9, 0x3a3a3a, SK.plain);
      // Handrails along the walkway.
      sides((s) => g.box(-h + 0.6, cx0, 2.35, 2.42, s * 1.52 - 0.02, s * 1.52 + 0.02, 0xd8d0b0, SK.plain));
      break;
    }
  }
  const geo = g.geometry();
  geoCache.set(key, geo);
  return geo;
}

/** The engineer at the cab's side window (head and shoulders) and his arm, which waves. */
function engineer(): { root: THREE.Group; arm: THREE.Object3D } {
  const g = new PGeo();
  g.box(-0.22, 0.22, -0.35, 0.15, -0.26, 0.26, 0x3a5a8a, SK.plain);
  g.box(-0.13, 0.13, 0.15, 0.45, -0.12, 0.12, 0xd8a888, SK.plain);
  g.box(-0.15, 0.15, 0.42, 0.52, -0.15, 0.15, 0x3a4a6a, SK.plain);
  const body = g.mesh(false)!;
  const a = new PGeo();
  a.box(-0.06, 0.06, 0, 0.55, -0.06, 0.06, 0x3a5a8a, SK.plain);
  a.box(-0.07, 0.07, 0.55, 0.7, -0.07, 0.07, 0xd8a888, SK.plain);
  const arm = new THREE.Group();
  arm.add(a.mesh(false)!);
  arm.position.set(0, 0.05, 0);
  const root = new THREE.Group();
  root.add(body, arm);
  return { root, arm };
}

let puffTex: THREE.Texture | null = null;
function puffMaterial(): THREE.SpriteMaterial {
  if (!puffTex) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const x = cv.getContext('2d')!;
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0.85)');
    gr.addColorStop(0.55, 'rgba(255,255,255,0.35)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 64);
    puffTex = new THREE.CanvasTexture(cv);
  }
  return new THREE.SpriteMaterial({ map: puffTex, color: 0x6a6a68, transparent: true, depthWrite: false, opacity: 0 });
}

/** A crossing's flashing lens (shared). */
const LENS = new THREE.MeshBasicMaterial({ color: 0xff2a10 });

/** A throwaway one of each new kind of thing (warm.ts compiles them under the title card). */
export function warmTrainKit(): THREE.Object3D[] {
  const lv = LIVERIES.us[0];
  const im = new THREE.InstancedMesh(carGeometry('boxcar', lv), PAINTED, 1);
  im.setColorAt(0, new THREE.Color(0x8a3a26));
  im.castShadow = true;
  const wire = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0)]);
  wire.setAttribute('aU', new THREE.Float32BufferAttribute([0, 1], 1));
  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.05), LENS);
  const sp = new THREE.Sprite(puffMaterial());
  return [im, new THREE.LineSegments(wire, TELE), lens, sp];
}

// ---- One train on the line ----

interface Car {
  kind: CarKind;
  /** Distance from the train's front to this car's front, metres. */
  off: number;
  len: number;
  /** Which instance of its kind's mesh. */
  inst: number;
}

class Train {
  readonly cars: Car[] = [];
  readonly len: number;
  readonly group = new THREE.Group();
  private meshes = new Map<CarKind, THREE.InstancedMesh>();
  readonly eng = engineer();
  private puffs: { sp: THREE.Sprite; age: number; vx: number; vy: number; vz: number }[] = [];
  private puffT = 0;
  /** The front's position along the line (samples), which way it runs (+1 toward the higher samples), and its speed (m/s). */
  u: number;
  v: number;
  waveT = -1;
  waves = 0;
  waveCool = -99;
  seenT = 0;
  hornAt = new Set<number>();
  mode: 'catch' | 'pace' | 'leave' | 'run';
  modeT = 0;
  target: number;
  readonly passenger: boolean;

  constructor(readonly no: number, readonly dir: 1 | -1, u: number, v: number, mode: Train['mode'], rng: RNG, lv: Livery, passenger: boolean, world: THREE.Group) {
    this.u = u;
    this.v = v;
    this.target = v;
    this.mode = mode;
    this.passenger = passenger;
    const kinds: CarKind[] = ['loco'];
    if (passenger) {
      const n = rng.int(4, 7);
      for (let k = 0; k < n; k++) kinds.push('coach');
    } else {
      if (rng.chance(0.45)) kinds.push('loco');
      const n = rng.int(22, 36);
      // Freight comes in blocks: a run of tank cars, a string of hoppers...
      const pool: CarKind[] = ['boxcar', 'boxcar', 'tank', 'hopper', 'gondola', 'logs', 'container', 'container'];
      let k = 0;
      while (k < n) {
        const kind = rng.pick(pool);
        const run = Math.min(n - k, rng.int(2, 6));
        for (let q = 0; q < run; q++) kinds.push(kind);
        k += run;
      }
      if (lv.caboose && rng.chance(0.6)) kinds.push('caboose');
    }
    let off = 0;
    const counts = new Map<CarKind, number>();
    for (const kind of kinds) {
      const n = counts.get(kind) ?? 0;
      counts.set(kind, n + 1);
      this.cars.push({ kind, off, len: LEN[kind], inst: n });
      off += LEN[kind] + 0.9;
    }
    this.len = off - 0.9;
    const col = new THREE.Color();
    for (const [kind, n] of counts) {
      const im = new THREE.InstancedMesh(carGeometry(kind, lv), PAINTED, n);
      im.frustumCulled = false;
      im.castShadow = true;
      im.receiveShadow = true;
      // Freight in the line's own colours, each a little different (faded, newer).
      for (let i = 0; i < n; i++) {
        if (kind === 'loco' || kind === 'coach') col.setRGB(1, 1, 1);
        else if (kind === 'caboose') col.setHex(0xb02a22);
        else if (kind === 'tank') col.setHex(rng.pick([0x2a2a2a, 0x3a3a3c, 0xc8c8c4, 0x6a6a66]));
        else col.setHex(rng.pick(lv.freight));
        if (kind !== 'loco' && kind !== 'coach') col.multiplyScalar(rng.range(0.85, 1.08));
        im.setColorAt(i, col);
      }
      this.meshes.set(kind, im);
      this.group.add(im);
    }
    this.group.add(this.eng.root);
    const pm = puffMaterial();
    for (let k = 0; k < (passenger ? 0 : 14); k++) {
      const sp = new THREE.Sprite(pm.clone());
      sp.visible = false;
      this.group.add(sp);
      this.puffs.push({ sp, age: 99, vx: 0, vy: 0, vz: 0 });
    }
    world.add(this.group);
  }

  /** Front (u) of car k, its rear, in samples. */
  carEnds(k: number): [number, number] {
    const c = this.cars[k];
    const f = this.u - (this.dir * c.off) / RAIL_STEP;
    return [f, f - (this.dir * c.len) / RAIL_STEP];
  }
  get rear(): number {
    return this.u - (this.dir * this.len) / RAIL_STEP;
  }

  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YZX');
  private A = new THREE.Vector3();
  private B = new THREE.Vector3();
  private P = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private zero = new THREE.Vector3(0, 0, 0);

  /** Put every car on the line. */
  place(line: Line, dt: number, t: number): void {
    for (const c of this.cars) {
      const im = this.meshes.get(c.kind)!;
      const f = this.u - (this.dir * c.off) / RAIL_STEP;
      const inset = (c.len / 2 - (c.kind === 'loco' ? 4.2 : 2.4)) / RAIL_STEP;
      const mid = f - (this.dir * c.len) / 2 / RAIL_STEP;
      const ua = mid + this.dir * inset;
      const ub = mid - this.dir * inset;
      if (ua < 0 || ua > line.n - 1 || ub < 0 || ub > line.n - 1) {
        this.m4.compose(this.zero, this.q.identity(), this.zero);
        im.setMatrixAt(c.inst, this.m4);
        continue;
      }
      line.at(ua, this.A);
      line.at(ub, this.B);
      this.P.copy(this.A).add(this.B).multiplyScalar(0.5);
      const dx = this.A.x - this.B.x;
      const dz = this.A.z - this.B.z;
      this.e.set(0, -Math.atan2(dz, dx), Math.atan2(this.A.y - this.B.y, Math.hypot(dx, dz)));
      this.m4.compose(this.P, this.q.setFromEuler(this.e), this.one);
      im.setMatrixAt(c.inst, this.m4);
      if (c.off === 0) {
        // The engineer at the cab's side window on the road's side (the road is to the line's left).
        const side = -this.dir;
        const local = new THREE.Vector3(LEN.loco / 2 - 4.2, 2.62, side * 1.28);
        this.eng.root.position.copy(local.applyMatrix4(this.m4));
        this.eng.root.quaternion.copy(this.q);
        this.eng.root.visible = true;
        // Waving: up, and swinging side to side.
        if (this.waveT >= 0) {
          this.waveT += dt;
          const a = Math.min(1, this.waveT * 4, (3 - this.waveT) * 4);
          this.eng.arm.rotation.set(-1.5 * a - Math.sin(this.waveT * 10) * 0.45 * a, 0, 0);
          if (this.waveT > 3) this.waveT = -1;
        } else this.eng.arm.rotation.set(0.15, 0, 0);
        this.smoke(this.m4, dt, t);
      }
    }
    for (const im of this.meshes.values()) im.instanceMatrix.needsUpdate = true;
  }

  private smoke(m: THREE.Matrix4, dt: number, _t: number): void {
    if (!this.puffs.length) return;
    this.puffT -= dt;
    if (this.puffT <= 0) {
      this.puffT = 0.14;
      const p = this.puffs.find((q) => q.age > 2.6);
      if (p) {
        p.age = 0;
        p.sp.position.set(-1.0, 4.3, 0).applyMatrix4(m);
        p.vx = (Math.random() - 0.5) * 0.4;
        p.vy = 1.6 + Math.random() * 0.8;
        p.vz = (Math.random() - 0.5) * 0.4;
        p.sp.visible = true;
      }
    }
    for (const p of this.puffs) {
      if (p.age > 2.6) continue;
      p.age += dt;
      p.sp.position.x += p.vx * dt;
      p.sp.position.y += p.vy * dt;
      p.sp.position.z += p.vz * dt;
      p.vy *= 1 - dt * 0.6;
      const s = 0.7 + p.age * 1.3;
      p.sp.scale.set(s, s, s);
      (p.sp.material as THREE.SpriteMaterial).opacity = 0.45 * Math.min(1, p.age * 6) * (1 - p.age / 2.6);
      if (p.age > 2.6) p.sp.visible = false;
    }
  }

  wave(): void {
    this.waveT = 0;
    this.waves++;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const im of this.meshes.values()) im.dispose();
    this.eng.root.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
  }
}

/** The line as laid (route.ts), with lookups along it. */
class Line {
  readonly n: number;
  constructor(readonly r: Railway) {
    this.n = r.X.length;
  }
  /** The rail heads' centre at sample position u (fractional), world. */
  at(u: number, out: THREE.Vector3): THREE.Vector3 {
    const r = this.r;
    const i = clamp(Math.floor(u), 0, this.n - 2);
    const f = clamp(u - i, 0, 1);
    return out.set(lerp(r.X[i], r.X[i + 1], f), lerp(r.Y[i], r.Y[i + 1], f) + RAIL_TOP, lerp(r.Z[i], r.Z[i + 1], f));
  }
  /** The left of the line (toward the road) at sample i: (sin h, -cos h). */
  left(i: number): [number, number] {
    const h = this.r.H[clamp(Math.round(i), 0, this.n - 1)];
    return [Math.sin(h), -Math.cos(h)];
  }
  /** The sample nearest world (x, z), searching from a guess (or everywhere if none). */
  nearest(x: number, z: number, guess: number): number {
    const r = this.r;
    let bi = -1;
    let bd = Infinity;
    const scan = (a: number, b: number, step: number) => {
      for (let i = Math.max(0, a); i <= Math.min(this.n - 1, b); i += step) {
        const d = (r.X[i] - x) ** 2 + (r.Z[i] - z) ** 2;
        if (d < bd) (bd = d), (bi = i);
      }
    };
    if (guess >= 0) scan(guess - 60, guess + 60, 1);
    if (guess < 0 || bi === Math.max(0, guess - 60) || bi === Math.min(this.n - 1, guess + 60)) {
      scan(0, this.n - 1, 4);
      scan(bi - 4, bi + 4, 1);
    }
    return bi;
  }
}

// ---- The railway as a sight ----

export function buildRailway(c: DecorCtx, p: RailwayPlan): Sight {
  const R = c.route;
  const rail = p.rail;
  const line = new Line(rail);
  const n = line.n;
  const rng = new RNG(rail.seed);
  const region = R.regionAt(rail.sa);
  const lvs = /alps|mediterr|wine|scandin/i.test(region) ? LIVERIES.eu : /china|tibet/i.test(region) ? LIVERIES.asia : LIVERIES.us;
  const lv = rng.pick(lvs);
  const group = new THREE.Group();
  c.world.add(group);

  // ---- The telegraph poles: where they stand (samples), clear of the road ----
  const poles: number[] = [];
  const poleY: number[] = [];
  const w = { x: 0, z: 0 };
  for (let i = 6; i < n - 6; i += POLE_EVERY) {
    const [lx, lz] = line.left(i);
    const x = rail.X[i] + lx * POLE_OFF;
    const z = rail.Z[i] + lz * POLE_OFF;
    const nr = R.near(x, z);
    if (nr.dist < 7 || rail.crossings.some((q) => Math.abs(q.i - i) < 20)) continue;
    poles.push(i);
    poleY.push(R.ground(x, z) + POLE_H);
  }
  /** Height of the ridden wire at sample position u, or null outside the poles. */
  const wireAt = (u: number): number | null => {
    if (!poles.length || u < poles[0] || u > poles[poles.length - 1]) return null;
    let lo = 0;
    let hi = poles.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (poles[m] <= u) lo = m;
      else hi = m;
    }
    const a = poles[lo];
    const b = poles[hi];
    // (Long spans, over a crossing, aren't strung.)
    if (b - a > POLE_EVERY * 2.5) return null;
    const f = (u - a) / Math.max(1, b - a);
    return lerp(poleY[lo], poleY[hi], f) + 0.1 - 0.55 * 4 * f * (1 - f) * ((b - a) / POLE_EVERY) ** 2;
  };

  // ---- Sections of line, built as the car comes near and taken down behind ----
  const sections = new Map<number, THREE.Object3D[]>();
  const A = new THREE.Vector3();
  const buildSection = (k: number) => {
    const i0 = k * SAMPLES_PER_SECTION;
    const i1 = Math.min(n - 1, i0 + SAMPLES_PER_SECTION);
    const g = new PGeo();
    const Pt = (i: number, side: number, y: number): number[] => {
      const [lx, lz] = line.left(i);
      // (Right where it crosses the road, the rails ride on the road's surface.)
      return [rail.X[i] - lx * side, rail.Y[i] + y, rail.Z[i] - lz * side];
    };
    for (let i = i0; i < i1; i++) {
      const j = i + 1;
      // Ballast: a flat top and sloping shoulders.
      const ballast = 0x8e867a;
      g.quad([Pt(i, -1.7, 0.3), Pt(j, -1.7, 0.3), Pt(j, 1.7, 0.3), Pt(i, 1.7, 0.3)], ballast, SK.paint, new THREE.Vector3(0, 1, 0));
      g.quad([Pt(i, 1.7, 0.3), Pt(j, 1.7, 0.3), Pt(j, 2.9, -0.25), Pt(i, 2.9, -0.25)], 0x7e776c, SK.paint, new THREE.Vector3(0, 1, 0));
      g.quad([Pt(i, -2.9, -0.25), Pt(j, -2.9, -0.25), Pt(j, -1.7, 0.3), Pt(i, -1.7, 0.3)], 0x7e776c, SK.paint, new THREE.Vector3(0, 1, 0));
      // The rails: their webs and shiny heads.
      for (const z of [-GAUGE / 2, GAUGE / 2]) {
        const up = crossLift(i);
        const upj = crossLift(j);
        g.quad([Pt(i, z - 0.035, 0.36 + up), Pt(j, z - 0.035, 0.36 + upj), Pt(j, z - 0.035, RAIL_TOP + upj), Pt(i, z - 0.035, RAIL_TOP + up)], 0x5a4e44, SK.plain, new THREE.Vector3(0, 0, 0));
        g.quad([Pt(i, z + 0.035, 0.36 + up), Pt(i, z + 0.035, RAIL_TOP + up), Pt(j, z + 0.035, RAIL_TOP + upj), Pt(j, z + 0.035, 0.36 + upj)], 0x5a4e44, SK.plain, new THREE.Vector3(0, 0, 0));
        g.quad([Pt(i, z - 0.035, RAIL_TOP + up), Pt(j, z - 0.035, RAIL_TOP + upj), Pt(j, z + 0.035, RAIL_TOP + upj), Pt(i, z + 0.035, RAIL_TOP + up)], 0xa4a2a0, SK.plain, new THREE.Vector3(0, 1, 0));
      }
      // Sleepers, three to a sample.
      for (let q = 0; q < 3; q++) {
        const f = q / 3;
        const x = lerp(rail.X[i], rail.X[j], f);
        const z = lerp(rail.Z[i], rail.Z[j], f);
        const y = lerp(rail.Y[i], rail.Y[j], f);
        g.place(x, y, z, -rail.H[i]);
        g.box(-0.12, 0.12, 0.3, 0.44, -1.3, 1.3, 0x4e4236, SK.paint);
      }
      g.place(null);
    }
    const out: THREE.Object3D[] = [];
    const bed = g.mesh(false);
    if (bed) {
      bed.castShadow = false;
      out.push(bed);
    }
    // Telegraph poles and their wires.
    const pg = new PGeo();
    const wpos: number[] = [];
    const wu: number[] = [];
    poles.forEach((pi, k2) => {
      if (pi < i0 || pi >= i1) return;
      const [lx, lz] = line.left(pi);
      const x = rail.X[pi] + lx * POLE_OFF;
      const z = rail.Z[pi] + lz * POLE_OFF;
      const gy = poleY[k2] - POLE_H;
      pg.post(x, z, 0.12, gy - 0.3, gy + POLE_H + 0.35, 0x6a5440, SK.plain, 6);
      pg.place(x, gy, z, -rail.H[pi]);
      pg.box(-0.06, 0.06, POLE_H - 0.12, POLE_H, -1.15, 1.15, 0x5a4634, SK.plain);
      pg.box(-0.06, 0.06, POLE_H - 0.92, POLE_H - 0.8, -0.8, 0.8, 0x5a4634, SK.plain);
      for (const zz of [-0.95, -0.35, 0.35, 0.95]) pg.box(-0.04, 0.04, POLE_H, POLE_H + 0.1, zz - 0.04, zz + 0.04, 0x7a9aa4, SK.plain);
      for (const zz of [-0.6, 0.6]) pg.box(-0.04, 0.04, POLE_H - 0.8, POLE_H - 0.7, zz - 0.04, zz + 0.04, 0x7a9aa4, SK.plain);
      pg.place(null);
      const next = poles[k2 + 1];
      if (next === undefined || next - pi > POLE_EVERY * 2.5) return;
      const yb = poleY[k2 + 1] - POLE_H;
      for (const [across, hy, sag] of [[0.95, POLE_H + 0.1, 0.55], [0.35, POLE_H + 0.1, 0.58], [-0.35, POLE_H + 0.1, 0.6], [-0.95, POLE_H + 0.1, 0.62], [0.6, POLE_H - 0.7, 0.7], [-0.6, POLE_H - 0.7, 0.72]] as const) {
        let prev: number[] | null = null;
        for (let u = pi; u <= next; u += 1) {
          const f = (u - pi) / (next - pi);
          const [ax, az] = line.left(u);
          const off = POLE_OFF + across;
          const x2 = rail.X[u] + ax * off;
          const z2 = rail.Z[u] + az * off;
          const y2 = lerp(gy, yb, f) + hy - sag * 4 * f * (1 - f) * ((next - pi) / POLE_EVERY) ** 2;
          if (prev) {
            wpos.push(prev[0], prev[1], prev[2], x2, y2, z2);
            wu.push(prev[3], f);
          }
          prev = [x2, y2, z2, f];
        }
      }
    });
    const pm = pg.mesh(true);
    if (pm) out.push(pm);
    if (wpos.length) {
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
      wg.setAttribute('aU', new THREE.Float32BufferAttribute(wu, 1));
      out.push(new THREE.LineSegments(wg, TELE));
    }
    for (const o of out) group.add(o);
    sections.set(k, out);
  };
  /** Rails over the road at a crossing sit on its surface (a little proud of it). */
  const lifts = new Map<number, number>();
  for (const q of rail.crossings) for (let i = q.i - 12; i <= q.i + 12; i++) if (i >= 0 && i < n && R.near(rail.X[i], rail.Z[i]).dist < 1.5) lifts.set(i, 0.05);
  function crossLift(i: number): number {
    return lifts.get(i) ?? 0;
  }

  // ---- Level crossings: a rubber panel across the road, lights and a gate each side ----
  interface Xing {
    s: number;
    i: number;
    /** Where the car stops, and the gates' booms (up = π/2). */
    stopS: number;
    booms: THREE.Object3D[];
    lensA: THREE.Mesh[];
    lensB: THREE.Mesh[];
    down: number;
    want: boolean;
    clearT: number;
  }
  const xings: Xing[] = [];
  for (const q of rail.crossings) {
    const g = new PGeo();
    // Which way it runs across the road: d at the rail a little each side of the crossing.
    const dA = R.near(rail.X[Math.max(0, q.i - 6)], rail.Z[Math.max(0, q.i - 6)]).d;
    const dB = R.near(rail.X[Math.min(n - 1, q.i + 6)], rail.Z[Math.min(n - 1, q.i + 6)]).d;
    const sgn = dB < dA ? -1 : 1;
    const cot = 1 / Math.tan(q.ang);
    const sAtD = (d: number) => q.s + sgn * (d - ROAD.centre) * cot;
    // Our gate stands before the rails reach our lane; the far one after they leave the oncoming lane.
    const ourS = Math.min(sAtD(5.4), sAtD(ROAD.centre)) - 3.5;
    const farS = Math.max(sAtD(-9), sAtD(ROAD.centre)) + 3.5;
    const stopS = ourS - 2;
    // The panel over the road between and beside the rails.
    for (let i = q.i - 14; i < q.i + 14; i++) {
      if (i < 0 || i + 1 >= n) continue;
      const nr = R.near(rail.X[i], rail.Z[i]);
      if (nr.dist > 0.8) continue;
      const P = (k: number, side: number) => {
        const [lx, lz] = line.left(k);
        return [rail.X[k] - lx * side, R.roadY(R.near(rail.X[k], rail.Z[k]).s) + 0.045, rail.Z[k] - lz * side];
      };
      g.quad([P(i, -1.05), P(i + 1, -1.05), P(i + 1, 1.05), P(i, 1.05)], 0x2c2a28, SK.plain, new THREE.Vector3(0, 1, 0));
    }
    const booms: THREE.Object3D[] = [];
    const lensA: THREE.Mesh[] = [];
    const lensB: THREE.Mesh[] = [];
    // Our side (right shoulder, before the rails) and the far side (left shoulder, for the oncoming lane).
    for (const [ss, d, toward] of [[ourS, 5.4, 1], [farS, -9.0, -1]] as const) {
      const wp = R.worldOf(ss, d);
      const h = R.at(ss).h;
      const y0 = R.ground(wp.x, wp.z);
      // Local: x along the road (facing traffic at -x for ours), z across (+z right).
      const yaw = -h + (toward > 0 ? 0 : Math.PI);
      g.place(wp.x, y0, wp.z, yaw);
      g.post(0, 0, 0.09, -0.3, 4.0, 0xd8d8d4, SK.plain, 6);
      // The crossbuck, and the two lamps under it with their hoods.
      for (const a of [0.78, -0.78]) {
        const cx = Math.cos(a) * 0.75;
        const cy = Math.sin(a) * 0.75;
        const nx = -Math.sin(a) * 0.12;
        const ny = Math.cos(a) * 0.12;
        g.quad([[-0.12, 3.55 - cy - ny, -cx - nx], [-0.12, 3.55 - cy + ny, -cx + nx], [-0.12, 3.55 + cy + ny, cx + nx], [-0.12, 3.55 + cy - ny, cx - nx]], 0xf0f0ec, SK.plain, new THREE.Vector3(-1, 0, 0));
      }
      g.box(-0.1, 0.06, 2.45, 2.55, -0.6, 0.6, 0x1e1e1e, SK.plain);
      for (const z of [-0.42, 0.42]) {
        g.box(-0.16, 0.0, 2.2, 2.6, z - 0.2, z + 0.2, 0x161616, SK.plain);
        g.box(-0.2, -0.16, 2.28, 2.52, z - 0.12, z + 0.12, 0x3a1410, SK.plain);
      }
      // The gate's counterweighted mechanism.
      g.box(-0.3, 0.3, 0, 1.4, 0.35, 0.85, 0x8a8a86, SK.plain);
      g.place(null);
      const holder = new THREE.Group();
      holder.position.set(wp.x, y0, wp.z);
      holder.rotation.y = yaw;
      for (const [z, list] of [[-0.42, lensA], [0.42, lensB]] as const) {
        const lm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.22), LENS);
        lm.position.set(-0.2, 2.4, z);
        lm.visible = false;
        holder.add(lm);
        list.push(lm);
      }
      // The boom: red and white, from the pivot out across the lane.
      const bg = new PGeo();
      const L = 7;
      for (let k = 0; k < 8; k++) bg.box(-0.06, 0.06, -0.07, 0.07, -0.25 - (k + 1) * (L / 8), -0.25 - k * (L / 8), k % 2 ? 0xf2f2ee : 0xc8241c, SK.plain);
      bg.box(-0.12, 0.12, -0.12, 0.12, -0.3, 0.6, 0x3a3a3a, SK.plain);
      const boom = new THREE.Group();
      boom.add(bg.mesh(true)!);
      boom.position.set(0, 1.1, 0.6);
      boom.rotation.x = Math.PI / 2;
      holder.add(boom);
      booms.push(boom);
      group.add(holder);
    }
    const m = g.mesh(true);
    if (m) group.add(m);
    xings.push({ s: q.s, i: q.i, stopS, booms, lensA, lensB, down: 0, want: false, clearT: 0 });
  }

  // ---- The trains ----
  let train: Train | null = null;
  let trains = 0;
  let nextAt = 0;
  let uc = -1;
  let ucT = 0;
  let rode = { car: -1, n: 0, last: -9 };
  const saidOf = new Set<string>();
  const V = new THREE.Vector3();
  const sp: [number, number] = [0, 0];

  /** Is a world point on screen in the windows (where a train appearing would be seen pop in)? */
  const inView = (x: SightCtx, P: THREE.Vector3) => {
    const q = x.screen(P.x, P.y, P.z, sp);
    return !!q && q[0] > -100 && q[0] < 1444 && q[1] > -50 && q[1] < 806;
  };

  const spawn = (x: SightCtx): void => {
    const car = x.car;
    const tr = new RNG(rail.seed + trains * 7919 + 13);
    const night = car.night > 0.5;
    const passenger = tr.chance(night ? 0.5 : 0.3);
    const crossAhead = xings.find((q) => q.s > car.s + 220 && q.s < car.s + 900);
    const along = car.s > rail.sa - 300 && car.s < rail.sb - 150;
    let dir: 1 | -1;
    let u: number;
    let v: number;
    let mode: Train['mode'];
    if (crossAhead && tr.chance(trains === 0 ? 0.85 : 0.5)) {
      // Due at the crossing about when the car comes up to it.
      dir = tr.chance(0.5) ? 1 : -1;
      v = tr.range(15, 21);
      const eta = Math.max(6, (crossAhead.s - 70 - car.s) / Math.max(10, car.speed));
      u = crossAhead.i - (dir * (v * (eta - 2))) / RAIL_STEP;
      mode = 'run';
    } else if (along && tr.chance(0.65)) {
      // From behind: it will catch the car up and run beside it.
      dir = 1;
      v = Math.max(10, car.speed + 4);
      u = uc - 350 / RAIL_STEP;
      mode = 'catch';
    } else if (along) {
      dir = -1;
      v = tr.range(17, 23);
      u = Math.min(n - 1, uc + 950 / RAIL_STEP);
      mode = 'run';
    } else return;
    u = clamp(u, 0, n - 1);
    // Never pop into view: start further off if it would be seen.
    line.at(u, V);
    for (let k = 0; k < 40 && inView(x, V); k++) {
      u = clamp(u - (dir * 40) / RAIL_STEP, 0, n - 1);
      line.at(u, V);
    }
    train = new Train(trains++, dir, u, v, mode, tr, lv, passenger, group);
  };

  const sight: Sight = {
    kind: 'railway',
    from: rail.s0,
    to: rail.s1,
    update(x: SightCtx) {
      const car = x.car;
      const t = x.t;
      const dt = x.dt;
      // Where the car is along the line.
      if ((ucT -= dt) <= 0 || uc < 0) {
        ucT = 0.25;
        uc = line.nearest(car.x, car.z, uc);
      }
      // Build what's near, take down what's far behind (a couple of sections a frame at most).
      let built = 0;
      for (let k = 0; k * SAMPLES_PER_SECTION < n - 1; k++) {
        const mid = Math.min(n - 1, k * SAMPLES_PER_SECTION + SAMPLES_PER_SECTION / 2);
        const d = Math.hypot(rail.X[mid] - car.x, rail.Z[mid] - car.z);
        const has = sections.has(k);
        if (!has && d < BUILD_R && built < 2) {
          buildSection(k);
          built++;
        } else if (has && d > DROP_R) {
          for (const o of sections.get(k)!) {
            o.removeFromParent();
            (o as THREE.Mesh).geometry?.dispose();
          }
          sections.delete(k);
        }
      }
      // A train now and then while the car is by the line.
      if (!train && t > nextAt && car.s > rail.s0 + 100 && car.s < rail.s1 - 300) spawn(x);
      const tr = train as Train | null;
      if (tr) {
        // Its speed: pacing the car for a while, then drawing ahead or falling back; or just running.
        const rel = (tr.u - uc) * RAIL_STEP * tr.dir;
        tr.modeT += dt;
        if (tr.mode === 'catch') {
          tr.target = car.speed + clamp(-rel * 0.05, 4, 13);
          if (rel > 60) (tr.mode = 'pace'), (tr.modeT = 0);
        } else if (tr.mode === 'pace') {
          // (The engine well ahead, so the cars' roofs are the ones going by the hand.)
          tr.target = car.speed + clamp((95 - rel) * 0.1, -2, 2);
          if (tr.modeT > 16 + (tr.no % 3) * 4) {
            tr.mode = 'leave';
            tr.modeT = 0;
            tr.target = tr.no % 2 ? car.speed + 6 : Math.max(8, car.speed - 6);
          }
        } else if (tr.mode === 'leave') tr.target = tr.no % 2 ? Math.max(tr.target, car.speed + 5) : tr.target;
        tr.target = clamp(tr.target, 8, 31);
        tr.v += clamp(tr.target - tr.v, -0.7 * dt, 0.7 * dt);
        tr.u += (tr.dir * tr.v * dt) / RAIL_STEP;
        tr.place(line, dt, t);
        // Gone: off the end of the line, or far away behind.
        const lo = Math.min(tr.u, tr.rear);
        const hi = Math.max(tr.u, tr.rear);
        const far = Math.min(Math.abs(lo - uc), Math.abs(hi - uc)) * RAIL_STEP;
        if (lo > n - 1 || hi < 0 || (far > 1300 && !(uc > lo && uc < hi))) {
          tr.dispose();
          train = null;
          nextAt = t + 25 + ((tr.no * 37) % 40);
        }
      }
      // ---- The crossings: lights and gates while a train is near; the car waits ----
      let bell = 0;
      for (const q of xings) {
        let want = false;
        const T = train as Train | null;
        if (T) {
          const dF = (q.i - T.u) * T.dir * RAIL_STEP;
          const dR = (q.i - T.rear) * T.dir * RAIL_STEP;
          if ((dF >= 0 && dF < Math.min(460, T.v * 24)) || (dF < 0 && dR > -4)) want = true;
          // The horn for the crossing, once.
          if (dF > 0 && dF < 420 && !T.hornAt.has(q.i)) {
            T.hornAt.add(q.i);
            trainSound.hornKind = 'crossing';
            trainSound.horn++;
          }
        }
        if (want) q.clearT = 2.5;
        else q.clearT -= dt;
        q.want = q.clearT > 0;
        q.down = clamp(q.down + (q.want ? dt / 5 : -dt / 4), 0, 1);
        const ang = (Math.PI / 2) * (1 - q.down * q.down * (3 - 2 * q.down));
        q.booms[0].rotation.x = ang;
        if (q.booms[1]) q.booms[1].rotation.x = ang;
        const flash = q.want || q.down > 0.02 ? Math.floor(t * 1.6) % 2 : -1;
        for (const l of q.lensA) l.visible = flash === 0;
        for (const l of q.lensB) l.visible = flash === 1;
        const toStop = q.stopS - car.s;
        if (flash >= 0 && toStop > -60 && toStop < 400) bell = Math.max(bell, 1 - Math.max(0, toStop) / 400);
        // The car waits at the line while the lights flash (if it can still stop there).
        if ((q.want || q.down > 0.05) && toStop > 0.5 && toStop < 300 && toStop > (car.speed * car.speed) / 8 - 2) limitSpeed('level crossing', stopSpeed(Math.max(0, toStop - 0.5)), 0.4, 0.25);
      }
      trainSound.bell = bell;
      // ---- Sound: the nearest train's wheels ----
      const T2 = train as Train | null;
      if (T2) {
        const lo = Math.min(T2.u, T2.rear);
        const hi = Math.max(T2.u, T2.rear);
        const off = uc < lo ? (lo - uc) * RAIL_STEP : uc > hi ? (uc - hi) * RAIL_STEP : 0;
        const d = Math.hypot(off, rail.D);
        trainSound.clatter = clamp(1 - d / 320, 0, 1) ** 1.6 * clamp(T2.v / 12, 0.3, 1.2);
        trainSound.rate = T2.v / 6.5;
        trainSound.pan = clamp(0.75 - (uc < lo ? -0.3 : uc > hi ? 0.3 : 0), -1, 1);
      } else trainSound.clatter = 0;
      // ---- Waving to the engineer ----
      const T3 = train as Train | null;
      if (T3 && x.tip) {
        const cu = T3.u - (T3.dir * 4.2) / RAIL_STEP;
        if (cu > 0 && cu < n - 1) {
          line.at(cu, V);
          const [lx, lz] = line.left(cu);
          V.x += lx * 1.45;
          V.z += lz * 1.45;
          V.y += 2.9;
          const dist = Math.hypot(V.x - car.x, V.z - car.z);
          const q = x.screen(V.x, V.y, V.z, sp);
          const seen = dist < 120 && !!q && x.see(V.x, V.y, V.z);
          T3.seenT = seen ? T3.seenT + dt : 0;
          const asked = x.mode === 'play' ? x.pose === 'wave' && seen : seen && dist < 110 && T3.seenT > 1.2;
          if (asked && t - T3.waveCool > 20 && T3.waves < 2) {
            T3.waveCool = t;
            if (x.mode !== 'play') x.wave();
            T3.wave();
            trainSound.hornKind = 'wave';
            trainSound.horn++;
            moment({ label: 'the engineer waves!', pts: 5, x: V.x, y: V.y + 0.6, z: V.z });
          }
        }
      }
      // ---- Riding the roofs: a point for every other car that passes under the fingers ----
      const T4 = train as Train | null;
      if (T4 && x.tip) {
        const rt = (window as unknown as { __rt?: { hand?: { handY: number }; hits?: { id: string; y: number }[] } }).__rt;
        const id = `train:roof:${T4.no}`;
        const hit = rt?.hits?.find((h) => h.id === id);
        const hy = rt?.hand?.handY ?? 9;
        if (hit && Math.abs(hit.y - hy) < 0.06) {
          // The car under the fingers: the one whose middle is nearest the fingertips' column.
          let best = -1;
          let bd = 1e9;
          for (let k = 0; k < T4.cars.length; k++) {
            const [f, r2] = T4.carEnds(k);
            const mu = (f + r2) / 2;
            if (Math.abs(mu - uc) * RAIL_STEP > 90) continue;
            line.at(mu, V);
            const q = x.screen(V.x, V.y + ROOF[T4.cars[k].kind], V.z, sp);
            if (!q) continue;
            const dd = Math.abs(q[0] - x.tip[0]);
            if (dd < bd) (bd = dd), (best = k);
          }
          if (best >= 0 && best !== rode.car) {
            rode.car = best;
            rode.n++;
            rode.last = t;
            const ck = T4.cars[best];
            const special = (ck.kind === 'caboose' || ck.kind === 'loco') && !saidOf.has(`${T4.no}:${best}`);
            if (special) saidOf.add(`${T4.no}:${best}`);
            if ((rode.n % 2 === 0 && ck.kind !== 'loco') || special) {
              const [f, r2] = T4.carEnds(best);
              line.at((f + r2) / 2, V);
              const [lx, lz] = line.left((f + r2) / 2);
              const y = V.y + ROOF[ck.kind] + 0.3;
              if (x.see(V.x + lx * 1.3, y, V.z + lz * 1.3)) moment({ label: rode.n >= 16 ? 'a whole train!' : WORD[ck.kind], pts: ck.kind === 'caboose' ? 3 : rode.n >= 16 ? 2 : 1, x: V.x + lx * 1.3, y, z: V.z + lz * 1.3 });
            }
          }
        } else if (t - rode.last > 1.5) rode = { car: -1, n: 0, last: rode.last };
      }
    },
    touchables(x, out) {
      // The cab's window and the roofs near the hand, and the telegraph wire's next pole.
      const T = train as Train | null;
      if (T) {
        for (let k = 0; k < T.cars.length; k += 2) {
          const [f, r2] = T.carEnds(k);
          const mu = (f + r2) / 2;
          if (Math.abs(mu - uc) * RAIL_STEP > 80) continue;
          line.at(mu, V);
          const q = x.screen(V.x, V.y + ROOF[T.cars[k].kind], V.z);
          if (q) out.push(q);
        }
      }
    },
    tracks(s: number): Track[] {
      if (uc < 0) return [];
      const carP = R.at(s);
      const oy = R.roadY(s);
      const out: Track[] = [];
      const P = new THREE.Vector3();
      // The telegraph wire (it plucks like a power line).
      const a = Math.max(0, uc - 30);
      const b = Math.min(n - 1, uc + 120);
      if (b > a && wireAt((a + b) / 2) !== null) {
        out.push({
          kind: 'wire',
          id: `tele:${p.index}`,
          rank: RANK.wire,
          from: a,
          to: b,
          step: 1,
          at(u: number, v: THREE.Vector3) {
            const y = wireAt(u);
            if (y === null) return false;
            const [lx, lz] = line.left(u);
            line.at(u, P);
            v.set(P.x + lx * WIRE_OFF - carP.x, y - oy, P.z + lz * WIRE_OFF - carP.z);
            return true;
          },
        });
      }
      // The roofs of the train going by.
      const T = train as Train | null;
      if (T) {
        const lo = Math.min(T.u, T.rear);
        const hi = Math.max(T.u, T.rear);
        if (uc > lo - 120 && uc < hi + 120) {
          // (Only the cars near the window: the line's samples within 220 m of the car.)
          const q0 = clamp((T.u - (uc + T.dir * 110)) * T.dir * RAIL_STEP, 0, T.len);
          const q1 = clamp((T.u - (uc - T.dir * 110)) * T.dir * RAIL_STEP, 0, T.len);
          out.push({
            kind: 'bridge',
            id: `train:roof:${T.no}`,
            rank: RANK.bridge,
            from: Math.min(q0, q1),
            to: Math.max(q0, q1),
            step: 1.5,
            at(q: number, v: THREE.Vector3) {
              let c: Car | null = null;
              for (const k of T.cars) {
                if (q < k.off + 0.3) break;
                if (q <= k.off + k.len - 0.3) c = k;
              }
              if (!c) return false;
              const u = T.u - (T.dir * q) / RAIL_STEP;
              if (u < 0 || u > n - 1 || Math.abs(u - uc) > 110) return false;
              line.at(u, P);
              const [lx, lz] = line.left(u);
              v.set(P.x + lx * 1.35 - carP.x, P.y + ROOF[c.kind] - oy, P.z + lz * 1.35 - carP.z);
              return true;
            },
          });
        }
      }
      return out;
    },
    dispose() {
      (train as Train | null)?.dispose();
      train = null;
      group.removeFromParent();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh || (o as THREE.LineSegments).isLineSegments) {
          if (!(m as THREE.InstancedMesh).isInstancedMesh) m.geometry?.dispose();
        }
      });
      trainSound.clatter = 0;
      trainSound.bell = 0;
    },
  };
  // (For testing: the line, the crossings and the train.)
  Object.assign(window, { __train: { rail, xings, get train() { return train; }, get uc() { return uc; }, spawnNow: () => (nextAt = 0) } });
  return sight;
}

