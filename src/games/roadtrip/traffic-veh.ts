// The vehicles on the road: sedans, hatchbacks, estates, SUVs, pickups, minivans,
// delivery and micro vans, box trucks and semis (long-nosed in America, flat-fronted
// cab-overs in Europe and China), buses and yellow school buses, motorhomes,
// motorbikes and scooters with riders, farm tractors and hay wagons.
//
// Bodies are smooth lofted hulls (traffic-geo.ts `hull`): a rounded cross-section
// with a sill, waist line, glass leaning in to a rounded roof, pillars, windscreen
// and rear window by span. Round them out: wheel wells and arch lips, tyres with
// rims (the shader turns and blurs the spokes), lamps in pods, grilles, bumpers,
// mirrors, door handles and number plates. Built facing +x (front), y up, z right.
//
// Geometry is cached per kind, zone and variant; the colour of the paint (vertex
// colour white = "body colour"), the wheels' turn, the brake and indicator lamps are
// each vehicle's own material uniforms (vehicle-mat.ts).
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { PGeo, SK, HSt } from './traffic-geo';
import { vehicleMaterial, vehU } from './vehicle-mat';

export type VehicleKind =
  | 'sedan'
  | 'hatch'
  | 'estate'
  | 'suv'
  | 'pickup'
  | 'minivan'
  | 'van'
  | 'microvan'
  | 'truck'
  | 'semi'
  | 'trailer'
  | 'bus'
  | 'schoolbus'
  | 'camper'
  | 'moto'
  | 'scooter'
  | 'tractor'
  | 'wagon';

/** Where in the world: decides truck noses, plates and what's common on the road. */
export type Zone = 'us' | 'eu' | 'cn';
export function zoneOf(region: string): Zone {
  if (/china|tibet/i.test(region)) return 'cn';
  if (/alps|mediterr|wine|scandin/i.test(region)) return 'eu';
  return 'us';
}

type V3 = [number, number, number];
interface Look {
  seams: [number, number, number, number];
  belt: number;
  seats: [number, number];
  metal: number;
  dirt: number;
  plate: number;
  ink: number;
}
export interface Built {
  /** Cached geometry (shared between vehicles of the same kind and variant: never dispose; call release() instead). */
  geometry: THREE.BufferGeometry;
  /** Bumper to bumper, and the front and rear lamp positions (in its frame). */
  len: number;
  front: V3[];
  rear: V3[];
  /** The front axle and the middle of the rear ones (x, in its frame): what follows the lane, the rest of it with them. */
  axles: [number, number];
  /** Towed: where it is hitched to what goes before it (x, in its own frame). */
  pin: number;
  /** A flashing beacon on top, if any. */
  beacon?: V3;
  paint: number;
  look: Look;
  /** A new mesh of this vehicle with its own material. */
  mesh(shadows?: boolean): THREE.Mesh;
  /** The vehicle is gone (once is enough): its shape may be freed when nothing else uses it. */
  release(): void;
}

export const BODY = 0xffffff; // vertex colour that takes the vehicle's paint
const CARS = [0x8c2a24, 0x2f4d78, 0xc9c6bb, 0x2c2e31, 0x9a9fa3, 0x41694c, 0xbf9e48, 0x6a4a35, 0xa7432c, 0x56627a, 0xd5d1c4, 0xe9e7e2, 0x1d2a3a, 0x7a7f84];
const METALLIC = new Set([0x9a9fa3, 0x56627a, 0x2c2e31, 0x7a7f84, 0x1d2a3a, 0xc9c6bb]);
const TRUCKS = [0xe4e1d8, 0x2f5f8f, 0xb5322a, 0xd8b038, 0x5a7d50, 0xcfcac0, 0x1f2a36];
const TRACTORS = [0x2f7b34, 0xb02a22, 0x2a5c9a, 0xcf6a22];
const TRIM = 0x1c1c1e;
const RUB = 0x101011;
const CHROME = 0xd0d4d8;
const RIM = 0xb8bcc0;

interface Lamps {
  front: V3[];
  rear: V3[];
}
type Part = { g: PGeo; L: number; l: Lamps; look: Partial<Look>; beacon?: V3; pin?: number };

// ---- Shared parts (exported for car-body.ts) ----------------------------------------------

/** Wheels on both sides at these x: well, lip, tyre. */
export function wheelSet(g: PGeo, xs: number[], r: number, hw: number, yb: number, tw = 0.22, rim: number = RIM, rimK = 0.62, archPaint: number = BODY): void {
  g.axles = [xs[0], xs.slice(1).reduce((a, x) => a + x, 0) / (xs.length - 1)];
  for (const x of xs)
    for (const s of [1, -1] as const) {
      g.arch(x, r, r + 0.06, s * (hw + 0.02), s, yb, archPaint);
      g.tyre(x, r, s * (hw + 0.05), r, tw, s, rim, rimK);
    }
}

/** Head lamps, indicators, tail lamps; returns where the glows go. */
export function lampSet(g: PGeo, o: { fx: number; fy: number; fz: number; fw: number; fh: number; rx: number; ry: number; rz: number; rw: number; rh: number; zone?: Zone }): Lamps {
  const front: V3[] = [];
  const rear: V3[] = [];
  for (const s of [1, -1]) {
    if (o.fw > 0.01) {
      const z0 = s * o.fz - o.fw / 2;
      const z1 = s * o.fz + o.fw / 2;
      g.rbox(o.fx - 0.16, o.fx, o.fy - o.fh / 2, o.fy + o.fh / 2, z0, z1, 0.03, RUB, SK.rubber, SK.rubber, SK.head);
      // Indicator at the outer lower corner.
      const zo = s > 0 ? z1 : z0;
      g.rbox(o.fx - 0.13, o.fx - 0.005, o.fy - o.fh / 2 - 0.05, o.fy - o.fh / 2 - 0.005, Math.min(zo, zo - s * 0.14), Math.max(zo, zo - s * 0.14), 0.015, RUB, SK.rubber, SK.rubber, SK.ind);
      front.push([o.fx + 0.1, o.fy, s * o.fz]);
    }
    if (o.rw > 0.01) {
      const r0 = s * o.rz - o.rw / 2;
      const r1 = s * o.rz + o.rw / 2;
      g.rbox(o.rx, o.rx + 0.14, o.ry - o.rh / 2, o.ry + o.rh / 2, r0, r1, 0.025, RUB, SK.rubber, SK.tail, SK.rubber);
      // Rear indicator: amber in Europe and China; America uses the red lamp itself.
      if (o.zone !== 'us') {
        const ri = s > 0 ? r0 : r1;
        g.rbox(o.rx + 0.004, o.rx + 0.12, o.ry - o.rh / 2 + 0.01, o.ry + o.rh / 2 - 0.01, Math.min(ri, ri + s * 0.09), Math.max(ri, ri + s * 0.09), 0.015, RUB, SK.rubber, SK.ind, SK.rubber);
      }
      rear.push([o.rx - 0.1, o.ry, s * o.rz]);
    }
  }
  return { front, rear };
}

export function plate(g: PGeo, x: number, y: number, facing: 1 | -1, zone: Zone, big = false): void {
  const w = zone === 'eu' ? 0.52 : zone === 'cn' ? 0.44 : 0.31;
  const h = zone === 'eu' ? 0.11 : zone === 'cn' ? 0.14 : 0.155;
  const k = big ? 1.15 : 1;
  const x0 = facing > 0 ? x : x - 0.016;
  g.box(x0, x0 + 0.016, y - (h * k) / 2, y + (h * k) / 2, (-w * k) / 2, (w * k) / 2, 0xffffff, SK.plate);
  // A dark frame behind it.
  g.box(x0 - facing * 0.01, x0 + 0.016 - facing * 0.01, y - (h * k) / 2 - 0.012, y + (h * k) / 2 + 0.012, (-w * k) / 2 - 0.012, (w * k) / 2 + 0.012, RUB, SK.rubber);
}

export function mirrors(g: PGeo, x: number, y: number, hw: number, size = 1, color: number = BODY): void {
  for (const s of [1, -1]) {
    const z0 = s > 0 ? hw + 0.02 : -hw - 0.2 * size;
    const z1 = s > 0 ? hw + 0.2 * size : -hw - 0.02;
    g.rbox(x - 0.06 * size, x + 0.05 * size, y - 0.06 * size, y + 0.06 * size, z0, z1, 0.03 * size, color, color === BODY ? SK.paint : SK.plain, SK.glass, color === BODY ? SK.paint : SK.plain);
    g.box(x - 0.02, x + 0.02, y - 0.05, y - 0.02, Math.min(s * (hw - 0.02), s * (hw + 0.05)), Math.max(s * (hw - 0.02), s * (hw + 0.05)), RUB, SK.rubber);
  }
}

