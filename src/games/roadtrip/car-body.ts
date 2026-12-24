// The family car seen from outside: a long station wagon (an estate) packed for a road
// trip, with a roof rack of bags under a strap, the child's window (right rear) that winds
// up when the view steps outside and down again on the way back in, and a cabin seen
// through tinted glass: seats and headrests in the cabin's own colours, the parents as
// dark shapes in front, the dash and the wheel, the luggage in the back.
//
// Car coordinates as in car.ts: x forward, y up (0 is the road), z to the right. The
// shell is sized round the cabin car.ts lays out: door skin at z 0.9..0.98, the sill
// at y 1.0, window tops at 1.6, roof at 1.7, rear door x -1.6..0.04, windscreen from
// (1.36, 1.0) up to (0.72, 1.67), bonnet out to x 3.4.
//
// Parts: the sprung shell (bobs and leans with car.body's own motion), four wheels that
// stay on the road (the fronts steer with the bend), see-through glass, the sliding pane,
// and the lamps' glows at night. It shares the traffic's vehicle material (vehicle-mat.ts):
// clear-coated paint that mirrors the sky, wheels that turn and blur with speed, lamps,
// road grime that builds with the drive, a wet sheen in rain, snow on top in winter.
import * as THREE from 'three';
import { PGeo, SK } from './traffic-geo';
import { familyHull, glassZ, sweep, wrapPath, roundSection, type FSt } from './car-shell';
import { lampSet, plate, handles, grille, exhaust, applyLook, Zone, BODY } from './traffic-veh';
import { vehicleMaterial, vehU, releaseVehicleMaterial, VEH_SHARED } from './vehicle-mat';
import { env } from './env';

export interface CarBodyOptions {
  /** Paint colour (car.ts picks one: `car.paint`). */
  paint?: number;
  /** Plates and indicator style. */
  zone?: Zone;
  /** Bags on the roof rack. */
  luggage?: boolean;
  /** Which side the wheel is on (lane.ts): -1 across from the child (default), +1 in front of the child. */
  driver?: 1 | -1;
  /** Another car than the family wagon (cars.ts). */
  shape?: CarShape | null;
}

/**
 * A car, as it is built here. Whatever it is, the child's window is where the wagon's is: the stations at x -1.55
 * and 0.04 keep the wagon's sill, waist and roof (BELT, HW, HWT, TOP), since the arm and the pane are measured there.
 */
export interface CarShape {
  /** The hull (car-shell.ts), nose last; how far it swells out over the wheels; the colour above the waist. */
  st: FSt[];
  flare: number;
  upper: number;
  /** The wheels: along the car (front, rear), how far out their faces stand, their radius, width and rim. */
  wheels: { x: [number, number]; z: number; r: number; w: number; rim: number; rimK: number };
  /** The lamps' middles, for their glow at night: [x, y, out from the middle]. */
  head: readonly [number, number, number];
  tail: readonly [number, number, number];
  /** Panel gaps drawn on the paint (vehicle-mat.ts uSeams): three across the sides, one across the bonnet. */
  seams: [number, number, number, number];
  /** The shadow under it: its length and its middle. */
  shadow: [number, number];
  /** The cabin's colours through the glass; and how far it goes inside this hull: its floor's back and front, its lining's and half that's width, half its dash, the top of its back wall. */
  inside: typeof INSIDE;
  room: { back: number; front: number; roof: [number, number, number]; dash: number; wall: number };
  /** What rides behind the back seat. */
  cargo(g: PGeo): void;
  /** Everything on the hull: arches, lamps, bumpers, trim, the roof's load; and on a wheel's face. */
  trim(g: PGeo, zone: Zone, luggage: boolean): void;
  hub?(g: PGeo, out: 1 | -1): void;
}

export interface CarMotion {
  /** Road curvature (1/m, route.curve): the front wheels steer with it. */
  curve?: number;
  /** car.body: its bob and lean (car.ts) are carried, a little larger, by the sprung shell. */
  cabin?: THREE.Object3D;
  /** Where the camera is (car coordinates): a lamp's glow shows only from in front of it. */
  eye?: THREE.Vector3;
}

export interface CarBody {
  /** Add this to car.group. */
  readonly group: THREE.Group;
  readonly mesh: THREE.Mesh;
  /** Where the child's arm leaves the car (the open window's middle, at the sill), car coordinates. */
  readonly window: { x0: number; x1: number; sill: number; top: number; z: number };
  /** Each frame: speed m/s turns the wheels; brake 0..1 lights the brake lamps. */
  update(dt: number, speed: number, brake?: number, motion?: CarMotion): void;
  /** The wheel (and the driver) over to the other side: the child changed seats. */
  setDriver(driver: 1 | -1): void;
  /** Another colour of paint. */
  setPaint(paint: number): void;
  /** Another car altogether (null: the family wagon). */
  setShape(to: CarShape | null): void;
  /** The child's window: 0 wound down (as in the back seat), 1 closed. */
  setWindow(k: number): void;
  /**
   * 'outside': drawn normally. 'shadow': not drawn, but still casts its shadow (for the
   * child's view: the car's shadow on the road beside the window). 'hidden': neither.
   */
  setMode(mode: 'outside' | 'shadow' | 'hidden'): void;
  dispose(): void;
}

