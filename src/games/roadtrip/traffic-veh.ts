// The vehicles on the road, built from lofted hulls and boxes: sedans, hatchbacks,
// pickups, vans, box trucks, semi-trailers and farm tractors, in faded paint.
// Built facing +x (front), y up, z to the right; wheels, glass, lamps and plates
// are their own surface kinds (traffic-geo.ts), so the headlights can glow at night.
import { RNG } from '../../engine/rng';
import { PGeo, SK } from './traffic-geo';

export type VehicleKind = 'sedan' | 'hatch' | 'pickup' | 'van' | 'truck' | 'semi' | 'tractor' | 'wagon';

export interface Built {
  geo: PGeo;
  /** Bumper to bumper, and the front and rear lamp positions (in its frame). */
  len: number;
  front: [number, number, number][];
  rear: [number, number, number][];
  /** A flashing beacon on top, if any. */
  beacon?: [number, number, number];
}

const CARS = [0x8c2a24, 0x2f4d78, 0xc9c6bb, 0x2c2e31, 0x9a9fa3, 0x41694c, 0xbf9e48, 0x6a4a35, 0xa7432c, 0x56627a, 0xd5d1c4];
const TRUCKS = [0xe4e1d8, 0x2f5f8f, 0xb5322a, 0xd8b038, 0x5a7d50, 0xcfcac0];
const TRACTORS = [0x2f7b34, 0xb02a22, 0x2a5c9a, 0xcf6a22];
const GLASS = 0x26343c;
const TYRE = 0x1b1b1d;
const HUB = 0xaeb2b4;
const TRIM = 0x2a2a2c;

function wheels(g: PGeo, xs: number[], r: number, hw: number, w = 0.24): void {
  for (const x of xs) for (const s of [1, -1]) g.wheel(x, r, s * (hw - w / 2 + 0.02), r, w, TYRE, SK.tyre, HUB, 10);
}

function lamps(g: PGeo, xf: number, xr: number, y: number, hw: number, yr = y): { front: [number, number, number][]; rear: [number, number, number][] } {
  const front: [number, number, number][] = [];
  const rear: [number, number, number][] = [];
  for (const s of [1, -1]) {
    g.box(xf - 0.04, xf + 0.02, y - 0.07, y + 0.07, s * (hw - 0.3) - 0.14, s * (hw - 0.3) + 0.14, 0xfff2cc, SK.head);
    g.box(xr - 0.02, xr + 0.04, yr - 0.06, yr + 0.07, s * (hw - 0.2) - 0.14, s * (hw - 0.2) + 0.14, 0xc01010, SK.tail);
    front.push([xf + 0.1, y, s * (hw - 0.3)]);
    rear.push([xr - 0.1, yr, s * (hw - 0.2)]);
  }
  return { front, rear };
}

/** A passenger car: hull, glass cabin with a pillar, bumpers, lamps, wheels. */
function car(rng: RNG, kind: 'sedan' | 'hatch'): Built {
  const g = new PGeo();
  const c = rng.pick(CARS);
  const L = kind === 'sedan' ? 4.5 : 4.0;
  const f = L / 2;
  const hw = 0.9;
  g.loft([[-f, 0.38, 0.78, hw - 0.06], [-f + 0.25, 0.3, 0.95, hw], [f - 0.45, 0.3, 0.92, hw], [f - 0.1, 0.3, 0.78, hw - 0.02], [f, 0.4, 0.66, hw - 0.1]], c, SK.paint, SK.paint, SK.paint);
  // The cabin: glass sides, painted roof and pillars.
  const rear = kind === 'sedan' ? [-1.35, -0.85] : [-1.55, -1.25];
  g.loft([[rear[0], 0.93, 0.95, hw - 0.1], [rear[1], 0.94, 1.42, hw - 0.18], [0.35, 0.94, 1.42, hw - 0.18], [1.0, 0.94, 0.95, hw - 0.1]], GLASS, SK.glass, SK.paint, SK.glass);
  g.box(rear[1] - 0.02, 0.35, 1.4, 1.44, -hw + 0.2, hw - 0.2, c, SK.paint);
  for (const s of [1, -1]) g.box(-0.08, 0.06, 0.94, 1.42, s * (hw - 0.17), s * (hw - 0.17) + s * 0.03, c, SK.paint);
  // Bumpers and grille, number plates.
  g.box(f - 0.08, f + 0.1, 0.22, 0.42, -hw + 0.05, hw - 0.05, TRIM, SK.plain);
  g.box(-f - 0.1, -f + 0.08, 0.22, 0.42, -hw + 0.05, hw - 0.05, TRIM, SK.plain);
  g.box(f + 0.1, f + 0.12, 0.3, 0.42, -0.25, 0.25, 0xd8d4c4, SK.plain);
  const l = lamps(g, f, -f, 0.6, hw);
  wheels(g, [f - 0.85, -f + 0.9], 0.32, hw);
  return { geo: g, len: L, ...l };
}