export function handles(g: PGeo, xs: number[], y: number, hw: number, color: number = CHROME): void {
  for (const x of xs) for (const s of [1, -1]) g.rbox(x - 0.1, x + 0.1, y - 0.018, y + 0.018, s > 0 ? hw - 0.01 : -hw - 0.006, s > 0 ? hw + 0.006 : -hw + 0.01, 0.008, color, color === CHROME ? SK.chrome : SK.paint);
}

export function bumper(g: PGeo, x0: number, x1: number, y0: number, y1: number, hw: number, color: number = BODY, lip = true): void {
  g.rbox(x0, x1, y0, y1, -hw, hw, 0.06, color, color === BODY ? SK.paint : color === CHROME ? SK.chrome : SK.plain);
  if (lip) g.rbox(x0 + 0.02, x1 - 0.02, y0 - 0.05, y0 + 0.02, -hw + 0.08, hw - 0.08, 0.02, RUB, SK.rubber);
}

export function grille(g: PGeo, x: number, y0: number, y1: number, hw: number, frame: number = CHROME): void {
  g.box(x - 0.05, x + 0.008, y0, y1, -hw, hw, 0x2a2c2e, SK.grille);
  g.rbox(x - 0.04, x + 0.016, y1 - 0.012, y1 + 0.012, -hw - 0.01, hw + 0.01, 0.008, frame, frame === CHROME ? SK.chrome : SK.paint);
}

export function rails(g: PGeo, x0: number, x1: number, y: number, z: number): void {
  for (const s of [1, -1]) g.rbox(x0, x1, y, y + 0.04, s * z - 0.025, s * z + 0.025, 0.015, 0x2a2a2c, SK.plain);
}

export function exhaust(g: PGeo, x: number, z: number): void {
  g.rbox(x - 0.06, x + 0.25, 0.2, 0.27, z - 0.035, z + 0.035, 0.03, CHROME, SK.chrome, SK.rubber, SK.chrome);
}

// ---- Passenger cars ------------------------------------------------------------------

function sedan(z: Zone, v: number): Part {
  const g = new PGeo();
  const L = 4.6;
  const f = L / 2;
  const st: HSt[] = [
    { x: -f, yb: 0.44, belt: 0.74, top: 0.8, hw: 0.8, hwt: 0.74, n: 1 },
    { x: -f + 0.1, yb: 0.32, belt: 0.86, top: 0.9, hw: 0.88, hwt: 0.82 },
    { x: -1.78, yb: 0.3, belt: 0.92, top: 0.97, hw: 0.9, hwt: 0.84, role: 'rw', n: 3 },
    { x: -0.95, yb: 0.3, belt: 0.95, top: 1.4, hw: 0.9, hwt: 0.69, role: 'cabin', n: 2 },
    { x: -0.03, yb: 0.3, belt: 0.96, top: 1.44, hw: 0.91, hwt: 0.71, role: 'bpillar', n: 1 },
    { x: 0.07, yb: 0.3, belt: 0.96, top: 1.44, hw: 0.91, hwt: 0.71, role: 'cabin', n: 1 },
    { x: 0.45, yb: 0.3, belt: 0.96, top: 1.43, hw: 0.91, hwt: 0.71, role: 'ws', n: 3 },
    { x: 1.25, yb: 0.3, belt: 0.93, top: 0.97, hw: 0.9, hwt: 0.84 },
    { x: 2.05, yb: 0.32, belt: 0.86, top: 0.89, hw: 0.88, hwt: 0.8, n: 1 },
    { x: f, yb: 0.42, belt: 0.7, top: 0.73, hw: 0.8, hwt: 0.72 },
  ];
  g.hull(st, BODY, SK.paint);
  wheelSet(g, [1.45, -1.42], 0.33, 0.9, 0.3, 0.22, v % 2 ? RIM : 0x8a8e92);
  const l = lampSet(g, { fx: f + 0.02, fy: 0.64, fz: 0.6, fw: 0.34, fh: 0.12, rx: -f - 0.03, ry: 0.74, rz: 0.62, rw: 0.32, rh: 0.12, zone: z });
  grille(g, f + 0.02, 0.48, 0.62, 0.34);
  bumper(g, f - 0.12, f + 0.1, 0.3, 0.5, 0.86);
  bumper(g, -f - 0.1, -f + 0.12, 0.3, 0.52, 0.86);
  plate(g, f + 0.1, 0.4, 1, z);
  plate(g, -f - 0.04, 0.62, -1, z);
  mirrors(g, 1.12, 1.02, 0.9);
  handles(g, [0.3, -0.72], 0.9, 0.9, v === 2 ? BODY : CHROME);
  exhaust(g, -f - 0.05, -0.5);
  return { g, L, l, look: { seams: [1.08, 0.02, -1.0, 1.22], belt: 0.96, seats: [0.2, -0.72] } };
}

function hatch(z: Zone, v: number): Part {
  const g = new PGeo();
  const L = 4.0;
  const f = L / 2;
  const st: HSt[] = [
    { x: -f, yb: 0.42, belt: 0.92, top: 0.98, hw: 0.82, hwt: 0.74, role: 'rw', n: 1 },
    { x: -f + 0.28, yb: 0.32, belt: 0.95, top: 1.44, hw: 0.86, hwt: 0.68, role: 'pillar', n: 1 },
    { x: -1.12, yb: 0.3, belt: 0.95, top: 1.47, hw: 0.86, hwt: 0.7, role: 'cabin', n: 2 },
    { x: -0.18, yb: 0.3, belt: 0.95, top: 1.48, hw: 0.86, hwt: 0.7, role: 'bpillar', n: 1 },
    { x: -0.08, yb: 0.3, belt: 0.95, top: 1.48, hw: 0.86, hwt: 0.7, role: 'cabin', n: 1 },
    { x: 0.35, yb: 0.3, belt: 0.95, top: 1.47, hw: 0.86, hwt: 0.7, role: 'ws', n: 3 },
    { x: 1.15, yb: 0.3, belt: 0.9, top: 0.94, hw: 0.86, hwt: 0.8 },
    { x: 1.8, yb: 0.32, belt: 0.82, top: 0.85, hw: 0.84, hwt: 0.76, n: 1 },
    { x: f, yb: 0.42, belt: 0.68, top: 0.72, hw: 0.78, hwt: 0.7 },
  ];
  g.hull(st, BODY, SK.paint);
  wheelSet(g, [1.28, -1.25], 0.31, 0.86, 0.3, 0.2, v % 2 ? RIM : 0x3a3c40, 0.6);
  const l = lampSet(g, { fx: f + 0.02, fy: 0.64, fz: 0.56, fw: 0.3, fh: 0.12, rx: -f - 0.02, ry: 0.86, rz: 0.66, rw: 0.18, rh: 0.2, zone: z });
  grille(g, f + 0.02, 0.46, 0.58, 0.3, z === 'eu' ? BODY : CHROME);
  bumper(g, f - 0.12, f + 0.1, 0.3, 0.5, 0.82);
  bumper(g, -f - 0.1, -f + 0.12, 0.3, 0.52, 0.82);
  plate(g, f + 0.1, 0.4, 1, z);
  plate(g, -f - 0.03, 0.66, -1, z);
  mirrors(g, 1.0, 1.0, 0.86);
  handles(g, [0.18, -0.9], 0.88, 0.86, BODY);
  exhaust(g, -f - 0.05, -0.45);
  return { g, L, l, look: { seams: [1.0, -0.13, -1.15, 1.12], belt: 0.95, seats: [0.1, -0.9] } };
}