/** The cabin's colours (car.ts `C`), seen through the glass. */
export const INSIDE = { seat: 0x857a68, seatDark: 0x6d6354, dash: 0x4a4540, trim: 0x34302c, roof: 0xb4aa96, door: 0x7c705f, floor: 0x3a352f, plastic: 0x5e5850, belt: 0x3e3b37 };
const RUB = 0x101011;
const CHROME = 0xd0d4d8;
const RIM = 0xb8bcc0;
/** The hull's measures (see `shell`). */
const YB = 0.32;
const BELT = 1.02;
const HW = 0.98;
const HWT = 0.8;
const TOP = 1.71;
/** Wheels: centres along x, radius, tyre width; the track puts the tyre's face just proud of the arch. */
const WX = [2.4, -1.5];
const WR = 0.34;
const TW = 0.22;
const WZ = HW + 0.05 - TW / 2;
/** How far the lower body swells out over each wheel (car-shell.ts flare). */
const FLARE = 0.03;
/** The roof edge's radius (car-shell.ts `rt`): the glass runs from the waist up to TOP - RT. */
const RT = 0.075;
/** The child's window opening (the 'open' span) and its glass's lean (car-shell.ts section: band from g0 to g1). */
const WIN = (() => {
  const yr = TOP - RT;
  const zAt = (y: number) => glassZ(y, BELT, yr, HW, HWT, 0);
  return { x0: -1.55, x1: 0.04, g0: BELT + 0.03, g1: yr - 0.03, zAt };
})();

/** A dark wheel well behind each arch: a half cylinder from the arch's face in under the body. */
export function well(g: PGeo, x: number, y: number, R: number, out: 1 | -1): void {
  const n = 10;
  const zo = out * (HW + 0.02 + FLARE);
  const zi = out * (HW - 0.3);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI;
    const a1 = ((i + 1) / n) * Math.PI;
    const P = (a: number, z: number) => [x + Math.cos(a) * R, Math.max(YB - 0.02, y + Math.sin(a) * R), z];
    const N = (a: number) => [-Math.cos(a), -Math.sin(a), 0];
    g.quadN([P(a0, zo), P(a0, zi), P(a1, zi), P(a1, zo)], [N(a0), N(a0), N(a1), N(a1)], 0x0b0b0c, SK.rubber);
  }
  // The inner wall, so the well has a back.
  const c = [x, y, zi];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI;
    const a1 = ((i + 1) / n) * Math.PI;
    const P = (a: number) => [x + Math.cos(a) * R, Math.max(YB - 0.02, y + Math.sin(a) * R), zi];
    const nn = [0, 0, out];
    g.quadN([c, P(a0), P(a1), P(a1)], [nn, nn, nn, nn], 0x080809, SK.rubber);
  }
}

/** A ring (the steering wheel) round `c`, facing along `ax`. */
function ring(g: PGeo, c: number[], ax: THREE.Vector3, r: number, t: number, color: number, kind: number): void {
  const u = new THREE.Vector3(0, 0, 1);
  const v = new THREE.Vector3().crossVectors(ax, u).normalize();
  const n = 14;
  const P = (a: number, rr: number, d: number) => [c[0] + (Math.cos(a) * u.x + Math.sin(a) * v.x) * rr + ax.x * d, c[1] + (Math.cos(a) * u.y + Math.sin(a) * v.y) * rr + ax.y * d, c[2] + (Math.cos(a) * u.z + Math.sin(a) * v.z) * rr + ax.z * d];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const na = [ax.x, ax.y, ax.z];
    const nb = [-ax.x, -ax.y, -ax.z];
    g.quadN([P(a0, r - t, t / 2), P(a0, r, t / 2), P(a1, r, t / 2), P(a1, r - t, t / 2)], [na, na, na, na], color, kind);
    g.quadN([P(a0, r - t, -t / 2), P(a1, r - t, -t / 2), P(a1, r, -t / 2), P(a0, r, -t / 2)], [nb, nb, nb, nb], color, kind);
    const o0 = [Math.cos(a0) * u.x + Math.sin(a0) * v.x, Math.cos(a0) * u.y + Math.sin(a0) * v.y, Math.cos(a0) * u.z + Math.sin(a0) * v.z];
    const o1 = [Math.cos(a1) * u.x + Math.sin(a1) * v.x, Math.cos(a1) * u.y + Math.sin(a1) * v.y, Math.cos(a1) * u.z + Math.sin(a1) * v.z];
    g.quadN([P(a0, r, t / 2), P(a0, r, -t / 2), P(a1, r, -t / 2), P(a1, r, t / 2)], [o0, o0, o1, o1], color, kind);
  }
}

