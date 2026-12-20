// The family car seen from outside: a long station wagon (an estate) packed for a road
// trip, with a roof rack of bags under a strap, the child's window (right rear) wound
// all the way down, and a dark cabin behind the glass: seats and headrests, the dash,
// door cards, the luggage in the back.
//
// Car coordinates as in car.ts: x forward, y up (0 is the road), z to the right. The
// shell is sized round the cabin car.ts lays out: door skin at z 0.9..0.98, the sill
// at y 1.0, window tops at 1.6, roof at 1.7, rear door x -1.6..0.04, windscreen from
// (1.36, 1.0) up to (0.72, 1.67), bonnet out to x 3.4.
//
// It shares the traffic's vehicle material (vehicle-mat.ts): clear-coated paint, glass
// that mirrors the sky, wheels that turn and blur with speed, lamps at night.
import * as THREE from 'three';
import { PGeo, SK, HSt } from './traffic-geo';
import { wheelSet, lampSet, plate, mirrors, handles, bumper, grille, exhaust, applyLook, Zone, BODY } from './traffic-veh';
import { vehicleMaterial, vehU, releaseVehicleMaterial } from './vehicle-mat';

export interface CarBodyOptions {
  /** Paint colour (car.ts picks one: `car.paint`). */
  paint?: number;
  /** Plates and indicator style. */
  zone?: Zone;
  /** Bags on the roof rack. */
  luggage?: boolean;
}

export interface CarBody {
  /** Add this to car.group (or car.body, to bob with the cabin). */
  readonly group: THREE.Group;
  readonly mesh: THREE.Mesh;
  /** Where the child's arm leaves the car (the open window's middle, at the sill), car coordinates. */
  readonly window: { x0: number; x1: number; sill: number; top: number; z: number };
  /** Each frame: speed m/s turns the wheels; brake 0..1 lights the brake lamps. */
  update(dt: number, speed: number, brake?: number): void;
  /**
   * 'outside': drawn normally. 'shadow': not drawn, but still casts its shadow (for the
   * child's view: the car's shadow on the road beside the window). 'hidden': neither.
   */
  setMode(mode: 'outside' | 'shadow' | 'hidden'): void;
  dispose(): void;
}

const INSIDE = { seat: 0x6d6354, seatDark: 0x4a4339, dash: 0x2e2a26, trim: 0x1e1c1a, roof: 0x8a8272, door: 0x5c5246, floor: 0x262420 };