/** An estate (station wagon) or an SUV: a long roof to a near-upright tailgate. */
function longRoof(z: Zone, v: number, suv: boolean): Part {
  const g = new PGeo();
  const L = suv ? 4.7 : 4.75;
  const f = L / 2;
  const up = suv ? 0.2 : 0;
  const yb = suv ? 0.48 : 0.3;
  const hw = suv ? 0.95 : 0.9;
  const T = 1.48 + up * 1.4;
  const st: HSt[] = [
    { x: -f, yb: yb + 0.12, belt: 1.0 + up, top: 1.06 + up, hw: hw - 0.08, hwt: hw - 0.16, role: 'rwq', n: 1 },
    { x: -f + 0.14, yb, belt: 0.98 + up, top: T - 0.03, hw, hwt: hw - 0.2, role: 'pillar', n: 1 },
    { x: -f + 0.42, yb, belt: 0.97 + up, top: T - 0.01, hw, hwt: hw - 0.2, role: 'cabin', n: 1 },
    { x: -1.25, yb, belt: 0.96 + up, top: T, hw, hwt: hw - 0.2, role: 'pillar', n: 1 },
    { x: -1.15, yb, belt: 0.96 + up, top: T, hw, hwt: hw - 0.2, role: 'cabin', n: 2 },
    { x: -0.15, yb, belt: 0.96 + up, top: T, hw, hwt: hw - 0.2, role: 'bpillar', n: 1 },
    { x: -0.05, yb, belt: 0.96 + up, top: T, hw, hwt: hw - 0.2, role: 'cabin', n: 1 },
    { x: 0.45, yb, belt: 0.96 + up, top: T - 0.01, hw, hwt: hw - 0.2, role: 'ws', n: 3 },
    { x: 1.3, yb, belt: 0.93 + up, top: 0.98 + up, hw, hwt: hw - 0.06 },
    { x: 2.1, yb: yb + 0.02, belt: 0.87 + up, top: 0.9 + up, hw: hw - 0.02, hwt: hw - 0.1, n: 1 },
    { x: f, yb: yb + 0.12, belt: 0.72 + up, top: 0.75 + up, hw: hw - 0.1, hwt: hw - 0.18 },
  ];
  g.hull(st, BODY, SK.paint);
  const r = suv ? 0.38 : 0.33;
  wheelSet(g, [1.5, -1.45], r, hw, yb, suv ? 0.26 : 0.22, v % 2 ? RIM : 0x6a6e72, suv ? 0.58 : 0.62, suv && v === 1 ? RUB : BODY);
  const l = lampSet(g, { fx: f + 0.02, fy: 0.68 + up, fz: hw - 0.3, fw: 0.34, fh: 0.13, rx: -f - 0.02, ry: 0.92 + up, rz: hw - 0.2, rw: 0.16, rh: 0.26, zone: z });
  grille(g, f + 0.02, 0.48 + up, 0.66 + up, 0.38);
  bumper(g, f - 0.12, f + 0.1, 0.3 + up, 0.52 + up, hw - 0.04, suv ? 0x3a3a3c : BODY);
  bumper(g, -f - 0.1, -f + 0.12, 0.3 + up, 0.55 + up, hw - 0.04, suv ? 0x3a3a3c : BODY);
  plate(g, f + 0.1, 0.42 + up, 1, z);
  plate(g, -f - 0.03, 0.72 + up, -1, z);
  mirrors(g, 1.18, 1.04 + up, hw);
  handles(g, [0.3, -0.75], 0.9 + up, hw);
  if (suv || v === 0) rails(g, -f + 0.25, 0.3, T + 0.02, hw - 0.32);
  exhaust(g, -f - 0.05, -0.5);
  return { g, L, l, look: { seams: [1.12, -0.1, -1.06, 1.28], belt: 0.96 + up, seats: [0.2, -0.75] } };
}

function pickup(z: Zone, v: number): Part {
  const g = new PGeo();
  const L = 5.5;
  const f = L / 2;
  const hw = 0.98;
  const yb = 0.5;
  const st: HSt[] = [
    { x: -0.45, yb, belt: 1.12, top: 1.84, hw, hwt: 0.84, role: 'pillar', n: 1 },
    { x: -0.32, yb, belt: 1.12, top: 1.84, hw, hwt: 0.84, role: 'cabin', n: 1 },
    { x: 0.42, yb, belt: 1.12, top: 1.85, hw, hwt: 0.84, role: 'bpillar', n: 1 },
    { x: 0.52, yb, belt: 1.12, top: 1.85, hw, hwt: 0.84, role: 'cabin', n: 1 },
    { x: 1.08, yb, belt: 1.12, top: 1.84, hw, hwt: 0.84, role: 'ws', n: 3 },
    { x: 1.72, yb, belt: 1.12, top: 1.18, hw, hwt: 0.92 },
    { x: 2.6, yb, belt: 1.1, top: 1.14, hw, hwt: 0.92, n: 1 },
    { x: f, yb: 0.56, belt: 1.04, top: 1.08, hw: 0.95, hwt: 0.88 },
  ];
  g.hull(st, BODY, SK.paint);
  // The cab's back window.
  g.box(-0.47, -0.44, 1.2, 1.62, -0.6, 0.6, 0x111214, SK.glass);
  // The bed: floor, sides, the tailgate with its handle.
  g.box(-f + 0.05, -0.5, 0.72, 0.82, -hw + 0.08, hw - 0.08, 0x2a2a2c, SK.plain);
  for (const s of [1, -1]) g.rbox(-f + 0.05, -0.48, yb, 1.12, s > 0 ? hw - 0.07 : -hw, s > 0 ? hw : -hw + 0.07, 0.03, BODY, SK.paint);
  g.rbox(-f, -f + 0.08, 0.6, 1.1, -hw, hw, 0.03, BODY, SK.paint);
  g.rbox(-f - 0.015, -f + 0.01, 0.98, 1.03, -0.15, 0.15, 0.01, CHROME, SK.chrome);
  const r = 0.4;
  wheelSet(g, [1.95, -1.72], r, hw, yb, 0.27, v === 0 ? CHROME : RIM, 0.58);
  const l = lampSet(g, { fx: f + 0.02, fy: 0.88, fz: 0.68, fw: 0.3, fh: 0.18, rx: -f - 0.03, ry: 0.92, rz: 0.9, rw: 0.12, rh: 0.3, zone: z });
  grille(g, f + 0.02, 0.62, 0.98, 0.5, v === 1 ? BODY : CHROME);
  bumper(g, f - 0.1, f + 0.14, 0.42, 0.62, hw - 0.02, CHROME, false);
  bumper(g, -f - 0.14, -f + 0.04, 0.42, 0.6, hw - 0.04, CHROME, false);
  plate(g, f + 0.14, 0.52, 1, z);
  plate(g, -f - 0.02, 0.86, -1, z);
  mirrors(g, 1.42, 1.25, hw, 1.2);
  handles(g, [0.7, -0.05], 1.05, hw);
  return { g, L, l, look: { seams: [1.6, 0.47, -0.44, 1.68], belt: 1.12, seats: [0.62, -0.2], dirt: 0.55 } };
}

/** A minivan: short bonnet, a long glasshouse, sliding doors. */
function minivan(z: Zone, v: number): Part {
  const g = new PGeo();
  const L = 5.0;
  const f = L / 2;
  const hw = 0.95;
  const yb = 0.34;
  const st: HSt[] = [
    { x: -f, yb: yb + 0.1, belt: 1.02, top: 1.1, hw: hw - 0.08, hwt: 0.78, role: 'rwq', n: 1 },
    { x: -f + 0.12, yb, belt: 1.0, top: 1.68, hw, hwt: 0.76, role: 'pillar', n: 1 },
    { x: -f + 0.4, yb, belt: 1.0, top: 1.72, hw, hwt: 0.76, role: 'cabin', n: 1 },
    { x: -1.2, yb, belt: 1.0, top: 1.74, hw, hwt: 0.76, role: 'pillar', n: 1 },
    { x: -1.1, yb, belt: 1.0, top: 1.74, hw, hwt: 0.76, role: 'cabin', n: 2 },
    { x: 0.0, yb, belt: 1.0, top: 1.74, hw, hwt: 0.76, role: 'bpillar', n: 1 },
    { x: 0.1, yb, belt: 1.0, top: 1.73, hw, hwt: 0.76, role: 'cabin', n: 1 },
    { x: 0.6, yb, belt: 1.0, top: 1.7, hw, hwt: 0.76, role: 'ws', n: 3 },
    { x: 1.75, yb, belt: 0.96, top: 1.02, hw, hwt: 0.86 },
    { x: 2.3, yb: yb + 0.04, belt: 0.88, top: 0.92, hw: hw - 0.03, hwt: 0.82, n: 1 },
    { x: f, yb: yb + 0.12, belt: 0.74, top: 0.78, hw: hw - 0.1, hwt: 0.76 },
  ];
  g.hull(st, BODY, SK.paint);
  wheelSet(g, [1.75, -1.55], 0.34, hw, yb, 0.22, v ? RIM : 0x6a6e72);
  const l = lampSet(g, { fx: f + 0.02, fy: 0.7, fz: 0.62, fw: 0.36, fh: 0.14, rx: -f - 0.02, ry: 0.95, rz: 0.78, rw: 0.14, rh: 0.3, zone: z });
  grille(g, f + 0.02, 0.5, 0.66, 0.36);
  bumper(g, f - 0.12, f + 0.1, 0.32, 0.54, hw - 0.04);
  bumper(g, -f - 0.1, -f + 0.12, 0.32, 0.56, hw - 0.04);
  plate(g, f + 0.1, 0.44, 1, z);
  plate(g, -f - 0.03, 0.76, -1, z);
  mirrors(g, 1.55, 1.08, hw);
  handles(g, [0.5, -0.2], 0.92, hw);
  // The sliding door's rail under the rear window.
  for (const s of [1, -1]) g.box(-1.8, -0.4, 1.0, 1.02, s > 0 ? hw - 0.01 : -hw - 0.012, s > 0 ? hw + 0.012 : -hw + 0.01, RUB, SK.rubber);
  return { g, L, l, look: { seams: [1.7, 0.05, -1.15, 1.78], belt: 1.0, seats: [0.35, -0.6] } };
}