/** The family wagon. */
const WAGON: CarShape = (() => {
  const yb = YB;
  const belt = BELT;
  const hw = HW;
  const hwt = HWT;
  // An estate's profile: the tailgate glass nearly upright, a long flat roof crowned across, the
  // side glass leaning in, a long bonnet falling away to a rounded nose; the waist and roof give
  // way to one rounded shoulder ahead of the windscreen (soft).
  const st: FSt[] = [
    // The tail: rounded in plan and over the top of the tailgate, below the upright rear glass.
    { x: -2.53, yb: 0.47, belt: 0.95, top: 1.0, hw: 0.82, hwt: 0.72, soft: 1, n: 2 },
    { x: -2.47, yb: 0.43, belt: 0.99, top: 1.06, hw: 0.895, hwt: 0.8, role: 'rwq', n: 2, rt: 0.02 },
    { x: -2.36, yb, belt, top: 1.665, hw: 0.965, hwt: 0.79, role: 'pillar', n: 1 },
    { x: -2.2, yb, belt, top: 1.7, hw, hwt, role: 'cabin', n: 1 },
    { x: -1.72, yb, belt, top: TOP, hw, hwt, role: 'pillar', n: 1 },
    { x: -1.55, yb, belt, top: TOP, hw, hwt, role: 'open', n: 2 },
    { x: 0.04, yb, belt, top: TOP, hw, hwt, role: 'bpillar', n: 1 },
    { x: 0.2, yb, belt, top: TOP, hw, hwt, role: 'cabin', n: 1 },
    { x: 0.72, yb, belt, top: 1.695, hw, hwt, role: 'ws', n: 6 },
    { x: 1.38, yb, belt: 1.0, top: 1.045, hw, hwt: 0.86, soft: 0.45 },
    // The bonnet and wings: one broad rounded shoulder, falling away to a rounded nose.
    { x: 2.0, yb: 0.33, belt: 0.975, top: 1.012, hw: 0.978, hwt: 0.8, soft: 1 },
    { x: 2.75, yb: 0.34, belt: 0.93, top: 0.968, hw: 0.965, hwt: 0.79, soft: 1, n: 3 },
    { x: 3.08, yb: 0.36, belt: 0.87, top: 0.908, hw: 0.94, hwt: 0.77, soft: 1, n: 2 },
    { x: 3.28, yb: 0.4, belt: 0.8, top: 0.838, hw: 0.9, hwt: 0.74, soft: 1, n: 2 },
    { x: 3.37, yb: 0.45, belt: 0.72, top: 0.75, hw: 0.84, hwt: 0.7, soft: 1 },
  ];
  return {
    st,
    flare: FLARE,
    upper: BODY,
    wheels: { x: [WX[0], WX[1]], z: WZ, r: WR, w: TW, rim: RIM, rimK: 0.64 },
    head: [3.39, 0.68, 0.62],
    tail: [-2.555, 0.92, 0.74],
    seams: [1.32, 0.12, -1.6, 1.4],
    shadow: [6.5, 0.45],
    inside: INSIDE,
    room: { back: -2.3, front: 1.38, roof: [-2.3, 0.75, 0.84], dash: 0.9, wall: 1.6 },
    cargo(g) {
      // Bags and boxes in the back.
      const K = SK.interior;
      g.rbox(-2.2, -1.5, 0.38, 0.9, -0.8, -0.1, 0.05, 0x5a3a24, K);
      g.rbox(-2.15, -1.55, 0.38, 0.78, 0.05, 0.75, 0.03, 0x8a7a58, K);
      g.rbox(-2.0, -1.6, 0.78, 1.05, 0.15, 0.65, 0.08, 0x3a4a6a, K);
    },
    trim: wagonTrim,
  };
})();