/** The shell and everything on it. */
function shell(zone: Zone, luggage: boolean): PGeo {
  const g = new PGeo();
  const yb = 0.32;
  const belt = 1.02;
  const hw = 0.98;
  const hwt = 0.8;
  const st: HSt[] = [
    { x: -2.45, yb: 0.44, belt: 1.0, top: 1.06, hw: 0.9, hwt: 0.82, role: 'rwq', n: 1 },
    { x: -2.34, yb, belt, top: 1.67, hw: 0.97, hwt, role: 'pillar', n: 1 },
    { x: -2.2, yb, belt, top: 1.7, hw, hwt, role: 'cabin', n: 1 },
    { x: -1.72, yb, belt, top: 1.71, hw, hwt, role: 'pillar', n: 1 },
    { x: -1.55, yb, belt, top: 1.71, hw, hwt, role: 'open', n: 2 },
    { x: 0.04, yb, belt, top: 1.71, hw, hwt, role: 'bpillar', n: 1 },
    { x: 0.2, yb, belt, top: 1.71, hw, hwt, role: 'cabin', n: 1 },
    { x: 0.72, yb, belt, top: 1.69, hw, hwt, role: 'ws', n: 4 },
    { x: 1.38, yb, belt: 1.0, top: 1.04, hw, hwt: 0.9 },
    // The bonnet falls away to a rounded nose (no sharp front edge).
    { x: 2.75, yb: 0.34, belt: 0.92, top: 0.96, hw: 0.965, hwt: 0.87, n: 1 },
    { x: 3.08, yb: 0.36, belt: 0.86, top: 0.9, hw: 0.94, hwt: 0.83, n: 1 },
    { x: 3.28, yb: 0.4, belt: 0.78, top: 0.83, hw: 0.9, hwt: 0.78, n: 1 },
    { x: 3.37, yb: 0.45, belt: 0.7, top: 0.74, hw: 0.84, hwt: 0.74 },
  ];
  g.hull(st, BODY, SK.paint);
  // Wheels: front under the bonnet, rear under the cargo floor's front.
  wheelSet(g, [2.4, -1.5], 0.34, hw, yb, 0.22, 0xb8bcc0, 0.62);
  // Lamps, grille, bumpers, plates, mirrors, handles, exhaust.
  lampSet(g, { fx: 3.37, fy: 0.68, fz: 0.62, fw: 0.36, fh: 0.13, rx: -2.48, ry: 0.92, rz: 0.78, rw: 0.18, rh: 0.3, zone });
  grille(g, 3.37, 0.5, 0.66, 0.4);
  bumper(g, 3.25, 3.48, 0.3, 0.52, 0.9);
  bumper(g, -2.58, -2.36, 0.3, 0.55, 0.9);
  plate(g, 3.48, 0.42, 1, zone);
  plate(g, -2.47, 0.74, -1, zone);
  mirrors(g, 1.12, 1.1, hw);
  handles(g, [0.95, -0.25], 0.94, hw);
  exhaust(g, -2.55, -0.55);
  // The open window: the glass's top edge just showing above the door, and the rubber in the frame.
  g.box(-1.5, 0.0, belt - 0.02, belt + 0.012, 0.9, 0.93, 0x1a2228, SK.glass);
  g.box(-1.55, 0.04, belt - 0.005, belt + 0.01, 0.93, hw - 0.005, 0x111111, SK.rubber);
  g.box(0.0, 0.06, belt, 1.6, 0.88, 0.95, 0x111111, SK.rubber);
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
    // Straps over the top of the bags and down to the rails.
    for (const [x, top] of [[-1.5, 0.43], [-0.45, 0.41]] as const) {
      g.box(x - 0.022, x + 0.022, R + top, R + top + 0.012, -0.56, 0.58, 0xb08a20, SK.plain);
      for (const s of [1, -1]) g.box(x - 0.022, x + 0.022, R + 0.06, R + top + 0.01, s * 0.6 - 0.006, s * 0.6 + 0.006, 0xb08a20, SK.plain);
    }
  }
  return g;
}

/** The cabin seen through the glass and the open window. */
function cabin(g: PGeo): void {
  const K = SK.interior;
  // Floor, roof lining, door cards (both sides), the back wall of the cargo bay.
  g.box(-2.3, 1.38, 0.3, 0.38, -0.92, 0.92, INSIDE.floor, K);
  g.box(-2.3, 0.75, 1.6, 1.66, -0.84, 0.84, INSIDE.roof, K);
  for (const s of [1, -1]) {
    g.box(-2.3, 1.38, 0.36, 1.02, s > 0 ? 0.86 : -0.92, s > 0 ? 0.92 : -0.86, INSIDE.door, K);
    g.box(-1.15, -0.35, 0.78, 0.84, s > 0 ? 0.78 : -0.88, s > 0 ? 0.88 : -0.78, INSIDE.seat, K); // armrest
  }
  g.box(-2.34, -2.28, 0.38, 1.6, -0.9, 0.9, INSIDE.door, K);
  // The dash and the wheel.
  g.box(1.1, 1.38, 0.6, 1.0, -0.9, 0.9, INSIDE.dash, K);
  g.box(0.95, 1.12, 0.85, 1.0, -0.9, 0.9, INSIDE.dash, K);
  g.post(0.95, -0.42, 0.17, 0.92, 0.96, INSIDE.trim, K, 10);
  // Front seats (backs and headrests), the rear bench (its back and the child's corner), luggage behind.
  for (const z of [0.42, -0.42]) {
    g.box(0.3, 0.82, 0.36, 0.55, z - 0.26, z + 0.26, INSIDE.seat, K);
    g.rbox(0.18, 0.36, 0.55, 1.18, z - 0.26, z + 0.26, 0.06, INSIDE.seat, K);
    g.rbox(0.2, 0.32, 1.22, 1.38, z - 0.15, z + 0.15, 0.04, INSIDE.seatDark, K);
  }
  g.box(-1.2, -0.45, 0.36, 0.62, -0.86, 0.86, INSIDE.seat, K);
  g.rbox(-1.38, -1.18, 0.6, 1.18, -0.86, 0.86, 0.06, INSIDE.seat, K);
  for (const z of [0.5, -0.5]) g.rbox(-1.36, -1.22, 1.2, 1.36, z - 0.14, z + 0.14, 0.04, INSIDE.seatDark, K);
  // Bags and boxes in the back.
  g.rbox(-2.2, -1.5, 0.38, 0.9, -0.8, -0.1, 0.05, 0x5a3a24, K);
  g.rbox(-2.15, -1.55, 0.38, 0.78, 0.05, 0.75, 0.03, 0x8a7a58, K);
  g.rbox(-2.0, -1.6, 0.78, 1.05, 0.15, 0.65, 0.08, 0x3a4a6a, K);
}