/** A tall delivery van (high roof, panel sides) or a Chinese micro van (small and boxy, glass all round). */
function boxVan(z: Zone, v: number, micro: boolean): Part {
  const g = new PGeo();
  const L = micro ? 3.9 : 5.9;
  const f = L / 2;
  const hw = micro ? 0.8 : 1.0;
  const yb = micro ? 0.32 : 0.42;
  const top = micro ? 1.85 : 2.55;
  const belt = micro ? 0.98 : 1.18;
  const st: HSt[] = micro
    ? [
        { x: -f, yb, belt, top: top - 0.05, hw, hwt: hw - 0.1, role: 'pillar', n: 1 },
        { x: -f + 0.12, yb, belt, top, hw, hwt: hw - 0.1, role: 'cabin', n: 1 },
        { x: -0.35, yb, belt, top, hw, hwt: hw - 0.1, role: 'bpillar', n: 1 },
        { x: -0.25, yb, belt, top, hw, hwt: hw - 0.1, role: 'cabin', n: 1 },
        { x: 0.95, yb, belt, top: top - 0.02, hw, hwt: hw - 0.1, role: 'ws', n: 2 },
        { x: 1.6, yb, belt: belt - 0.05, top: belt + 0.02, hw, hwt: hw - 0.06, n: 1 },
        { x: f, yb: yb + 0.08, belt: belt - 0.2, top: belt - 0.16, hw: hw - 0.05, hwt: hw - 0.12 },
      ]
    : [
        { x: -f, yb, belt, top: top - 0.03, hw, hwt: hw - 0.08, role: 'body', n: 1 },
        { x: -f + 0.1, yb, belt, top, hw, hwt: hw - 0.08, role: 'body', n: 1 },
        { x: 0.9, yb, belt, top, hw, hwt: hw - 0.08, role: 'pillar', n: 1 },
        { x: 1.0, yb, belt, top: top - 0.02, hw, hwt: hw - 0.08, role: 'cabin', n: 1 },
        { x: 1.45, yb, belt, top: top - 0.1, hw, hwt: hw - 0.1, role: 'ws', n: 3 },
        { x: 2.35, yb, belt: belt - 0.08, top: belt - 0.02, hw, hwt: hw - 0.08, n: 1 },
        { x: f, yb: yb + 0.1, belt: belt - 0.3, top: belt - 0.26, hw: hw - 0.06, hwt: hw - 0.14 },
      ];
  g.hull(st, BODY, SK.paint);
  const r = micro ? 0.29 : 0.36;
  wheelSet(g, micro ? [1.25, -1.2] : [2.05, -1.75], r, hw, yb, 0.2, micro ? 0x7a7e82 : 0x55595d, 0.58);
  const fy = micro ? 0.72 : 0.86;
  const l = lampSet(g, { fx: f + 0.02, fy, fz: hw - 0.25, fw: 0.28, fh: 0.16, rx: -f - 0.02, ry: micro ? 0.8 : 0.75, rz: hw - 0.1, rw: 0.12, rh: 0.3, zone: z });
  grille(g, f + 0.02, fy - 0.1, fy + 0.08, hw - 0.42, micro ? BODY : 0x2a2a2c);
  bumper(g, f - 0.1, f + 0.12, 0.3, 0.52, hw - 0.04, 0x3a3a3c);
  bumper(g, -f - 0.12, -f + 0.08, 0.3, 0.5, hw - 0.04, 0x3a3a3c);
  plate(g, f + 0.12, 0.42, 1, z);
  plate(g, -f - 0.03, 0.6, -1, z);
  mirrors(g, micro ? 1.0 : 1.6, belt + 0.12, hw, micro ? 1 : 1.3);
  handles(g, micro ? [0.6, -0.5] : [1.2], belt - 0.08, hw);
  if (!micro) {
    // The rear doors' seam, a sliding door's rail.
    g.box(-f - 0.012, -f - 0.004, yb + 0.1, top - 0.15, -0.01, 0.01, RUB, SK.rubber);
    for (const s of [1, -1]) g.box(-0.8, 0.7, top - 0.5, top - 0.48, s > 0 ? hw - 0.005 : -hw - 0.015, s > 0 ? hw + 0.015 : -hw + 0.005, RUB, SK.rubber);
  }
  void v;
  return { g, L, l, look: { seams: micro ? [0.9, -0.3, -1.2, -99] : [1.85, 0.95, -0.85, -99], belt, seats: micro ? [0.6, -0.6] : [1.3, 0], dirt: 0.45 } };
}

// ---- Trucks and buses --------------------------------------------------------------------

/** A truck cab, its front at xf: long-nosed in America, a flat-fronted cab-over elsewhere. */
function cab(g: PGeo, xf: number, zone: Zone, hw: number, tall: number): { len: number; l: Lamps; conv: boolean } {
  const conv = zone === 'us';
  const yb = 0.75;
  if (conv) {
    // Sleeper box, cab, long bonnet.
    const xb = xf - 5.2;
    const st: HSt[] = [
      { x: xb, yb, belt: 1.75, top: tall - 0.05, hw: hw - 0.05, hwt: hw - 0.15, role: 'pillar', n: 1 },
      { x: xb + 0.1, yb, belt: 1.75, top: tall, hw, hwt: hw - 0.12, role: 'body', n: 1 },
      { x: xb + 1.5, yb, belt: 1.75, top: tall, hw, hwt: hw - 0.12, role: 'pillar', n: 1 },
      { x: xb + 1.9, yb, belt: 1.75, top: tall - 0.3, hw, hwt: hw - 0.12, role: 'cabin', n: 1 },
      { x: xb + 2.55, yb, belt: 1.75, top: tall - 0.5, hw, hwt: hw - 0.15, role: 'ws', n: 2 },
      { x: xb + 3.05, yb, belt: 1.7, top: 1.82, hw: hw - 0.05, hwt: hw - 0.25 },
      { x: xf - 0.25, yb: 0.65, belt: 1.55, top: 1.62, hw: hw - 0.18, hwt: hw - 0.4, n: 1 },
      { x: xf, yb: 0.65, belt: 1.45, top: 1.5, hw: hw - 0.22, hwt: hw - 0.45 },
    ];
    g.hull(st, BODY, SK.paint);
    grille(g, xf + 0.03, 0.75, 1.45, hw - 0.5, CHROME);
    bumper(g, xf - 0.1, xf + 0.2, 0.45, 0.72, hw - 0.05, CHROME, false);
    mirrors(g, xb + 2.4, 2.2, hw, 1.8, CHROME);
    // Stacks behind the cab, fuel tanks under it.
    for (const s of [1, -1]) {
      g.post(xb + 0.15, s * (hw - 0.05), 0.075, 1.0, tall + 0.6, CHROME, SK.chrome, 8);
      g.rbox(xb + 1.6, xb + 2.8, 0.55, 1.08, s > 0 ? hw - 0.1 : -hw - 0.15, s > 0 ? hw + 0.15 : -hw + 0.1, 0.18, CHROME, SK.chrome);
    }
    const l = lampSet(g, { fx: xf + 0.02, fy: 1.08, fz: hw - 0.36, fw: 0.26, fh: 0.16, rx: 0, ry: 0, rz: 0, rw: 0, rh: 0, zone });
    return { len: 5.2, l, conv };
  }
  const xb = xf - 2.2;
  const st: HSt[] = [
    { x: xb, yb, belt: 1.65, top: tall - 0.05, hw: hw - 0.04, hwt: hw - 0.1, role: 'body', n: 1 },
    { x: xb + 0.1, yb, belt: 1.65, top: tall, hw, hwt: hw - 0.08, role: 'pillar', n: 1 },
    { x: xb + 0.6, yb, belt: 1.65, top: tall, hw, hwt: hw - 0.08, role: 'cabin', n: 1 },
    { x: xb + 1.75, yb, belt: 1.65, top: tall - 0.05, hw, hwt: hw - 0.1, role: 'ws', n: 2 },
    { x: xf, yb: yb + 0.05, belt: 1.25, top: 1.3, hw: hw - 0.02, hwt: hw - 0.12 },
  ];
  g.hull(st, BODY, SK.paint);
  grille(g, xf + 0.02, 0.95, 1.3, hw - 0.4, 0x2a2a2c);
  bumper(g, xf - 0.12, xf + 0.1, 0.45, 0.8, hw - 0.02, 0x3a3a3c, false);
  mirrors(g, xf - 0.3, 2.2, hw, 1.6, 0x2a2a2c);
  // A step under each door.
  for (const s of [1, -1]) g.box(xb + 0.1, xb + 0.75, 0.55, 0.61, s > 0 ? hw - 0.2 : -hw, s > 0 ? hw : -hw + 0.2, 0x2a2a2c, SK.plain);
  const l = lampSet(g, { fx: xf + 0.08, fy: 0.68, fz: hw - 0.3, fw: 0.32, fh: 0.14, rx: 0, ry: 0, rz: 0, rw: 0, rh: 0, zone });
  return { len: 2.2, l, conv };
}