/** Everything on the wagon's hull (not the wheels: they're their own meshes). */
function wagonTrim(g: PGeo, zone: Zone, luggage: boolean): void {
  const [yb, belt, hw, hwt] = [YB, BELT, HW, HWT];
  // Wheel arches: the painted lip, the dark gap, and the well behind with depth.
  for (const x of WX)
    for (const s of [1, -1] as const) {
      g.arch(x, WR, WR + 0.06, s * (hw + 0.012 + FLARE), s, yb, BODY);
      well(g, x, WR, WR + 0.05, s);
    }
  // Lamps (with chrome bezels), grille, bumpers with a chrome strip, plates, handles, exhaust.
  const L = { fx: 3.37, fy: 0.68, fz: 0.62, fw: 0.36, fh: 0.13, rx: -2.535, ry: 0.92, rz: 0.74, rw: 0.18, rh: 0.3, zone };
  lampSet(g, L);
  for (const s of [1, -1]) {
    const z0 = s * L.fz - L.fw / 2;
    const z1 = s * L.fz + L.fw / 2;
    g.rbox(L.fx - 0.17, L.fx - 0.004, L.fy - L.fh / 2 - 0.016, L.fy + L.fh / 2 + 0.016, z0 - 0.016, z1 + 0.016, 0.04, CHROME, SK.chrome);
  }
  grille(g, 3.37, 0.5, 0.66, 0.4);
  // The grille's bars (chrome, upright) and a badge.
  for (let k = -3; k <= 3; k++) g.box(3.36, 3.382, 0.505, 0.655, k * 0.11 - 0.008, k * 0.11 + 0.008, CHROME, SK.chrome);
  g.rbox(3.37, 3.39, 0.555, 0.605, -0.05, 0.05, 0.02, CHROME, SK.chrome);
  // Bumpers that wrap round the corners and tuck back along the sides, rounded in section, with a
  // chrome strip let into the face and a black lip under.
  const front = wrapPath(3.47, 1, 0.95, 0.24, 0.16);
  const rear = wrapPath(-2.65, -1, 0.95, 0.2, 0.14);
  sweep(g, front, roundSection(0.2, 0.3, 0.52, 0.07), BODY, SK.paint);
  sweep(g, rear, roundSection(0.2, 0.3, 0.55, 0.07), BODY, SK.paint);
  const strip = (t: number, y0: number, y1: number): [number, number][] => roundSection(0.03, y0, y1, 0.012).map(([o, y]) => [o + t, y]);
  sweep(g, front, strip(0.012, 0.428, 0.462), CHROME, SK.chrome);
  sweep(g, rear, strip(0.012, 0.468, 0.502), CHROME, SK.chrome);
  sweep(g, wrapPath(3.44, 1, 0.9, 0.2, 0.05), roundSection(0.12, 0.25, 0.31, 0.02), RUB, SK.rubber);
  sweep(g, wrapPath(-2.62, -1, 0.9, 0.15, 0.05), roundSection(0.12, 0.25, 0.31, 0.02), RUB, SK.rubber);
  plate(g, 3.48, 0.38, 1, zone);
  plate(g, -2.53, 0.74, -1, zone);
  // The tailgate's chrome handle strip over the plate.
  g.rbox(-2.538, -2.51, 0.85, 0.875, -0.32, 0.32, 0.008, CHROME, SK.chrome);
  handles(g, [0.95, -0.25], 0.94, hw);
  exhaust(g, -2.6, -0.55);
  // Mirrors: a painted housing on a black stalk, the silvered glass facing back.
  for (const s of [1, -1]) {
    const x = 1.12;
    const y = 1.1;
    const z0 = s > 0 ? hw + 0.03 : -hw - 0.22;
    const z1 = s > 0 ? hw + 0.22 : -hw - 0.03;
    g.rbox(x - 0.07, x + 0.06, y - 0.065, y + 0.065, z0, z1, 0.035, BODY, SK.paint, SK.rubber, SK.paint);
    g.box(x - 0.076, x - 0.068, y - 0.05, y + 0.05, z0 + 0.015, z1 - 0.015, 0xcfd6dc, SK.chrome);
    g.box(x - 0.03, x + 0.03, y - 0.05, y - 0.015, Math.min(s * (hw - 0.03), s * (hw + 0.05)), Math.max(s * (hw - 0.03), s * (hw + 0.05)), RUB, SK.rubber);
  }
  // Chrome along the waist under the side glass; a black rubbing strip along the doors.
  for (const s of [1, -1]) {
    g.box(-2.22, 1.3, belt - 0.004, belt + 0.014, Math.min(s * (hw - 0.034), s * (hw - 0.006)), Math.max(s * (hw - 0.034), s * (hw - 0.006)), CHROME, SK.chrome);
    g.rbox(-1.04, 1.94, 0.6, 0.66, Math.min(s * (hw - 0.004), s * (hw + 0.028)), Math.max(s * (hw - 0.004), s * (hw + 0.028)), 0.012, 0x1a1a1c, SK.rubber);
    // The roof's drip rail: a thin chrome line along the top of the side glass.
    g.box(-2.25, 0.74, TOP - 0.07, TOP - 0.055, Math.min(s * (hwt - 0.005), s * (hwt + 0.012)), Math.max(s * (hwt - 0.005), s * (hwt + 0.012)), CHROME, SK.chrome);
  }
  // The fuel flap on the left rear quarter, and its gap.
  g.rbox(-2.08, -1.88, 0.74, 0.9, -hw - 0.016, -hw + 0.02, 0.03, RUB, SK.rubber);
  g.rbox(-2.07, -1.89, 0.75, 0.89, -hw - 0.022, -hw + 0.02, 0.028, BODY, SK.paint);
  // The window rubbers: the child's window slot along the door top, the pillars between the doors.
  g.box(-1.55, 0.04, belt - 0.005, belt + 0.01, 0.93, hw - 0.005, 0x111111, SK.rubber);
  g.box(0.0, 0.06, belt, 1.6, 0.88, 0.95, 0x111111, SK.rubber);
  // The cowl under the windscreen, and the wipers parked along it.
  // (The glass's foot is at about y 1.10 by x 1.27, 1.04 by the bonnet's edge at 1.38.)
  g.box(1.3, 1.4, 1.0, 1.052, -0.86, 0.86, 0x161617, SK.rubber);
  for (const [z0, z1] of [[-0.74, -0.06], [0.04, 0.68]] as const) {
    g.rbox(1.245, 1.28, 1.108, 1.124, z0, z1, 0.006, 0x0e0e0f, SK.rubber);
    g.rbox(1.27, 1.34, 1.06, 1.1, z0 - 0.02, z0 + 0.04, 0.01, 0x0e0e0f, SK.rubber);
  }
  // An aerial at the back of the roof.
  g.post(-2.0, -0.45, 0.005, 1.72, 2.12, 0x101011, SK.rubber, 4);
  // Roof rails, cross bars, and the luggage under a strap.
  const R = 1.72;
  for (const s of [1, -1]) g.rbox(-2.15, 0.55, R, R + 0.05, s * 0.66 - 0.03, s * 0.66 + 0.03, 0.02, 0x2a2a2c, SK.plain);
  for (const x of [-1.6, -0.2]) g.rbox(x - 0.03, x + 0.03, R + 0.05, R + 0.08, -0.72, 0.72, 0.01, 0x3a3a3c, SK.chrome);
  if (luggage) {
    g.rbox(-1.95, -1.05, R + 0.08, R + 0.42, -0.55, -0.02, 0.06, 0x7a4a2a, SK.plain); // suitcase
    g.rbox(-1.92, -1.08, R + 0.42, R + 0.45, -0.4, -0.15, 0.01, 0x2a2a2a, SK.plain); // its handle
    g.rbox(-1.95, -0.85, R + 0.08, R + 0.36, 0.04, 0.58, 0.12, 0x2f5a8a, SK.plain); // duffel
    g.rbox(-0.8, -0.05, R + 0.08, R + 0.3, -0.5, 0.5, 0.1, 0x5a6a3a, SK.plain); // rolled tent bag
    g.rbox(-0.75, -0.1, R + 0.3, R + 0.4, -0.2, 0.25, 0.05, 0xb06a2a, SK.plain); // sleeping bag
    // Straps over the top of the bags and down to the rails, with their buckles.
    for (const [x, top] of [[-1.5, 0.43], [-0.45, 0.41]] as const) {
      g.box(x - 0.022, x + 0.022, R + top, R + top + 0.012, -0.56, 0.58, 0xb08a20, SK.plain);
      for (const s of [1, -1]) g.box(x - 0.022, x + 0.022, R + 0.06, R + top + 0.01, s * 0.6 - 0.006, s * 0.6 + 0.006, 0xb08a20, SK.plain);
      g.box(x - 0.03, x + 0.03, R + top - 0.002, R + top + 0.02, 0.18, 0.24, 0x9aa0a4, SK.chrome);
    }
  }
}