function pickup(rng: RNG): Built {
  const g = new PGeo();
  const c = rng.pick(CARS);
  const L = 5.3;
  const f = L / 2;
  const hw = 0.95;
  g.loft([[f - 1.9, 0.45, 0.98, hw], [f - 0.2, 0.42, 0.98, hw], [f, 0.46, 0.82, hw - 0.04]], c, SK.paint, SK.paint, SK.paint);
  g.loft([[f - 1.7, 0.96, 0.98, hw - 0.1], [f - 1.45, 0.97, 1.58, hw - 0.17], [f - 0.7, 0.97, 1.58, hw - 0.17], [f - 0.35, 0.97, 0.98, hw - 0.1]], GLASS, SK.glass, SK.paint, SK.glass);
  // The bed: floor, sides, tailgate.
  g.box(-f, f - 1.95, 0.45, 0.62, -hw, hw, c, SK.paint);
  for (const s of [1, -1]) g.box(-f, f - 1.95, 0.62, 1.0, s * (hw - 0.07), s * hw, c, SK.paint);
  g.box(-f, -f + 0.07, 0.62, 1.0, -hw, hw, c, SK.paint);
  g.box(f - 1.97, f - 1.9, 0.62, 1.05, -hw, hw, c, SK.paint);
  g.box(f - 0.05, f + 0.1, 0.25, 0.45, -hw + 0.05, hw - 0.05, TRIM, SK.plain);
  g.box(-f - 0.1, -f, 0.25, 0.45, -hw + 0.05, hw - 0.05, TRIM, SK.plain);
  const l = lamps(g, f, -f, 0.65, hw, 0.8);
  wheels(g, [f - 0.95, -f + 1.0], 0.38, hw, 0.28);
  return { geo: g, len: L, ...l };
}

function van(rng: RNG): Built {
  const g = new PGeo();
  const c = rng.pick([0xdad7cd, 0x2f4d78, 0x8c2a24, 0xc9c6bb]);
  const L = 5.0;
  const f = L / 2;
  const hw = 0.95;
  g.loft([[-f, 0.42, 2.1, hw - 0.04], [-f + 0.1, 0.34, 2.15, hw], [f - 0.8, 0.34, 2.15, hw], [f - 0.2, 0.34, 1.4, hw - 0.02], [f, 0.42, 0.8, hw - 0.08]], c, SK.paint, SK.paint, SK.paint);
  // windscreen and side glass
  g.box(f - 0.85, f - 0.2, 1.0, 1.7, -hw + 0.12, hw - 0.12, GLASS, SK.glass);
  for (const s of [1, -1]) g.box(f - 1.7, f - 0.9, 1.15, 1.75, s * hw - 0.01, s * hw + 0.02, GLASS, SK.glass);
  g.box(f - 0.05, f + 0.1, 0.25, 0.45, -hw + 0.05, hw - 0.05, TRIM, SK.plain);
  g.box(-f - 0.1, -f, 0.25, 0.45, -hw + 0.05, hw - 0.05, TRIM, SK.plain);
  const l = lamps(g, f, -f, 0.62, hw, 0.95);
  wheels(g, [f - 0.95, -f + 1.0], 0.36, hw, 0.26);
  return { geo: g, len: L, ...l };
}