function truck(z: Zone, v: number): Part {
  const g = new PGeo();
  const hw = 1.15;
  const L = z === 'us' ? 8.6 : 7.6;
  const f = L / 2;
  const c = cab(g, f, z, hw, 2.9);
  const boxC = [0xe4e1d8, 0xcfcac0, 0x9fb0b8, z === 'cn' ? 0x2f5f9f : 0xd8d4c8][v % 4];
  const xb = f - c.len - 0.15;
  // Chassis, the box with its ribs and a roller door.
  g.box(-f, f - 0.3, 0.6, 0.85, -hw + 0.25, hw - 0.25, TRIM, SK.plain);
  g.rbox(-f, xb, 0.95, 3.4, -hw - 0.03, hw + 0.03, 0.05, boxC, SK.paint, SK.paint, SK.paint);
  for (let x = -f + 0.6; x < xb - 0.3; x += 0.7) for (const s of [1, -1]) g.box(x, x + 0.06, 1.0, 3.35, s > 0 ? hw + 0.03 : -hw - 0.045, s > 0 ? hw + 0.045 : -hw - 0.03, boxC, SK.chrome);
  for (let y = 1.05; y < 3.3; y += 0.18) g.box(-f - 0.012, -f, y, y + 0.012, -hw + 0.08, hw - 0.08, 0x6a6e72, SK.plain);
  g.box(-f - 0.02, -f + 0.1, 0.65, 0.95, -hw, hw, 0x2a2a2c, SK.plain);
  const rearX = -f + 1.3;
  wheelSet(g, z === 'us' ? [f - 0.95, rearX, rearX + 1.25] : [f - 0.8, rearX + 0.3], 0.5, hw - 0.04, 0.85, 0.32, z === 'us' ? CHROME : 0xb0b4b8, 0.6, RUB);
  const r = lampSet(g, { fx: 0, fy: 0, fz: 0, fw: 0, fh: 0, rx: -f - 0.02, ry: 0.82, rz: hw - 0.2, rw: 0.22, rh: 0.12, zone: z });
  plate(g, f + (c.conv ? 0.2 : 0.12), 0.6, 1, z, true);
  plate(g, -f - 0.03, 0.75, -1, z, true);
  return { g, L, l: { front: c.l.front, rear: r.rear }, look: { seams: [99, 99, 99, -99], belt: 1.7, seats: [f - (c.conv ? 3.2 : 1.2), 0], dirt: 0.5 } };
}

/** An articulated lorry's tractor: the cab on its chassis, and the wheels under the trailer's pin. (It pulls a 'trailer'.) */
function semi(z: Zone): Part {
  const g = new PGeo();
  const hw = 1.25;
  const conv = z === 'us';
  const L = conv ? 6.6 : 3.4;
  const f = L / 2;
  const c = cab(g, f, z, hw, conv ? 3.6 : 3.7);
  g.box(-f, f - 0.3, 0.75, 1.05, -hw + 0.3, hw - 0.3, TRIM, SK.plain);
  wheelSet(g, [f - (conv ? 1.0 : 0.75), -f + 0.6, -f - 0.7], 0.52, hw - 0.04, 1.05, 0.34, conv ? CHROME : 0xb0b4b8, 0.6, RUB);
  plate(g, f + 0.2, 0.6, 1, z, true);
  return { g, L, l: { front: c.l.front, rear: [] }, look: { seams: [99, 99, 99, -99], belt: 1.7, seats: [f - (conv ? 3.0 : 1.0), 0], dirt: 0.55 } };
}

/** The trailer: a long ribbed box, the running gear, landing legs, rear doors with their bars. Its front lies over the tractor's rear wheels, on the pin. */
function trailer(z: Zone, v: number): Part {
  const g = new PGeo();
  const hw = 1.25;
  const L = 13.6;
  const f = L / 2;
  const tr = [0xe4e1d8, 0xcfcac0, 0xa9b4b8, 0x4a6a8a, 0x8a2a24][v % 5];
  g.rbox(-f, f, 1.25, 4.0, -hw - 0.05, hw + 0.05, 0.05, tr, SK.paint);
  for (let x = -f + 0.5; x < f - 0.3; x += 0.9) for (const s of [1, -1]) g.box(x, x + 0.05, 1.3, 3.95, s > 0 ? hw + 0.05 : -hw - 0.065, s > 0 ? hw + 0.065 : -hw - 0.05, tr, SK.chrome);
  g.box(-f + 0.6, -f + 3.4, 0.8, 1.25, -hw + 0.3, hw - 0.3, 0x3a3c40, SK.plain);
  for (const s of [1, -1]) g.box(f - 2.6, f - 2.45, 0.0, 1.25, s * 0.8 - 0.05, s * 0.8 + 0.05, 0x3a3a3c, SK.plain);
  g.box(-f - 0.015, -f, 1.3, 3.95, -0.01, 0.01, RUB, SK.rubber);
  for (const s of [1, -1]) g.box(-f - 0.04, -f, 1.35, 3.9, s * 0.45 - 0.025, s * 0.45 + 0.025, CHROME, SK.chrome);
  g.box(-f - 0.1, -f + 0.2, 0.55, 0.65, -hw + 0.05, hw - 0.05, 0xb02a22, SK.plain);
  wheelSet(g, [-f + 1.4, -f + 2.7], 0.52, hw - 0.04, 1.05, 0.34, z === 'us' ? CHROME : 0xb0b4b8, 0.6, RUB);
  g.axles = [f - 1.05, -f + 2.05];
  const r = lampSet(g, { fx: 0, fy: 0, fz: 0, fw: 0, fh: 0, rx: -f - 0.02, ry: 1.05, rz: hw - 0.2, rw: 0.24, rh: 0.12, zone: z });
  plate(g, -f - 0.03, 0.9, -1, z, true);
  return { g, L, l: { front: [], rear: r.rear }, look: { seams: [99, 99, 99, -99], belt: 1.7, seats: [0, 0], dirt: 0.55 }, pin: f - 1.05 };
}