/** The cabin seen through the glass and the open window (the cabin's colours; the interior surface darkens them). */
function cabin(g: PGeo, driver: 1 | -1, S: CarShape): void {
  const K = SK.interior;
  const INSIDE = S.inside;
  const { back: b, front: f, roof, dash, wall } = S.room;
  /** The driver's middle, across the car. */
  const dz = 0.42 * driver;
  // Floor, roof lining, door cards (both sides), the back wall of the cargo bay.
  g.box(b, f, 0.3, 0.38, -0.92, 0.92, INSIDE.floor, K);
  g.box(roof[0], roof[1], 1.6, 1.66, -roof[2], roof[2], INSIDE.roof, K);
  for (const s of [1, -1]) {
    g.box(b, f, 0.36, 1.02, s > 0 ? 0.86 : -0.92, s > 0 ? 0.92 : -0.86, INSIDE.door, K);
    g.box(-1.15, -0.35, 0.78, 0.84, s > 0 ? 0.78 : -0.88, s > 0 ? 0.88 : -0.78, INSIDE.seat, K); // armrest
    g.box(-1.55, 0.04, 0.98, 1.02, s > 0 ? 0.84 : -0.9, s > 0 ? 0.9 : -0.84, INSIDE.trim, K); // door top
  }
  // (Narrower above the waist, inside the leaning glass and the D pillars.)
  g.box(b - 0.04, b + 0.02, 0.38, 1.02, -0.9, 0.9, INSIDE.door, K);
  g.box(b - 0.04, b + 0.02, 1.02, wall, -0.76, 0.76, INSIDE.door, K);
  // The dash, the cluster's hood in front of the driver, the wheel on its column.
  g.box(1.1, 1.38, 0.6, 1.0, -dash, dash, INSIDE.dash, K);
  g.box(0.95, 1.12, 0.85, 1.0, -dash, dash, INSIDE.dash, K);
  g.rbox(0.98, 1.12, 1.0, 1.06, dz - 0.2, dz + 0.2, 0.03, INSIDE.trim, K);
  g.box(1.02, 1.1, 0.6, 0.84, -0.12, 0.12, INSIDE.plastic, K);
  const ax = new THREE.Vector3(-0.85, 0.52, 0).normalize();
  ring(g, [0.86, 0.95, dz], ax, 0.19, 0.035, 0x1e1c1a, K);
  g.box(0.86, 1.06, 0.86, 0.92, dz - 0.03, dz + 0.03, 0x1e1c1a, K);
  // Front seats: cushion, back, headrest; the rear bench and its headrests; luggage behind.
  for (const z of [0.42, -0.42]) {
    g.box(0.3, 0.82, 0.36, 0.55, z - 0.26, z + 0.26, INSIDE.seat, K);
    g.rbox(0.18, 0.36, 0.55, 1.18, z - 0.26, z + 0.26, 0.06, INSIDE.seat, K);
    g.rbox(0.2, 0.32, 1.22, 1.38, z - 0.15, z + 0.15, 0.04, INSIDE.seatDark, K);
    g.box(0.24, 0.28, 1.17, 1.23, z - 0.06, z - 0.04, 0x9aa0a4, K);
    g.box(0.24, 0.28, 1.17, 1.23, z + 0.04, z + 0.06, 0x9aa0a4, K);
  }
  g.box(-1.2, -0.45, 0.36, 0.62, -0.86, 0.86, INSIDE.seat, K);
  g.rbox(-1.38, -1.18, 0.6, 1.18, -0.86, 0.86, 0.06, INSIDE.seat, K);
  for (const z of [0.5, -0.5]) g.rbox(-1.36, -1.22, 1.2, 1.36, z - 0.14, z + 0.14, 0.04, INSIDE.seatDark, K);
  // The seat belt down the pillar beside the child.
  g.box(0.0, 0.05, 0.75, 1.42, 0.8, 0.84, INSIDE.belt, K);
  // The driver: a dark shape against the headrest (shoulders, a head), no face. (The passenger seat
  // is empty, as it is from the back seat.)
  for (const [z, shirt, hair] of [[dz, 0x3a4652, 0x2a2018]] as const) {
    g.rbox(0.3, 0.56, 0.9, 1.16, z - 0.21, z + 0.21, 0.09, shirt, K);
    g.rbox(0.42, 0.5, 1.12, 1.2, z - 0.06, z + 0.06, 0.03, 0x5a4636, K);
    g.rbox(0.36, 0.58, 1.19, 1.42, z - 0.09, z + 0.09, 0.08, hair, K);
  }
  S.cargo(g);
}