function truck(rng: RNG): Built {
  const g = new PGeo();
  const cab = rng.pick(TRUCKS);
  const box = rng.pick([0xe4e1d8, 0xcfcac0, 0xd8d4c8, 0x9fb0b8]);
  const L = 7.8;
  const f = L / 2;
  const hw = 1.1;
  // Chassis, cab, box.
  g.box(-f, f, 0.55, 0.85, -hw + 0.1, hw - 0.1, TRIM, SK.plain);
  g.loft([[f - 2.0, 0.85, 2.4, hw - 0.04], [f - 0.35, 0.85, 2.4, hw - 0.02], [f, 0.7, 1.3, hw - 0.1]], cab, SK.paint, SK.paint, SK.paint);
  g.box(f - 0.65, f - 0.3, 1.5, 2.25, -hw + 0.15, hw - 0.15, GLASS, SK.glass);
  for (const s of [1, -1]) g.box(f - 1.75, f - 0.85, 1.55, 2.25, s * hw - 0.01, s * hw + 0.03, GLASS, SK.glass);
  g.box(-f, f - 2.1, 0.85, 3.15, -hw, hw, box, SK.paint, { px: SK.paint });
  g.box(f - 0.05, f + 0.14, 0.4, 0.75, -hw + 0.1, hw - 0.1, TRIM, SK.plain);
  const l = lamps(g, f, -f, 0.85, hw, 0.8);
  wheels(g, [f - 0.9, -f + 1.2, -f + 2.4], 0.5, hw, 0.34);
  return { geo: g, len: L, ...l };
}

function semi(rng: RNG): Built {
  const g = new PGeo();
  const cab = rng.pick(TRUCKS);
  const trailer = rng.pick([0xe4e1d8, 0xcfcac0, 0xa9b4b8, 0x4a6a8a]);
  const Lc = 7.0;
  const Lt = 13.0;
  const L = Lc + Lt;
  const f = L / 2;
  const hw = 1.2;
  const xc = f - Lc; // the cab section runs xc..f
  g.box(xc, f, 0.6, 0.95, -hw + 0.1, hw - 0.1, TRIM, SK.plain);
  g.loft([[f - 2.6, 0.95, 3.0, hw - 0.1], [f - 0.7, 0.95, 3.0, hw - 0.1], [f - 0.35, 0.8, 2.0, hw - 0.14], [f, 0.7, 1.4, hw - 0.2]], cab, SK.paint, SK.paint, SK.paint);
  g.box(f - 0.9, f - 0.35, 1.7, 2.8, -hw + 0.2, hw - 0.2, GLASS, SK.glass);
  for (const s of [1, -1]) g.box(f - 2.2, f - 1.1, 1.8, 2.7, s * (hw - 0.1) - 0.01, s * (hw - 0.1) + 0.03, GLASS, SK.glass);
  // Exhaust stacks, a fuel tank.
  for (const s of [1, -1]) g.post(f - 2.8, s * (hw - 0.05), 0.07, 0.9, 3.5, 0xb8bcc0, SK.chrome);
  for (const s of [1, -1]) g.box(f - 4.2, f - 3.0, 0.65, 1.1, s * (hw - 0.05), s * (hw + 0.2), 0xb8bcc0, SK.chrome);
  // The trailer: a long box with a skirt.
  g.box(-f, xc + 0.6, 1.05, 3.6, -hw - 0.05, hw + 0.05, trailer, SK.paint);
  g.box(-f + 1.5, xc - 0.2, 0.55, 1.05, -hw + 0.2, hw - 0.2, TRIM, SK.plain);
  g.box(f - 0.05, f + 0.15, 0.4, 0.8, -hw + 0.1, hw - 0.1, TRIM, SK.plain);
  const l = lamps(g, f, -f, 0.95, hw, 0.9);
  wheels(g, [f - 1.2, xc + 0.8, xc - 0.55, -f + 1.4, -f + 2.6], 0.5, hw, 0.36);
  return { geo: g, len: L, ...l };
}