/** A coach, or a yellow school bus (long-nosed, with black rub rails and a stop arm). */
function bus(z: Zone, v: number, school: boolean): Part {
  const g = new PGeo();
  const L = school ? 11.0 : 12.0;
  const f = L / 2;
  const hw = 1.25;
  const yb = school ? 0.75 : 0.45;
  const belt = school ? 1.55 : 1.25;
  const top = school ? 3.0 : 3.25;
  const st: HSt[] = [{ x: -f, yb, belt, top: top - 0.08, hw: hw - 0.04, hwt: hw - 0.08, role: school ? 'body' : 'rwq', n: 1 }];
  const xEnd = school ? f - 1.9 : f - 0.55;
  st.push({ x: -f + 0.15, yb, belt, top, hw, hwt: hw - 0.06, role: 'pillar', n: 1 });
  const pitch = school ? 0.85 : 1.35;
  for (let x = -f + 0.35; x < xEnd - 0.9; x += pitch) {
    st.push({ x, yb, belt, top, hw, hwt: hw - 0.06, role: 'cabin', n: 1 });
    st.push({ x: x + pitch - 0.14, yb, belt, top, hw, hwt: hw - 0.06, role: 'pillar', n: 1 });
  }
  st.push({ x: xEnd - 0.75, yb, belt, top, hw, hwt: hw - 0.06, role: 'cabin', n: 1 });
  if (school) {
    st.push({ x: xEnd, yb, belt, top: top - 0.05, hw, hwt: hw - 0.08, role: 'ws', n: 2 });
    st.push({ x: xEnd + 0.15, yb, belt: belt - 0.05, top: belt + 0.05, hw: hw - 0.05, hwt: hw - 0.15 });
    st.push({ x: f - 0.2, yb: 0.65, belt: 1.45, top: 1.52, hw: hw - 0.28, hwt: hw - 0.4, n: 1 });
    st.push({ x: f, yb: 0.65, belt: 1.35, top: 1.42, hw: hw - 0.3, hwt: hw - 0.45 });
  } else {
    st.push({ x: xEnd, yb, belt, top: top - 0.02, hw, hwt: hw - 0.06, role: 'ws', n: 2 });
    st.push({ x: f, yb: yb + 0.05, belt: 0.95, top: 1.0, hw: hw - 0.03, hwt: hw - 0.1 });
  }
  g.hull(st, BODY, SK.paint);
  if (school) {
    // The windows are short: a painted band above them, under the roof's edge.
    for (const s of [1, -1]) g.box(-f + 0.1, xEnd - 0.1, 2.3, top - 0.12, s > 0 ? hw - 0.07 : -hw - 0.004, s > 0 ? hw + 0.004 : -hw + 0.07, BODY, SK.paint);
    for (const y of [0.95, 1.3, belt - 0.04]) for (const s of [1, -1]) g.box(-f + 0.05, xEnd - 0.05, y, y + 0.05, s > 0 ? hw - 0.005 : -hw - 0.012, s > 0 ? hw + 0.012 : -hw + 0.005, 0x111111, SK.plain);
    // Red flashers front and back, the stop arm.
    for (const s of [1, -1]) {
      g.rbox(xEnd + 0.02, xEnd + 0.1, top - 0.35, top - 0.15, s * 0.9 - 0.1, s * 0.9 + 0.1, 0.04, RUB, SK.rubber, SK.rubber, SK.tail);
      g.rbox(-f - 0.1, -f - 0.02, top - 0.35, top - 0.15, s * 0.9 - 0.1, s * 0.9 + 0.1, 0.04, RUB, SK.rubber, SK.tail, SK.rubber);
    }
    g.box(xEnd - 1.0, xEnd - 0.6, 1.1, 1.5, -hw - 0.06, -hw - 0.02, 0xb02a22, SK.plain);
    grille(g, f + 0.03, 0.75, 1.3, 0.5, CHROME);
    bumper(g, f - 0.1, f + 0.2, 0.45, 0.72, hw - 0.1, 0x111111, false);
    bumper(g, -f - 0.15, -f + 0.05, 0.55, 0.8, hw - 0.05, 0x111111, false);
  } else {
    grille(g, f + 0.02, 0.6, 0.9, hw - 0.5, 0x2a2a2c);
    bumper(g, f - 0.1, f + 0.12, 0.35, 0.6, hw - 0.02, 0x3a3a3c, false);
    bumper(g, -f - 0.12, -f + 0.1, 0.35, 0.65, hw - 0.02, 0x3a3a3c, false);
    // A coloured band along the side.
    for (const s of [1, -1]) g.box(-f + 0.2, f - 0.4, 0.75, 0.95, s > 0 ? hw + 0.002 : -hw - 0.009, s > 0 ? hw + 0.009 : -hw - 0.002, [0x2f5f9f, 0xb5322a, 0x3a7a4a][v % 3], SK.paint);
    // The destination sign.
    g.box(f - 0.2, f - 0.12, top - 0.38, top - 0.16, -0.7, 0.7, 0x111111, SK.ind);
  }
  wheelSet(g, school ? [f - 1.0, -f + 2.6] : [f - 2.6, -f + 2.9], 0.5, hw - 0.03, yb, 0.3, school ? 0x2a2a2c : 0xb0b4b8, 0.6, RUB);
  const l = lampSet(g, { fx: f + 0.02, fy: school ? 1.15 : 0.75, fz: hw - 0.32, fw: 0.3, fh: 0.16, rx: -f - 0.02, ry: 0.95, rz: hw - 0.2, rw: 0.2, rh: 0.3, zone: z });
  plate(g, f + (school ? 0.2 : 0.12), 0.5, 1, z, true);
  plate(g, -f - 0.03, 0.85, -1, z, true);
  mirrors(g, f - (school ? 1.7 : 0.3), 2.2, hw, 1.6, 0x2a2a2c);
  return { g, L, l, look: { seams: [99, 99, 99, -99], belt, seats: [0, 0], dirt: 0.4 } };
}

/** A motorhome: a van's cab under a big box with a bed over the cab, windows and a stripe. */
function camper(z: Zone, v: number): Part {
  const g = new PGeo();
  const L = 7.2;
  const f = L / 2;
  const hw = 1.12;
  const yb = 0.45;
  const CREAM = 0xe8e6e0;
  const st: HSt[] = [
    { x: f - 2.4, yb, belt: 1.15, top: 2.45, hw: hw - 0.1, hwt: hw - 0.2, role: 'cabin', n: 1 },
    { x: f - 1.6, yb, belt: 1.15, top: 2.3, hw: hw - 0.1, hwt: hw - 0.2, role: 'ws', n: 3 },
    { x: f - 0.75, yb, belt: 1.08, top: 1.12, hw: hw - 0.1, hwt: hw - 0.18, n: 1 },
    { x: f, yb: yb + 0.12, belt: 0.92, top: 0.96, hw: hw - 0.18, hwt: hw - 0.28 },
  ];
  g.hull(st, CREAM, SK.paint);
  // The living box and the bed over the cab.
  g.rbox(-f, f - 2.3, yb, 3.15, -hw, hw, 0.12, CREAM, SK.paint);
  g.rbox(f - 2.4, f - 1.05, 2.4, 3.1, -hw, hw, 0.18, CREAM, SK.paint);
  // A stripe in the body colour, windows, the door, a roof hatch.
  for (const s of [1, -1]) {
    g.box(-f + 0.05, f - 1.3, 1.25, 1.45, s > 0 ? hw - 0.002 : -hw - 0.012, s > 0 ? hw + 0.012 : -hw + 0.002, BODY, SK.paint);
    for (const [x0, x1] of [[-f + 0.6, -f + 1.4], [-0.6, 0.4]]) g.rbox(x0, x1, 1.65, 2.3, s > 0 ? hw - 0.02 : -hw - 0.02, s > 0 ? hw + 0.02 : -hw + 0.02, 0.06, 0x16181a, SK.glass);
    g.rbox(f - 2.3, f - 1.5, 2.55, 2.85, s > 0 ? hw - 0.02 : -hw - 0.02, s > 0 ? hw + 0.02 : -hw + 0.02, 0.05, 0x16181a, SK.glass);
  }
  g.box(-f + 2.0, -f + 2.65, 0.55, 2.4, hw, hw + 0.012, 0xd8d6d0, SK.plain);
  g.rbox(0.3, 1.2, 3.15, 3.4, -0.4, 0.4, 0.06, 0xd8d6d0, SK.plain);
  wheelSet(g, [f - 1.1, -f + 2.2], 0.38, hw - 0.1, yb, 0.24, 0x9a9ea2, 0.6, CREAM);
  const l = lampSet(g, { fx: f + 0.02, fy: 0.78, fz: hw - 0.42, fw: 0.3, fh: 0.14, rx: -f - 0.02, ry: 0.85, rz: hw - 0.2, rw: 0.18, rh: 0.3, zone: z });
  grille(g, f + 0.02, 0.6, 0.86, 0.36, 0x2a2a2c);
  bumper(g, f - 0.12, f + 0.1, 0.32, 0.56, hw - 0.14, 0x3a3a3c);
  bumper(g, -f - 0.1, -f + 0.1, 0.32, 0.6, hw - 0.05, 0x3a3a3c);
  plate(g, f + 0.1, 0.44, 1, z);
  plate(g, -f - 0.03, 0.7, -1, z);
  mirrors(g, f - 1.5, 1.4, hw - 0.1, 1.4, 0x2a2a2c);
  // A ladder on the back.
  for (const zz of [-0.85, -0.55]) g.box(-f - 0.16, -f - 0.12, 0.7, 3.1, zz - 0.025, zz + 0.025, 0x8a8e92, SK.chrome);
  for (let y = 0.9; y < 3.1; y += 0.3) g.box(-f - 0.16, -f - 0.12, y, y + 0.03, -0.85, -0.55, 0x8a8e92, SK.chrome);
  void v;
  return { g, L, l, look: { seams: [99, 99, 99, -99], belt: 1.15, seats: [f - 2.0, 0], dirt: 0.35 } };
}