/** Split a vehicle geometry into two index groups: everything else (group 0), then the glass (group 1). */
function splitGlass(geo: THREE.BufferGeometry): void {
  const idx = geo.index!.array;
  const kind = geo.getAttribute('aKind').array;
  const rest: number[] = [];
  const glass: number[] = [];
  for (let i = 0; i < idx.length; i += 3) {
    const t = Math.round(kind[idx[i]]) === SK.glass ? glass : rest;
    t.push(idx[i], idx[i + 1], idx[i + 2]);
  }
  geo.setIndex([...rest, ...glass]);
  geo.clearGroups();
  geo.addGroup(0, rest.length, 0);
  geo.addGroup(rest.length, glass.length, 1);
}

/** One wheel (tyre and rim) round its own centre at the origin, its face toward `out`. */
function wheelGeo(out: 1 | -1, S: CarShape): THREE.BufferGeometry {
  const g = new PGeo();
  const { r, w, rim, rimK } = S.wheels;
  g.tyre(0, r, out * (w / 2), r, w, out, rim, rimK);
  S.hub?.(g, out);
  return g.geometry();
}

/** The child's window glass: a pane in the leaning opening, its top edge at `yt`; positions written in place. */
function paneGeo(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const n = 8;
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const lean = new THREE.Vector3(0, HW - 0.02 - HWT, WIN.g1 - BELT).normalize(); // (y, z) of the outward normal
  const nrm = new Float32Array(n * 3);
  for (let i = 0; i < 4; i++) nrm.set([0, lean.y, lean.z], i * 3);
  for (let i = 4; i < 8; i++) nrm.set([0, 1, 0], i * 3);
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  geo.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(n).fill(SK.glass), 1));
  geo.setAttribute('aAux', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
  geo.setIndex([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7]); // (the pane wound to face out: +z)
  return geo;
}
function setPane(geo: THREE.BufferGeometry, k: number): void {
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  const x0 = WIN.x0 + 0.01;
  const x1 = WIN.x1 - 0.01;
  const yt = BELT - 0.01 + (WIN.g1 + 0.012 - (BELT - 0.01)) * k;
  const yb = BELT - 0.04;
  const z = (y: number) => WIN.zAt(y) - 0.014;
  const zt = z(yt);
  p.setXYZ(0, x0, yb, z(yb));
  p.setXYZ(1, x0, yt, zt);
  p.setXYZ(2, x1, yt, zt);
  p.setXYZ(3, x1, yb, z(yb));
  // The glass's top edge (5 mm thick), catching the light.
  p.setXYZ(4, x0, yt, zt - 0.005);
  p.setXYZ(5, x0, yt, zt);
  p.setXYZ(6, x1, yt, zt);
  p.setXYZ(7, x1, yt, zt - 0.005);
  p.needsUpdate = true;
  geo.computeBoundingSphere();
}

/** A lamp's glow: `core` a small hot centre that falls off fast (the lens itself), else a wide soft bloom. */
function glowTexture(core: boolean): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d')!;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  if (core) {
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.34, 'rgba(255,255,255,0.3)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.06)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
  } else {
    // (Roughly 1/r^2 beyond a soft middle, as light scattered in the eye and the air.)
    for (let k = 0; k <= 10; k++) {
      const r = k / 10;
      g.addColorStop(r, `rgba(255,255,255,${(0.5 / (1 + 40 * r * r)) * (1 - r) ** 1.5})`);
    }
  }
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

/** The headlamps' light on the road: two beams, bright close in and spreading as they reach ahead. */
function beamTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 64;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  const img = c.createImageData(W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1); // 0 at the bumper, 1 far ahead
      const v = (y / (H - 1)) * 2 - 1; // across, -1..1
      let a = 0;
      for (const zc of [-0.2, 0.2]) {
        const w = 0.14 + 0.5 * u;
        const d = Math.abs(v - zc * (1 - u * 0.5)) / w;
        a += Math.exp(-d * d * 2.2);
      }
      // (Faint right at the bumper, brightest a few metres out, fading with distance; soft at the sides.)
      const near = Math.min(1, u / 0.18);
      a = Math.min(1, a * 0.7) * near * near * (3 - 2 * near) * (1 - u) ** 1.4 * Math.max(0, 1 - Math.abs(v) ** 6);
      const i = (y * W + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(a * 255);
    }
  c.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(cv);
}