function tractor(rng: RNG): Built {
  const g = new PGeo();
  const c = rng.pick(TRACTORS);
  const rim = rng.chance(0.5) ? 0xd8b438 : c;
  const L = 4.0;
  const f = L / 2;
  const hw = 0.85;
  // Hood, chassis, cab with glass, exhaust, big rear wheels, small front ones.
  g.box(f - 1.9, f, 0.75, 1.5, -0.42, 0.42, c, SK.paint);
  g.loft([[f - 2.1, 0.7, 1.0, 0.5], [f - 1.9, 0.7, 1.55, 0.42], [f, 0.7, 1.1, 0.4]], c, SK.paint, SK.paint, SK.paint);
  g.box(-f, f - 1.9, 0.8, 1.0, -hw + 0.1, hw - 0.1, c, SK.paint);
  g.box(-f + 0.3, -f + 1.9, 1.0, 2.9, -hw + 0.14, hw - 0.14, GLASS, SK.glass);
  g.box(-f + 0.25, -f + 1.95, 2.9, 3.0, -hw + 0.08, hw - 0.08, c, SK.paint);
  for (const s of [1, -1]) for (const x of [-f + 0.3, -f + 1.9]) g.box(x - 0.05, x + 0.05, 1.0, 2.9, s * (hw - 0.15) - 0.04, s * (hw - 0.15) + 0.04, c, SK.paint);
  g.post(f - 0.7, 0.25, 0.05, 1.5, 2.6, 0x2a2a2c, SK.plain);
  for (const s of [1, -1]) {
    g.wheel(-f + 0.9, 0.82, s * (hw + 0.0), 0.82, 0.5, TYRE, SK.tyre, rim, 12);
    g.wheel(f - 0.45, 0.46, s * 0.55, 0.46, 0.22, TYRE, SK.tyre, rim, 10);
  }
  const l = lamps(g, f, -f + 0.1, 1.2, 0.7, 1.6);
  return { geo: g, len: L + 0.8, ...l, beacon: [-f + 1.1, 3.1, 0] };
}

/** A hay wagon towed behind a tractor: a flat bed piled with round bales. */
function wagon(rng: RNG): Built {
  const g = new PGeo();
  const L = 5.5;
  const f = L / 2;
  const hw = 1.0;
  g.box(-f, f, 0.7, 0.85, -hw, hw, 0x6a5a40, SK.board);
  g.box(f - 0.1, f + 1.0, 0.75, 0.82, -0.05, 0.05, TRIM, SK.plain);
  for (let k = 0; k < 3; k++) {
    const x = -f + 0.9 + k * 1.6;
    g.wheel(x, 1.5, 0, 0.7, 1.2, rng.chance(0.5) ? 0xb59a52 : 0xa8914a, SK.board, undefined, 10);
  }
  wheels(g, [-f + 0.9, -f + 1.8], 0.42, hw, 0.22);
  return { geo: g, len: L, front: [], rear: [[-f - 0.1, 0.9, 0.6], [-f - 0.1, 0.9, -0.6]] };
}

export function makeVehicle(kind: VehicleKind, rng: RNG): Built {
  switch (kind) {
    case 'sedan':
    case 'hatch':
      return car(rng, kind);
    case 'pickup':
      return pickup(rng);
    case 'van':
      return van(rng);
    case 'truck':
      return truck(rng);
    case 'semi':
      return semi(rng);
    case 'tractor':
      return tractor(rng);
    default:
      return wagon(rng);
  }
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