/** A motorbike or scooter with its rider. */
function twoWheeler(z: Zone, v: number, scooter: boolean): Part {
  const g = new PGeo();
  const L = scooter ? 1.8 : 2.1;
  const f = L / 2;
  const r = scooter ? 0.24 : 0.32;
  const xs = [f - r - 0.05, -f + r + 0.05];
  g.axles = [xs[0], xs[1]];
  for (const x of xs) for (const s of [1, -1] as const) g.tyre(x, r, s * 0.06, r, 0.06, s, scooter ? 0x6a6e72 : 0x2a2a2c, 0.65, 14);
  if (scooter) {
    g.rbox(-f + 0.25, f - 0.3, r + 0.05, r + 0.35, -0.2, 0.2, 0.1, BODY, SK.paint); // body and floor
    g.rbox(f - 0.42, f - 0.22, r + 0.1, r + 0.85, -0.22, 0.22, 0.08, BODY, SK.paint); // leg shield
    g.rbox(-0.55, 0.1, r + 0.4, r + 0.52, -0.17, 0.17, 0.06, 0x1a1a1a, SK.plain); // seat
  } else {
    g.rbox(-0.2, 0.45, r + 0.1, r + 0.45, -0.18, 0.18, 0.06, 0x2a2a2c, SK.plain); // engine
    g.rbox(0.05, 0.55, r + 0.5, r + 0.72, -0.17, 0.17, 0.08, BODY, SK.paint); // tank
    g.rbox(-0.6, 0.05, r + 0.5, r + 0.6, -0.15, 0.15, 0.04, 0x1a1a1a, SK.plain); // seat
    g.rbox(-0.3, 0.3, 0.22, 0.3, 0.16, 0.24, 0.03, CHROME, SK.chrome); // exhaust
  }
  // Forks, handlebar.
  g.box(f - r - 0.1, f - r - 0.02, r, r + 0.85, -0.05, 0.05, 0x8a8e92, SK.chrome);
  g.box(f - r - 0.15, f - r - 0.05, r + 0.85, r + 0.9, -0.35, 0.35, 0x1a1a1a, SK.plain);
  // The rider: legs, body leaning forward, arms, a helmet.
  const jacket = [0x2a2c30, 0x6a2a24, 0x2f4d78, 0x3a4a2a][v % 4];
  for (const s of [1, -1]) {
    g.box(-0.3, 0.15, r + 0.55, r + 0.72, s * 0.17 - 0.07, s * 0.17 + 0.07, 0x2a3242, SK.plain);
    g.box(0.05, 0.2, r + 0.1, r + 0.65, s * 0.2 - 0.06, s * 0.2 + 0.06, 0x2a3242, SK.plain);
    g.box(-0.1, f - r - 0.1, r + 1.05, r + 1.15, s * 0.24 - 0.05, s * 0.24 + 0.05, jacket, SK.plain);
  }
  g.rbox(-0.38, 0.0, r + 0.65, r + 1.3, -0.2, 0.2, 0.08, jacket, SK.plain);
  g.rbox(-0.25, 0.07, r + 1.32, r + 1.6, -0.13, 0.13, 0.1, [0xe8e6e0, 0x1a1a1a, 0xb02a22, 0x2f4d78][v % 4], SK.plain, SK.plain, SK.glass);
  g.rbox(f - 0.3, f - 0.15, r + 0.65, r + 0.82, -0.08, 0.08, 0.05, RUB, SK.rubber, SK.rubber, SK.head);
  g.rbox(-f + 0.02, -f + 0.1, r + 0.4, r + 0.5, -0.07, 0.07, 0.03, RUB, SK.rubber, SK.tail, SK.rubber);
  return { g, L, l: { front: [[f, r + 0.75, 0]], rear: [[-f - 0.05, r + 0.45, 0]] }, look: { seams: [99, 99, 99, -99], belt: 2, seats: [0, 0], dirt: 0.3 } };
}

// ---- Farm ---------------------------------------------------------------------------------

function tractor(z: Zone, v: number): Part {
  const g = new PGeo();
  const L = 4.0;
  const f = L / 2;
  const hw = 0.85;
  const rim = v % 2 ? 0xd8b438 : BODY;
  // Bonnet: a rounded hull; the cab: glass on four posts under a roof.
  g.hull(
    [
      { x: -0.1, yb: 0.75, belt: 1.45, top: 1.5, hw: 0.45, hwt: 0.38 },
      { x: 1.5, yb: 0.75, belt: 1.42, top: 1.47, hw: 0.44, hwt: 0.37, n: 1 },
      { x: f, yb: 0.75, belt: 1.25, top: 1.3, hw: 0.4, hwt: 0.32 },
    ],
    BODY,
    SK.paint,
  );
  grille(g, f + 0.01, 0.85, 1.22, 0.3, 0x2a2a2c);
  g.box(-f, -0.1, 0.8, 1.05, -hw + 0.1, hw - 0.1, BODY, SK.paint);
  g.box(-f + 0.25, -0.15, 1.05, 2.85, -hw + 0.16, hw - 0.16, 0x16181a, SK.glass);
  for (const s of [1, -1]) for (const x of [-f + 0.25, -0.15]) g.rbox(x - 0.05, x + 0.05, 1.05, 2.88, s * (hw - 0.16) - 0.05, s * (hw - 0.16) + 0.05, 0.02, 0x1a1a1a, SK.plain);
  g.rbox(-f + 0.15, -0.05, 2.85, 3.0, -hw - 0.02, hw + 0.02, 0.05, BODY, SK.paint);
  g.post(1.3, 0.2, 0.05, 1.45, 2.6, 0x2a2a2c, SK.plain);
  // Fenders over the big wheels.
  for (const s of [1, -1]) g.rbox(-f + 0.05, -0.05, 1.65, 1.75, s > 0 ? hw - 0.05 : -hw - 0.45, s > 0 ? hw + 0.45 : -hw + 0.05, 0.04, BODY, SK.paint);
  for (const s of [1, -1] as const) {
    g.tyre(-f + 0.95, 0.82, s * (hw + 0.42), 0.82, 0.48, s, rim, 0.52, 20);
    g.tyre(f - 0.45, 0.46, s * 0.62, 0.46, 0.22, s, rim, 0.55, 14);
  }
  g.axles = [f - 0.45, -f + 0.95];
  const l = lampSet(g, { fx: f + 0.02, fy: 1.15, fz: 0.25, fw: 0.12, fh: 0.08, rx: -f - 0.02, ry: 1.6, rz: 0.75, rw: 0.08, rh: 0.1, zone: z });
  return { g, L: L + 0.8, l, look: { seams: [99, 99, 99, -99], belt: 1.05, seats: [0, 0], dirt: 0.9 }, beacon: [-f + 1.1, 3.1, 0] };
}