export function buildCarBody(opts: CarBodyOptions = {}): CarBody {
  const zone = opts.zone ?? 'us';
  let S = opts.shape ?? WAGON;
  const build = (driver: 1 | -1) => {
    const g = new PGeo();
    familyHull(g, S.st, BODY, { x: S.wheels.x, r: S.wheels.r + 0.06 }, S.flare, S.upper);
    S.trim(g, zone, opts.luggage ?? true);
    cabin(g, driver, S);
    const geo = g.geometry();
    splitGlass(geo);
    return geo;
  };
  let driver = opts.driver ?? -1;
  const paint = opts.paint ?? 0x8a2a2a;
  const mat = vehicleMaterial(paint);
  const look = {
    seams: S.seams,
    belt: BELT,
    // (No painted headrests on the glass: the cabin itself shows through it.)
    seats: [0, 0] as [number, number],
    metal: 0.35,
    dirt: 0.15,
    plate: zone === 'cn' ? 0x1f4aa8 : 0xf0efe8,
    ink: zone === 'cn' ? 0xf2f2f2 : 0x14161c,
  };
  applyLook(mat, look);
  // Seen through the open window the far side's pillars, glass and doors must close the
  // cabin in: draw both faces (inside they're dark and lit by the cabin's ambient).
  mat.side = THREE.DoubleSide;
  // The glass: the same surfaces, see-through (tinted, Fresnel toward a mirror at grazing angles).
  const glassMat = vehicleMaterial(paint);
  applyLook(glassMat, look);
  vehU(glassMat).uGlassA.value = 0.62;
  glassMat.transparent = true;
  glassMat.depthWrite = false;
  glassMat.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(build(driver), [mat, glassMat]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // The child's window pane.
  const pane = paneGeo();
  setPane(pane, 0);
  const paneMesh = new THREE.Mesh(pane, glassMat);
  paneMesh.visible = false;
  paneMesh.renderOrder = 1;
  // The wheels: rear pair fixed, front pair turning on their pivots.
  const wheels: THREE.Mesh[] = [];
  const fronts: THREE.Object3D[] = [];
  for (const front of [true, false])
    for (let k = 0; k < 2; k++) {
      const w = new THREE.Mesh(undefined, mat);
      w.castShadow = true;
      w.receiveShadow = true;
      wheels.push(w);
      if (front) fronts.push(w);
    }
  // The contact shadow under the car.
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 64;
  const c = cv.getContext('2d')!;
  // Opaque black, then the blurred white patch: alphaMap reads the green channel.
  c.fillStyle = '#000';
  c.fillRect(0, 0, 128, 64);
  c.filter = 'blur(7px)';
  c.fillStyle = '#fff';
  c.beginPath();
  c.roundRect(12, 12, 104, 40, 14);
  c.fill();
  const shadowMat = new THREE.MeshBasicMaterial({ alphaMap: new THREE.CanvasTexture(cv), color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const under = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowMat);
  // Lamps at night: each lamp a small hot core on its lens, and a soft bloom round it that swells
  // as the eye comes round into the lamp's beam (the tails' brighter when braking); the
  // headlamps' beams lying on the road ahead.
  const coreTex = glowTexture(true);
  const bloomTex = glowTexture(false);
  const beamTex = beamTexture();
  const sprite = (map: THREE.Texture, color: number) => new THREE.SpriteMaterial({ map, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  const headCore = sprite(coreTex, 0xfff6e0);
  const headBloom = sprite(bloomTex, 0xffe8b8);
  const tailCore = sprite(coreTex, 0xff4a2a);
  const tailBloom = sprite(bloomTex, 0xff2810);
  type Glow = { sp: THREE.Sprite; head: boolean; core: boolean; s: number };
  const glows: Glow[] = [];
  for (const s of [1, -1]) {
    for (const core of [true, false]) {
      const h = new THREE.Sprite(core ? headCore : headBloom);
      const t = new THREE.Sprite(core ? tailCore : tailBloom);
      glows.push({ sp: h, head: true, core, s }, { sp: t, head: false, core, s });
    }
  }
  const poolMat = new THREE.MeshBasicMaterial({ map: beamTex, color: 0xffe6b8, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), poolMat);
  pool.scale.set(26, 1, 9);
  // The sprung part: the shell, the glass, the pane, the lamps.
  const sprung = new THREE.Group();
  sprung.add(mesh, paneMesh, ...glows.map((x) => x.sp));
  const group = new THREE.Group();
  group.name = 'car-body';
  group.add(sprung, ...wheels, under, pool);
  const u = vehU(mat);
  const ug = vehU(glassMat);
  /** Where the car's wheels, lamps and shadow are. */
  const place = () => {
    const W = S.wheels;
    const wg = [wheelGeo(1, S), wheelGeo(-1, S)];
    wheels.forEach((w, i) => {
      w.geometry.dispose();
      w.geometry = wg[i % 2];
      w.position.set(W.x[i >> 1], 0, (i % 2 ? -1 : 1) * W.z);
    });
    under.scale.set(S.shadow[0], 1, 2.6);
    under.position.set(S.shadow[1], 0.02, 0);
    for (const { sp, head, core, s } of glows) {
      const [x, y, z] = head ? S.head : S.tail;
      sp.position.set(x + (core ? 0 : head ? 0.11 : -0.105), y, s * z);
    }
    pool.position.set(S.head[0] + 12.91, 0.04, 0);
  };
  place();
  let dist = 0;
  let travel = 0;
  let steer = 0;
  let mode: 'outside' | 'shadow' | 'hidden' = 'outside';
  let win = -1;
  return {
    group,
    mesh,
    window: { x0: -1.55, x1: 0.04, sill: 1.02, top: 1.62, z: 0.98 },
    update(dt, speed, brake = 0, m = {}) {
      dist = (dist + speed * dt) % 6283.185;
      travel += speed * dt;
      // Road grime builds over the first hour or so of driving, faster on wet roads.
      const dirt = Math.min(0.95, 0.12 + 0.6 * (1 - Math.exp(-travel / 40000)) + 0.12 * env.wet);
      for (const x of [u, ug]) {
        x.uSnow.value = env.snowCover;
        x.uDist.value = dist;
        x.uSpeed.value = speed;
        x.uBrake.value = brake;
        x.uDirt.value = dirt;
      }
      if (mode !== 'outside') return;
      // Front wheels steer into the bend (Ackermann's mean angle for the wheelbase), eased.
      const want = -Math.atan((S.wheels.x[0] - S.wheels.x[1]) * (m.curve ?? 0)) * 1.6;
      steer += (Math.max(-0.5, Math.min(0.5, want)) - steer) * Math.min(1, dt * 3);
      for (const w of fronts) w.rotation.y = steer;
      // The body rides on its springs: car.body's bob and lean, larger, and a dip of the nose under braking.
      const cb = m.cabin;
      if (cb) {
        sprung.position.y = cb.position.y * 1.8;
        sprung.rotation.x = cb.rotation.x * 1.3;
        sprung.rotation.z += (-brake * 0.014 - sprung.rotation.z) * Math.min(1, dt * 4);
      }
      // Lamps after dark.
      const night = VEH_SHARED.uNight.value;
      const on = night > 0.25;
      // (How squarely the eye looks into each pair of lamps: 1 straight down the beam, 0 from the side or behind.)
      let faceH = 1;
      let faceT = 1;
      if (m.eye) {
        const [hx, hy] = S.head;
        const [tx, ty] = S.tail;
        const dh = Math.hypot(m.eye.x - hx, m.eye.y - hy, m.eye.z) || 1;
        const dt = Math.hypot(m.eye.x - tx, m.eye.y - ty, m.eye.z) || 1;
        faceH = Math.max(0, Math.min(1, ((m.eye.x - hx) / dh + 0.12) / 1.12));
        faceT = Math.max(0, Math.min(1, ((tx - m.eye.x) / dt + 0.12) / 1.12));
      }
      for (const { sp, head, core } of glows) {
        const face = head ? faceH : faceT;
        const lit = head ? (on ? night : 0) : Math.max(on ? night * 0.7 : 0, brake);
        sp.visible = lit > 0.02 && face > 0.01;
        if (!sp.visible) continue;
        if (core) sp.scale.setScalar((head ? 0.2 : 0.16 + brake * 0.06) * (0.5 + 0.5 * Math.sqrt(face)));
        // The bloom: small and faint from the side, wide when the lamp looks right at you.
        else sp.scale.setScalar((head ? 0.35 + 2.2 * face ** 3 : 0.3 + 0.9 * face ** 3 + brake * 0.4) * Math.min(1, lit * 1.4));
      }
      headCore.opacity = Math.min(1, night * 1.6);
      headBloom.opacity = Math.min(1, night * 1.4) * (0.35 + 0.65 * faceH ** 2);
      tailCore.opacity = Math.min(1, Math.max(night, brake) * 1.5);
      tailBloom.opacity = (0.3 + 0.7 * faceT ** 2) * Math.min(1, Math.max(night * 0.7, brake));
      pool.visible = on;
      poolMat.opacity = Math.min(0.32, night * 0.42);
    },
    setDriver(to) {
      if (to === driver) return;
      driver = to;
      mesh.geometry.dispose();
      mesh.geometry = build(to);
    },
    setPaint(to) {
      for (const x of [u, ug]) x.uPaint.value.setHex(to);
    },
    setShape(to) {
      if ((to ?? WAGON) === S) return;
      S = to ?? WAGON;
      mesh.geometry.dispose();
      mesh.geometry = build(driver);
      for (const x of [u, ug]) x.uSeams.value.set(...S.seams);
      place();
    },
    setWindow(k) {
      k = Math.max(0, Math.min(1, k));
      if (Math.abs(k - win) < 1e-4) return;
      win = k;
      setPane(pane, k);
      paneMesh.visible = mode === 'outside' && k > 0.01;
    },
    setMode(next) {
      mode = next;
      group.visible = next !== 'hidden';
      for (const x of [mat, glassMat]) x.colorWrite = next === 'outside';
      mat.depthWrite = next === 'outside';
      under.visible = next === 'outside';
      paneMesh.visible = next === 'outside' && win > 0.01;
      if (next !== 'outside') {
        for (const x of glows) x.sp.visible = false;
        pool.visible = false;
        sprung.position.set(0, 0, 0);
        sprung.rotation.set(0, 0, 0);
        for (const w of fronts) w.rotation.y = 0;
        steer = 0;
      }
    },
    dispose() {
      group.removeFromParent();
      mesh.geometry.dispose();
      pane.dispose();
      for (const w of wheels) w.geometry.dispose();
      shadowMat.alphaMap?.dispose();
      shadowMat.dispose();
      for (const t of [coreTex, bloomTex, beamTex]) t.dispose();
      for (const x of [headCore, headBloom, tailCore, tailBloom]) x.dispose();
      poolMat.dispose();
      pool.geometry.dispose();
      under.geometry.dispose();
      for (const x of [mat, glassMat]) {
        x.colorWrite = true;
        x.depthWrite = true;
        x.transparent = false;
        x.side = THREE.FrontSide;
        vehU(x).uGlassA.value = 1;
        releaseVehicleMaterial(x);
      }
    },
  };
}

/**
 * Demo hook: with `?carbody` in the address, build the body and put it on the car
 * (`car.group`, so it pitches with the grade but doesn't bob with the cabin). Returns
 * it (call `update` each frame), or null without the parameter.
 */
export function carBodyDemo(car: { group: THREE.Object3D; paint: number }): CarBody | null {
  if (!new URLSearchParams(location.search).has('carbody')) return null;
  const body = buildCarBody({ paint: car.paint });
  car.group.add(body.group);
  return body;
}