export function buildCarBody(opts: CarBodyOptions = {}): CarBody {
  const zone = opts.zone ?? 'us';
  const g = shell(zone, opts.luggage ?? true);
  cabin(g);
  const geometry = g.geometry();
  const mat = vehicleMaterial(opts.paint ?? 0x8a2a2a);
  applyLook(mat, {
    seams: [1.32, 0.12, -1.6, 1.4],
    belt: 1.02,
    seats: [0.26, -1.3],
    metal: 0.35,
    dirt: 0.35,
    plate: zone === 'cn' ? 0x1f4aa8 : 0xf0efe8,
    ink: zone === 'cn' ? 0xf2f2f2 : 0x14161c,
  });
  // Seen through the open window the far side's pillars, glass and doors must close the
  // cabin in: draw both faces (inside they're dark and lit by the cabin's ambient).
  mat.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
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
  under.scale.set(6.5, 1, 2.6);
  under.position.set(0.45, 0.02, 0);
  const group = new THREE.Group();
  group.name = 'car-body';
  group.add(mesh, under);
  const u = vehU(mat);
  let dist = 0;
  // 'shadow' mode: write nothing to colour or depth, but the shadow pass still draws it.
  return {
    group,
    mesh,
    window: { x0: -1.55, x1: 0.04, sill: 1.02, top: 1.62, z: 0.98 },
    update(dt, speed, brake = 0) {
      dist = (dist + speed * dt) % 6283.185;
      u.uDist.value = dist;
      u.uSpeed.value = speed;
      u.uBrake.value = brake;
    },
    setMode(mode) {
      group.visible = mode !== 'hidden';
      mat.colorWrite = mode === 'outside';
      mat.depthWrite = mode === 'outside';
      under.visible = mode === 'outside';
    },
    dispose() {
      group.removeFromParent();
      geometry.dispose();
      shadowMat.alphaMap?.dispose();
      shadowMat.dispose();
      mat.colorWrite = true;
      mat.depthWrite = true;
      mat.side = THREE.FrontSide;
      releaseVehicleMaterial(mat);
    },
  };
}

/**
 * Demo hook: with `?carbody` in the address, build the body and put it on the car
 * (`car.group`, so it pitches with the grade but doesn't bob with the cabin). Returns
 * it (call `update` each frame), or null without the parameter. The coordinator wires
 * the outside camera (see the notes in the hand-off).
 */
export function carBodyDemo(car: { group: THREE.Object3D; paint: number }): CarBody | null {
  if (!new URLSearchParams(location.search).has('carbody')) return null;
  const body = buildCarBody({ paint: car.paint });
  car.group.add(body.group);
  return body;
}