/** A hay wagon towed behind a tractor: a flat bed piled with round bales. */
function hayWagon(v: number): Part {
  const g = new PGeo();
  const L = 5.5;
  const f = L / 2;
  const hw = 1.0;
  g.box(-f, f, 0.7, 0.85, -hw, hw, 0x6a5a40, SK.board);
  g.box(f - 0.1, f + 1.0, 0.75, 0.82, -0.05, 0.05, TRIM, SK.plain);
  for (let k = 0; k < 3; k++) {
    const x = -f + 0.9 + k * 1.6;
    g.wheel(x, 1.5, 0, 0.7, 1.2, (k + v) % 2 ? 0xb59a52 : 0xa8914a, SK.board, undefined, 14);
  }
  for (const x of [-f + 0.9, -f + 1.8]) for (const s of [1, -1] as const) g.tyre(x, 0.42, s * (hw + 0.05), 0.42, 0.22, s, 0xb02a22, 0.55);
  g.axles = [f + 0.6, -f + 1.35];
  g.rbox(-f - 0.04, -f + 0.04, 0.75, 0.88, 0.5, 0.7, 0.02, RUB, SK.rubber, SK.tail, SK.rubber);
  g.rbox(-f - 0.04, -f + 0.04, 0.75, 0.88, -0.7, -0.5, 0.02, RUB, SK.rubber, SK.tail, SK.rubber);
  return { g, L, l: { front: [], rear: [[-f - 0.1, 0.9, 0.6], [-f - 0.1, 0.9, -0.6]] }, look: { seams: [99, 99, 99, -99], belt: 2, seats: [0, 0], dirt: 0.8 }, pin: f + 0.6 };
}

// ---- The catalogue --------------------------------------------------------------------------

interface Entry {
  geometry: THREE.BufferGeometry;
  len: number;
  l: Lamps;
  look: Look;
  axles: [number, number];
  pin: number;
  beacon?: V3;
  /** Vehicles out there using it, and when it was last asked for. */
  users: number;
  used: number;
}
const cache = new Map<string, Entry>();
/**
 * Shapes no vehicle is using are kept for reuse, but only this many (each is a few hundred KB,
 * and there are over a hundred kinds, zones and variants): the least recently used beyond it are freed.
 */
const SPARE = 10;
let useTick = 0;
function trimCache(): void {
  let idle = 0;
  for (const e of cache.values()) if (e.users <= 0) idle++;
  if (idle <= SPARE) return;
  const old = [...cache].filter(([, e]) => e.users <= 0).sort((a, b) => a[1].used - b[1].used);
  for (const [k, e] of old.slice(0, idle - SPARE)) {
    e.geometry.dispose();
    cache.delete(k);
  }
}
/** Testing: how many vehicle shapes are cached, and how many are in use. */
export const vehicleCache = () => ({ size: cache.size, inUse: [...cache.values()].filter((e) => e.users > 0).length });
const VARIANTS: Partial<Record<VehicleKind, number>> = { truck: 4, semi: 1, trailer: 5, bus: 3, moto: 4, scooter: 4, tractor: 2, wagon: 2 };

function build(kind: VehicleKind, z: Zone, v: number): Entry {
  const key = `${kind}:${z}:${v}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const B: Record<VehicleKind, () => Part> = {
    sedan: () => sedan(z, v),
    hatch: () => hatch(z, v),
    estate: () => longRoof(z, v, false),
    suv: () => longRoof(z, v, true),
    pickup: () => pickup(z, v),
    minivan: () => minivan(z, v),
    van: () => boxVan(z, v, false),
    microvan: () => boxVan(z, v, true),
    truck: () => truck(z, v),
    semi: () => semi(z),
    trailer: () => trailer(z, v),
    bus: () => bus(z, v, false),
    schoolbus: () => bus(z, v, true),
    camper: () => camper(z, v),
    moto: () => twoWheeler(z, v, false),
    scooter: () => twoWheeler(z, v, true),
    tractor: () => tractor(z, v),
    wagon: () => hayWagon(v),
  };
  const o = B[kind]();
  const geometry = o.g.geometry();
  geometry.userData.cached = true;
  const look: Look = {
    seams: [99, 99, 99, -99],
    belt: 0.95,
    seats: [0, 0],
    metal: 0,
    dirt: 0.3,
    plate: z === 'cn' ? 0x1f4aa8 : z === 'eu' ? 0xf2f2ee : 0xf0efe8,
    ink: z === 'cn' ? 0xf2f2f2 : 0x14161c,
    ...o.look,
  };
  const e: Entry = { geometry, len: o.L, l: o.l, look, axles: o.g.axles ?? [o.L * 0.3, -o.L * 0.3], pin: o.pin ?? 0, beacon: o.beacon, users: 0, used: 0 };
  cache.set(key, e);
  return e;
}

function paintFor(kind: VehicleKind, z: Zone, rng: RNG): number {
  switch (kind) {
    case 'schoolbus':
      return 0xf2b01e;
    case 'tractor':
      return rng.pick(TRACTORS);
    case 'wagon':
      return 0x6a5a40;
    case 'trailer':
      return 0xe4e1d8;
    case 'truck':
    case 'semi':
      return z === 'cn' ? rng.pick([0x2f5fa8, 0x2f5fa8, 0xd8d4c8, 0xb5322a]) : rng.pick(TRUCKS);
    case 'bus':
      return rng.pick([0xe8e6e0, 0xd8d4c8, 0x2f4d78, 0xb5322a]);
    case 'van':
      return rng.pick([0xe9e7e2, 0xe9e7e2, 0xd8d4c8, 0x2f4d78, 0x9a9fa3]);
    case 'microvan':
      return rng.pick([0xe9e7e2, 0xe9e7e2, 0x9a9fa3, 0x2f5fa8, 0xc9c6bb]);
    case 'camper':
      return rng.pick([0x6a4a35, 0x2f4d78, 0x8c2a24, 0x41694c]);
    default:
      return rng.pick(CARS);
  }
}

/** The uniforms that make a vehicle's look (shared with car-body.ts). */
export function applyLook(m: THREE.Material, look: Look): void {
  const u = vehU(m);
  u.uSeams.value.set(...look.seams);
  u.uBelt.value = look.belt;
  u.uSeats.value.set(...look.seats);
  u.uDirt.value = look.dirt;
  u.uMetal.value = look.metal;
  const raw = (c: THREE.Color, h: number) => c.setRGB(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);
  raw(u.uPlate.value, look.plate);
  raw(u.uPlateInk.value, look.ink);
}

export function makeVehicle(kind: VehicleKind, rng: RNG, zone: Zone = 'us'): Built {
  const v = rng.int(0, (VARIANTS[kind] ?? 3) - 1);
  const e = build(kind, zone, v);
  e.users++;
  e.used = ++useTick;
  let held = true;
  const paint = paintFor(kind, zone, rng);
  const dirt = Math.min(1, e.look.dirt * rng.range(0.6, 1.4));
  const look: Look = { ...e.look, dirt, metal: METALLIC.has(paint) ? 0.55 : 0 };
  if (zone === 'cn' && (kind === 'truck' || kind === 'semi' || kind === 'trailer' || kind === 'bus' || kind === 'schoolbus')) (look.plate = 0xe8c21a), (look.ink = 0x14161c);
  return {
    geometry: e.geometry,
    len: e.len,
    front: e.l.front.map((p) => [...p] as V3),
    rear: e.l.rear.map((p) => [...p] as V3),
    axles: e.axles,
    pin: e.pin,
    beacon: e.beacon ? ([...e.beacon] as V3) : undefined,
    paint,
    look,
    mesh(shadows = true) {
      const m = vehicleMaterial(paint);
      applyLook(m, look);
      const mesh = new THREE.Mesh(e.geometry, m);
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      mesh.userData.dynamic = true;
      return mesh;
    },
    release() {
      if (!held) return;
      held = false;
      e.users--;
      trimCache();
    },
  };
}

/** A road worker or farmer, standing: boots, trousers, vest or shirt, head, hat. */
export function person(g: PGeo, x: number, z: number, vest: number, hat: number, y = 0): void {
  g.box(x - 0.14, x - 0.02, y, y + 0.85, z - 0.1, z + 0.1, 0x3a4658, SK.paint);
  g.box(x + 0.02, x + 0.14, y, y + 0.85, z - 0.1, z + 0.1, 0x3a4658, SK.paint);
  g.box(x - 0.16, x + 0.16, y + 0.85, y + 1.42, z - 0.2, z + 0.2, vest, SK.paint);
  for (const s of [1, -1]) g.box(x - 0.06, x + 0.06, y + 0.85, y + 1.4, z + s * 0.22 - 0.05, z + s * 0.22 + 0.05, 0x8a7a68, SK.paint);
  g.box(x - 0.1, x + 0.1, y + 1.42, y + 1.64, z - 0.1, z + 0.1, 0xc99a7a, SK.paint);
  g.box(x - 0.14, x + 0.14, y + 1.62, y + 1.7, z - 0.14, z + 0.14, hat, SK.paint);
}
