// The life on the road, and the reasons the car slows or stops:
//
// - crossroads made visible (traffic-site.ts): side roads, lights or signs, now
//   and then a gas station, store or church at the corner;
// - cross traffic that goes through while we wait, oncoming cars and trucks in the
//   far lane (headlights at night) that obey the same lights;
// - a slow tractor or car ahead that the car follows until it pulls onto the
//   shoulder; a herd crossing the road; road works with a flagger;
// - narrow old bridges, slowed over (the speed limit comes with the bridge's style).
//
// Everything that slows the car is a Limit with a reason (traffic-lib.ts); the car
// only ever stops for something the child can see.
import * as THREE from 'three';
import { RNG, hash3, clamp } from '../../engine/rng';
import type { DecorCtx, Decor, Warm } from './decor';
import type { CarView } from './land';
import type { Junction } from './route';
import { hooks, stopSpeed, zoneSpeed, stopLog, Limit, levelGates } from './traffic-lib';
import { lightState, crossLight } from './drive';
import { Site, SITE, aheadStop, SITE_U, Arm } from './traffic-site';
import { makeVehicle, Built, VehicleKind, Zone, zoneOf } from './traffic-veh';
import { lamp } from './traffic-geo';
import { VEH_SHARED, syncSky, vehU, releaseVehicleMaterial } from './vehicle-mat';
import { Herd } from './traffic-herd';
import { Works } from './traffic-works';
import { styleOf } from './crossings-pick';
import { env } from './env';
import { lane } from './lane';

/** Where the car's front is, ahead of the point the drive tracks (the camera sits in the back seat). */
const CARF = 2.4;
const CHUNK = 1800;

interface Path {
  pts: [number, number][];
  cum: number[];
  len: number;
  /** Path position where a vehicle's front stops for a red, and where the crossing box ends. */
  stopU: number;
  boxEnd: number;
}

type Role = 'oncoming' | 'lead' | 'cross';
interface Veh {
  role: Role;
  kind: VehicleKind;
  built: Built;
  /** A wagon or a lorry's trailer towed behind, if any. */
  tow: Built | null;
  /** What turns with the towed one about its pin (its mesh, shadow, lamps, spray); and where along the whole the front one's middle is, the towed one's, and the pin. */
  tail: THREE.Group;
  at: [number, number, number];
  len: number;
  obj: THREE.Group;
  glow: THREE.Sprite[];
  /** Spray thrown up behind the wheels on a wet road. */
  spray: THREE.Sprite[];
  beam: THREE.Mesh | null;
  beacon: THREE.Object3D | null;
  /** Its own materials (wheels, brake and indicator lamps are uniforms on them). */
  mats: THREE.Material[];
  /** 0..1 brake lamps (eased); the indicator: -1 toward the oncoming side, 1 toward its own kerb (left and right where traffic keeps right). */
  brake: number;
  turn: number;
  /** Distance its wheels have rolled (kept small-ish and smooth for the spokes). */
  dist: number;
  s: number;
  d: number;
  v: number;
  vt: number;
  dir: 1 | -1;
  served: number;
  wait: number;
  why: string;
  // lead vehicles
  runLeft: number;
  pull: number;
  hazard: boolean;
  // cross traffic
  path?: Path;
  u: number;
  site?: Site;
  /** Approaches along the road's own axis (so it has the road's light, not the cross road's). */
  through: boolean;
}

// ---- Shared light sprites ----------------------------------------------------------------

let glowMat: THREE.SpriteMaterial | null = null;
let redMat: THREE.SpriteMaterial | null = null;
let beamMat: THREE.MeshBasicMaterial | null = null;
/** Spray off wet tyres: one soft grey puff behind each side, shared (its opacity follows how wet the road is). */
let sprayMat: THREE.SpriteMaterial | null = null;
function lights(): void {
  if (glowMat) return;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d')!;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  glowMat = new THREE.SpriteMaterial({ map: tex, color: 0xfff0c8, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  redMat = new THREE.SpriteMaterial({ map: tex, color: 0xff2810, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  sprayMat = new THREE.SpriteMaterial({ map: tex, color: 0xdfe4e8, transparent: true, depthWrite: false, opacity: 0 });
  // The pool of light on the road ahead: bright near the lamps, fading out.
  const b = document.createElement('canvas');
  b.width = 128;
  b.height = 64;
  const bc = b.getContext('2d')!;
  const bg = bc.createLinearGradient(0, 0, 128, 0);
  bg.addColorStop(0, 'rgba(255,255,255,0.9)');
  bg.addColorStop(1, 'rgba(255,255,255,0)');
  bc.fillStyle = bg;
  bc.fillRect(0, 0, 128, 64);
  bc.globalCompositeOperation = 'destination-in';
  const vg = bc.createLinearGradient(0, 0, 0, 64);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(0.5, 'rgba(0,0,0,1)');
  vg.addColorStop(1, 'rgba(0,0,0,0)');
  bc.fillStyle = vg;
  bc.fillRect(0, 0, 128, 64);
  beamMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(b), color: 0xffe8b0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 });
}
const beamGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0);

// The soft dark patch under each vehicle that sits it on the road.
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
let shadowMat: THREE.MeshBasicMaterial | null = null;
function contactShadow(): THREE.MeshBasicMaterial {
  if (shadowMat) return shadowMat;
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
  c.roundRect(14, 12, 100, 40, 14);
  c.fill();
  // White on clear, read as the alpha of a black patch.
  shadowMat = new THREE.MeshBasicMaterial({ alphaMap: new THREE.CanvasTexture(cv), color: 0x000000, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return shadowMat;
}

/** What drives past, by part of the world and by role. */
const PICK: Record<Zone, Record<'oncoming' | 'cross' | 'lead', VehicleKind[]>> = {
  us: {
    oncoming: ['sedan', 'sedan', 'suv', 'suv', 'suv', 'pickup', 'pickup', 'pickup', 'hatch', 'minivan', 'van', 'truck', 'semi', 'semi', 'camper', 'schoolbus', 'moto'],
    cross: ['sedan', 'sedan', 'suv', 'pickup', 'pickup', 'minivan', 'van', 'truck', 'schoolbus'],
    lead: ['sedan', 'pickup', 'suv', 'camper', 'minivan'],
  },
  eu: {
    oncoming: ['hatch', 'hatch', 'hatch', 'estate', 'estate', 'estate', 'sedan', 'sedan', 'suv', 'van', 'van', 'truck', 'semi', 'semi', 'bus', 'camper', 'moto'],
    cross: ['hatch', 'hatch', 'estate', 'sedan', 'van', 'truck', 'scooter', 'bus'],
    lead: ['hatch', 'estate', 'van', 'camper'],
  },
  cn: {
    oncoming: ['microvan', 'microvan', 'microvan', 'sedan', 'sedan', 'suv', 'suv', 'scooter', 'scooter', 'scooter', 'truck', 'truck', 'truck', 'bus', 'bus', 'van', 'hatch'],
    cross: ['microvan', 'microvan', 'scooter', 'scooter', 'sedan', 'truck', 'suv'],
    lead: ['microvan', 'truck', 'sedan', 'scooter'],
  },
};

/**
 * How far past our own stop line those coming the other way have theirs: across the crossing where the road goes straight
 * on; round the corner where it turns (route.ts lays it 4 m on, a quarter round, of 7.2 m to the right or 14.4 to the left), never in the middle of it.
 */
const farLine = (j: Junction) => (j.turn === 0 ? 17.1 : 5.8 + (Math.PI / 2) * (j.turn > 0 ? 7.2 : 14.4));
/**
 * How fast one may come up behind another at speed v with so much room (m) between: so that, if that one brakes
 * to a stand, it can too. (The other's speed added on top was too much: a bus ran 2 m into a braking truck.)
 */
const behind = (v: number, room: number) => Math.sqrt(v * v + 2 * 1.6 * Math.max(0, room));
/** Longer than this (m), a vehicle needs the whole width of a corner at a crossroads: it and our car go round it one at a time. */
const LONG = 8;
/** The sideways pull (m/s²) others take a bend at, and a long one, slower (our own car: drive.ts). */
const LATERAL = 1.8;
const LATERAL_LONG = 1.2;

/** Which light a driver sees: the road's own (through) or the cross road's, by the way it approaches the crossing. */
const through = (j: Junction, t: number, axis: boolean) => (axis ? lightState(j, t) : crossLight(j, t));

// ---- Paths through a crossing (cross traffic) ---------------------------------------------------

/** Across from a way of going, on the side its traffic keeps to (its right; its left on the left seat: lane.ts). */
const keptSide = (x: number, z: number): [number, number] => [-z * lane.way, x * lane.way];

/**
 * How far out along a side road cross traffic comes in from and goes off to: the drawn road's far
 * end (route.ts lays them 350-600 m), short of it, so a car appears and leaves where it is a few
 * pixels across at most (and out of the back seat's view, spawnCross), not a stone's throw away.
 */
const armFar = (a: Arm) => Math.max(40, Math.min(a.len - 6, 600));

function crossPath(a: Arm, b: Arm, start: number, turn: number): Path {
  const pts: [number, number][] = [];
  const o1 = keptSide(-a.dx, -a.dz).map((k) => k * 1.8) as [number, number];
  const o2 = keptSide(b.dx, b.dz).map((k) => k * 1.8) as [number, number];
  const P = (u: number): [number, number] => [a.dx * u + o1[0], a.dz * u + o1[1]];
  const Q = (u: number): [number, number] => [b.dx * u + o2[0], b.dz * u + o2[1]];
  const through = Math.abs(a.dx + b.dx) < 0.01 && Math.abs(a.dz + b.dz) < 0.01;
  const end = armFar(b);
  if (through) {
    for (let u = start; u > -end; u -= 10) pts.push(P(u));
    pts.push(Q(end));
  } else {
    // Straight to the corner, a bend through the crossing, straight out.
    const uc = (o2[0] - o1[0]) * a.dx + (o2[1] - o1[1]) * a.dz;
    const vc = (o1[0] - o2[0]) * b.dx + (o1[1] - o2[1]) * b.dz;
    const k = 3.5;
    for (let u = start; u > uc + k; u -= 10) pts.push(P(u));
    const p0 = P(uc + k);
    const p1: [number, number] = [a.dx * uc + o1[0], a.dz * uc + o1[1]];
    const p2 = Q(vc + k);
    for (let i = 0; i <= 10; i++) {
      const f = i / 10;
      pts.push([(1 - f) * (1 - f) * p0[0] + 2 * (1 - f) * f * p1[0] + f * f * p2[0], (1 - f) * (1 - f) * p0[1] + 2 * (1 - f) * f * p1[1] + f * f * p2[1]]);
    }
    for (let u = vc + k + 10; u < end; u += 10) pts.push(Q(u));
    pts.push(Q(end));
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1];
  // The stop line is where the path comes within the entry arm's stopping distance of the middle; the box ends at the exit arm's on the way out.
  const stopR = (arm: Arm) => (arm.dx > 0.5 ? aheadStop(turn) : SITE.crossStop);
  const near = (u: number, r: number) => {
    const p = pos(pts, cum, u);
    return Math.hypot(p[0], p[1]) < r;
  };
  let stopU = 0;
  while (stopU < len && !near(stopU, stopR(a))) stopU += 0.5;
  let boxEnd = len;
  while (boxEnd > 0 && !near(boxEnd, stopR(b))) boxEnd -= 0.5;
  if (boxEnd <= 0) boxEnd = len;
  return { pts, cum, len, stopU, boxEnd };
}

/** A place along a path (straight on past either end of it: a vehicle's rear axle comes on after its front one). */
function pos(pts: [number, number][], cum: number[], u: number): [number, number] {
  let i = 1;
  while (i < cum.length - 1 && cum[i] < u) i++;
  const f = (u - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
  return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
}

// ---- Events ---------------------------------------------------------------------------------

type EvKind = 'herd' | 'works' | 'tractor' | 'slowcar';
interface Ev {
  kind: EvKind;
  s: number;
  length: number;
  herd?: Herd;
  works?: Works;
  spawned: boolean;
  gone: boolean;
}

/** How far short of the middle of a herd a vehicle stops (m). */
const HERD_ROOM = 9;
const HERD_BIOMES = new Set(['farm', 'pasture', 'meadow', 'prairie', 'mountain', 'vineyard']);

export default function traffic(c: DecorCtx): Decor {
  const R = c.route;
  const seed = R.seed;
  const rng = c.rng;
  lights();
  contactShadow();
  const world = c.world;
  const zoneAt = (s: number): Zone => zoneOf(R.stretchAt(s).region);

  let lastCarS = -1e9;
  const last: { car: CarView | null; t: number } = { car: null, t: 0 };
  const road: Veh[] = [];
  const cross: Veh[] = [];
  const sites = new Map<number, Site>();
  const events = new Map<number, Ev | null>();
  let nextOncoming = 6;
  // Testing: __traffic.cross (each with .obj, .u, .path), __traffic.road.
  Object.assign(window, { __traffic: { cross, road, sites } });

  // ---- Vehicles ---------------------------------------------------------------------------

  /** The road's contact shadow under one vehicle body. */
  function underShadow(obj: THREE.Object3D, b: Built, x: number): void {
    const g = b.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const bb = g.boundingBox!;
    const sh = new THREE.Mesh(shadowGeo, shadowMat!);
    sh.scale.set((bb.max.x - bb.min.x) * 1.22, 1, (bb.max.z - bb.min.z) * 1.5);
    sh.position.set(x + (bb.max.x + bb.min.x) / 2, 0.025, 0);
    sh.renderOrder = 1;
    sh.userData.dynamic = true;
    obj.add(sh);
  }

  function mk(kind: VehicleKind, role: Role, r: RNG, extra?: VehicleKind, zone: Zone = 'us'): Veh {
    const built = makeVehicle(kind, r, zone);
    const obj = new THREE.Group();
    let len = built.len;
    let w: Built | null = null;
    const m = built.mesh(true);
    const mats: THREE.Material[] = [m.material as THREE.Material];
    const tail = new THREE.Group();
    let at: [number, number, number] = [0, 0, 0];
    extra ??= kind === 'semi' ? 'trailer' : undefined;
    if (extra) {
      // One towed behind: the pair is centred as one. (A lorry's trailer lies over the tractor's rear wheels.)
      w = makeVehicle(extra, r, zone);
      const total = built.len + (extra === 'trailer' ? -1 : 0.3) + w.len;
      m.position.x = total / 2 - built.len / 2;
      obj.add(m);
      underShadow(obj, built, m.position.x);
      const wm = w.mesh(true);
      mats.push(wm.material as THREE.Material);
      wm.position.x = -total / 2 + w.len / 2;
      tail.add(wm);
      obj.add(tail);
      underShadow(tail, w, wm.position.x);
      at = [m.position.x, wm.position.x, wm.position.x + w.pin];
      for (const p of built.front) p[0] += total / 2 - built.len / 2;
      for (const p of built.rear) p[0] += total / 2 - built.len / 2;
      if (built.beacon) built.beacon[0] += total / 2 - built.len / 2;
      len = total;
    } else {
      obj.add(m);
      underShadow(obj, built, 0);
    }
    const glow: THREE.Sprite[] = [];
    for (const p of built.front) {
      const sp = new THREE.Sprite(glowMat!);
      sp.position.set(p[0] + 0.2, p[1], p[2]);
      sp.visible = false;
      obj.add(sp);
      glow.push(sp);
    }
    const rl = w ? w.rear : built.rear;
    for (const p of rl) {
      const sp = new THREE.Sprite(redMat!);
      sp.position.set(extra ? -len / 2 - 0.1 : p[0] - 0.2, p[1], p[2]);
      sp.visible = false;
      (w ? tail : obj).add(sp);
      glow.push(sp);
    }
    // Spray behind the rear wheels (or the wagon's), hidden until the road is wet.
    const spray: THREE.Sprite[] = [];
    if (kind !== 'moto' && kind !== 'scooter')
      for (const side of [-1, 1]) {
        const sp = new THREE.Sprite(sprayMat!);
        sp.position.set(-len / 2 - 0.7, 0.45, side * 0.75);
        sp.visible = false;
        (w ? tail : obj).add(sp);
        spray.push(sp);
      }
    let beam: THREE.Mesh | null = null;
    if (built.front.length) {
      beam = new THREE.Mesh(beamGeo, beamMat!.clone());
      (beam.material as THREE.Material).userData.own = true;
      beam.position.set(len / 2 - 0.4, 0.06, 0);
      beam.scale.set(20, 1, 6);
      beam.visible = false;
      obj.add(beam);
    }
    let beacon: THREE.Object3D | null = null;
    if (built.beacon) {
      const b = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMat!.map, color: 0xffa020, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
      b.position.set(built.beacon[0], built.beacon[1], built.beacon[2]);
      b.scale.set(0.9, 0.9, 1);
      obj.add(b);
      beacon = b;
    }
    // (Turned over with the picture: the bus's door is by the kerb it stops at, the plates read.)
    obj.scale.z = lane.way;
    world.add(obj);
    return { role, kind, built, tow: w, tail, at, len, obj, glow, spray, beam, beacon, mats, brake: 0, turn: 0, dist: 0, s: 0, d: 0, v: 0, vt: 0, dir: 1, served: -1, wait: 0, why: '', runLeft: 0, pull: 0, hazard: false, u: 0, through: false };
  }

  function drop(v: Veh): void {
    v.obj.removeFromParent();
    // Vehicle geometry is cached per kind and the materials go back to their pool.
    for (const m of v.mats) releaseVehicleMaterial(m);
    v.obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.material !== undefined && (m.material as THREE.Material).userData?.own) (m.material as THREE.Material).dispose();
    });
    if (v.beacon) ((v.beacon as THREE.Sprite).material as THREE.Material).dispose();
    // (The shapes are shared: let the cache free them once no vehicle uses them.)
    v.built.release();
    v.tow?.release();
  }

  /** The world place of the lane v drives in (or its way through a crossing), x metres ahead of its middle. */
  function along(v: Veh, x: number, out: { x: number; z: number }): void {
    if (v.role === 'cross') {
      const [px, pz] = pos(v.path!.pts, v.path!.cum, v.u + x);
      const w = v.site!.world(px, pz);
      out.x = w.x;
      out.z = w.z;
    } else R.worldOf(v.s + v.dir * x, v.d, out);
  }
  /** Which way a body points whose front axle (or pin) is at `front`, x metres ahead of v's middle, and whose rear axle, `base` metres behind that, is on the lane. */
  function heading(v: Veh, front: { x: number; z: number }, x: number, base: number): number {
    // (How far back along the lane that is: a little further than straight across, round a bend.)
    let back = base;
    for (let k = 0; k < 3; k++) {
      along(v, x - back, REAR);
      const l = Math.hypot(front.x - REAR.x, front.z - REAR.z);
      if (l > 0.1) back *= base / l;
    }
    return Math.atan2(front.z - REAR.z, front.x - REAR.x);
  }
  const FRONT = { x: 0, z: 0 };
  const REAR = { x: 0, z: 0 };

  /**
   * It takes a bend as it would: the axles keep to the lane, and the body lies between and beyond them, cutting a little
   * inside it, its ends a little outside. A lorry's trailer bends at the pin and its own wheels follow. (Set square to the
   * lane at its middle, a long one swung both ends out, over the other lane.)
   */
  function place(v: Veh, night: number, t: number): void {
    const o = v.obj;
    const [front, rear] = v.built.axles;
    const fx = v.at[0] + front;
    along(v, fx, FRONT);
    const h = heading(v, FRONT, fx, front - rear);
    const c = Math.cos(h);
    const q = Math.sin(h);
    o.position.set(FRONT.x - c * fx, v.role === 'cross' ? R.roadY(v.site!.j.s) + 0.04 : R.roadY(v.s) + 0.03, FRONT.z - q * fx);
    o.rotation.y = -h;
    if (v.role !== 'cross') {
      // Lean with the grade (front up the hill).
      const half = Math.max(1, v.len / 2);
      o.rotation.z = Math.atan2(R.roadY(v.s + v.dir * half) - R.roadY(v.s - v.dir * half), 2 * half);
    }
    if (v.tow) {
      const pin = v.at[2];
      FRONT.x = o.position.x + c * pin;
      FRONT.z = o.position.z + q * pin;
      // (In the whole one's own frame, which is turned over with the picture on the left seat.)
      const bend = (heading(v, FRONT, pin, v.tow.pin - v.tow.axles[1]) - h) * lane.way;
      v.tail.rotation.y = -bend;
      v.tail.position.set(pin - pin * Math.cos(bend), 0, -pin * Math.sin(bend));
    }
    // Wheels turn, brake lamps, indicators (and hazards).
    const blink = Math.sin(t * Math.PI * 3) > 0 ? 1 : 0;
    const left = v.hazard || v.turn < 0 ? blink : 0;
    const right = v.hazard || v.turn > 0 ? blink : 0;
    for (const m of v.mats) {
      const u = vehU(m);
      u.uDist.value = v.dist;
      u.uSpeed.value = v.v;
      u.uBrake.value = v.brake;
      u.uBlink.value.set(left, right);
    }
    // Lamps at night.
    const on = night > 0.25;
    const head = v.dir > 0 && v.role !== 'cross' ? night > 0.25 : on;
    v.glow.forEach((g, i) => {
      const front = i < v.built.front.length;
      g.visible = on && (front ? head || v.role !== 'lead' : true);
      g.scale.setScalar(front ? 0.9 + night * 1.6 : 0.5 + night * 0.4);
    });
    // Spray off the tyres: more the faster and the wetter (none on snow: it's packed, not splashing).
    const wet = env.wet * (1 - Math.min(1, env.roadSnow * 2));
    const k = clamp(Math.abs(v.v) / 22, 0, 1) * wet;
    for (const sp of v.spray) {
      sp.visible = k > 0.08;
      if (sp.visible) sp.scale.set(1.2 + 2.6 * k, 0.6 + 1.1 * k, 1);
    }
    if (v.beam) {
      v.beam.visible = on;
      (v.beam.material as THREE.MeshBasicMaterial).opacity = Math.min(0.5, night * 0.55);
    }
    if (v.beacon) v.beacon.visible = Math.sin(t * 6) > 0;
  }

  /** Light and sign behaviour shared by the vehicles that drive along the road: returns the speed they may go. */
  function roadSpeed(v: Veh, t: number, dt: number): { v: number; why: string } {
    let allow = v.vt;
    let why = '';
    // Bends, as tight as they come within braking distance: a lorry crawls round a hairpin.
    const pull = v.len > LONG ? LATERAL_LONG : LATERAL;
    for (let a = 0; a < (v.v * v.v) / 3.6 + 12; a += 6) {
      const k = R.curve(v.s + v.dir * a);
      if (k === 0) continue;
      const vmax = Math.max(2.8, Math.sqrt(pull / Math.abs(k / (1 - k * v.d))));
      const at = Math.sqrt(vmax * vmax + 3.6 * a);
      if (at < allow) (allow = at), (why = 'bend');
    }
    // The junction ahead: stop at its line for a red or a sign.
    const front = v.dir > 0 ? v.s + v.len / 2 : v.s - v.len / 2;
    for (const j of R.junctions) {
      const line = v.dir > 0 ? j.s + 0.9 : j.s + farLine(j);
      const gap = v.dir > 0 ? line - front : front - line;
      if (gap < -3 || gap > 140) continue;
      // (A long one lets our car come round the corner first, if it has begun to.)
      if (v.dir < 0 && j.turn !== 0 && v.len > LONG && gap > -1 && lastCarS > j.s - 0.8 && lastCarS < line + 3) {
        const a = stopSpeed(Math.max(0, gap - 0.3), 1.8);
        if (a < allow) (allow = a), (why = 'car on the corner');
      }
      if (v.served === j.s) continue;
      let stop = true;
      // At a corner, traffic coming the other way arrives on the side road: it has the cross light (and no sign of its own to stop at).
      const axis = !(v.role === 'oncoming' && j.turn !== 0);
      if (j.kind === 'sign' && !axis) continue;
      if (j.kind === 'light') {
        const st = through(j, t, axis);
        if (st === 'green') stop = false;
        else if (st === 'amber' && gap < (v.v * v.v) / 6) stop = false;
        if (gap < 1.2 && st === 'green') v.served = j.s;
      } else if (v.v < 0.25 && gap < 1.2) {
        v.wait += dt;
        if (v.wait > 2.2 && !crossBusy(j)) {
          v.served = j.s;
          v.wait = 0;
          stop = false;
        }
      }
      if (stop) {
        const a = stopSpeed(Math.max(0, gap - 0.3), 1.8);
        if (a < allow) (allow = a), (why = j.kind === 'light' ? 'red light' : 'stop sign');
      }
      break;
    }
    // A level crossing's gates down (or coming down) ahead: wait at them, unless already too close to stop short of the rails.
    for (const g of levelGates) {
      if (!g.shut) continue;
      const stopAt = v.dir > 0 ? g.ourStop : g.farStop;
      const gap = v.dir > 0 ? stopAt - front : front - stopAt;
      if (gap < -1 || gap > 220 || gap < (v.v * v.v) / 8 - 2) continue;
      const a = stopSpeed(Math.max(0, gap - 0.3), 1.8);
      if (a < allow) (allow = a), (why = 'level crossing');
    }
    // A herd on the road, or on its way over: everybody waits for it, whichever way they go. (It sets off only once whoever is too close to stop has gone by: updateEvents.)
    for (const ev of active) {
      if (!ev.herd?.crossing) continue;
      const gap = v.dir > 0 ? ev.s - HERD_ROOM - front : front - (ev.s + HERD_ROOM);
      if (gap < -1 || gap > 160) continue;
      const a = stopSpeed(Math.max(0, gap - 0.3), 1.8);
      if (a < allow) (allow = a), (why = 'herd crossing');
    }
    // Others ahead in the same lane.
    for (const o of road) {
      if (o === v || o.dir !== v.dir || o.role === 'cross') continue;
      if (Math.abs(o.d - v.d) > 1.6) continue;
      const gap = v.dir > 0 ? o.s - o.len / 2 - (v.s + v.len / 2) : v.s - v.len / 2 - (o.s + o.len / 2);
      if (gap < -1 || gap > 80) continue;
      const a = behind(o.v, gap - 6);
      if (a < allow) (allow = a), (why = 'queue');
    }
    return { v: allow, why };
  }

  /** Cross traffic in the crossing box or about to enter it. */
  function crossBusy(j: Junction): boolean {
    for (const v of cross) {
      if (v.site?.j !== j) continue;
      const p = v.path!;
      const frontU = v.u + v.len / 2;
      const rearU = v.u - v.len / 2;
      if (v.v < 0.3 && frontU < p.stopU + 0.5) continue; // waiting at its line
      // At a light the cross traffic holds its line on red: only cars already in the box matter. (And one that comes from
      // straight ahead where our road turns, which has our own light: it gives way to us, but not if it can't stop any more.)
      const reach = j.kind !== 'light' ? p.stopU - Math.max(6, v.v * 3) : v.through ? p.stopU - (v.v * v.v) / 5.2 - 0.6 : p.stopU - 0.2;
      if (frontU > reach && rearU < p.boxEnd + 2) return true;
    }
    return false;
  }

  // ---- Junction sites ----------------------------------------------------------------------

  function updateSites(car: CarView, t: number, dt: number): void {
    R.junctions.forEach((j, i) => {
      const near = car.s > j.s - 1500 && car.s < j.s + 500;
      let site = sites.get(i);
      if (near && !site) {
        site = new Site(R, j, i, seed);
        world.add(site.group);
        sites.set(i, site);
        seedCross(site, t);
      } else if (!near && site) {
        for (let k = cross.length - 1; k >= 0; k--) if (cross[k].site === site) (drop(cross[k]), cross.splice(k, 1));
        site.dispose();
        spawnClock.delete(site);
        sites.delete(i);
      }
      if (site) {
        site.setLights(j.kind === 'light' ? lightState(j, t) : 'red', crossLight(j, t));
        if (car.s > j.s - 1200 && car.s < j.s + 60) spawnCross(site, car, t);
      }
    });
  }

  const spawnClock = new Map<Site, number>();
  function newCross(site: Site, entry: Arm, exit: Arm, u0: number, t: number, asked?: VehicleKind): Veh {
    const r = new RNG(hash3(seed, Math.floor(t * 10), site.index + 99));
    const zone = zoneAt(site.j.s);
    const kind = asked ?? r.pick(PICK[zone].cross);
    const v = mk(kind, 'cross', r, undefined, zone);
    v.site = site;
    v.path = crossPath(entry, exit, armFar(entry), site.j.turn);
    const cz = -entry.dx * exit.dz + entry.dz * exit.dx;
    v.turn = Math.abs(cz) > 0.5 ? Math.sign(cz) * lane.way : 0;
    v.through = Math.abs(entry.dx) > 0.5;
    v.u = u0;
    v.vt = r.range(9, 14);
    v.v = u0 > 0 ? v.vt * 0.7 : 0;
    cross.push(v);
    return v;
  }
  function pickArms(site: Site, r: RNG): [Arm, Arm] | null {
    const a = site.arms;
    if (a.length < 2) return null;
    const e = r.int(0, a.length - 1);
    let x = r.int(0, a.length - 1);
    if (x === e) x = (x + 1) % a.length;
    return [a[e], a[x]];
  }
  function seedCross(site: Site, t: number): void {
    // A car or two waiting at their line when the light is against them, so the crossing has life from the start.
    const r = new RNG(hash3(seed, Math.floor(site.j.s), 7001));
    spawnClock.set(site, t + r.range(2, 12));
    // (Built while the car is still far off: a car or two already on their way in along the side
    // roads, so the crossing's traffic is under way, not starting up as we come into view.)
    for (let k = r.int(1, 2); k > 0; k--) {
      const arms = pickArms(site, r);
      if (!arms) break;
      const v = newCross(site, arms[0], arms[1], 0, t + k * 3.1);
      v.u = r.range(0, Math.max(0, v.path!.stopU - 60));
      v.v = v.vt;
      if (onAnother(v)) drop(v), cross.pop();
    }
    if (site.j.kind !== 'light') return;
    if (crossLight(site.j, t) === 'green') return;
    for (const a of site.arms) {
      if (!r.chance(0.55)) continue;
      const other = site.arms.find((o) => o !== a);
      if (!other) continue;
      const v = newCross(site, a, other, 0, t + a.dx * 7);
      v.u = v.path!.stopU - v.len / 2 - 0.6;
      v.v = 0;
      // (Nor close before one already on its way, which could not stop behind it.)
      if (onAnother(v)) drop(v), cross.pop();
    }
  }
  function spawnCross(site: Site, car: CarView, t: number): void {
    if ((spawnClock.get(site) ?? 0) > t) return;
    const r = new RNG(hash3(seed, Math.floor(t * 7), site.index));
    spawnClock.set(site, t + r.range(9, 24));
    const arms = pickArms(site, r);
    if (!arms) return;
    if (cross.filter((v) => v.site === site).length > 5) return;
    // Not where the back seat would see it appear: the side road's far end in view (the child looks
    // from a little left of ahead round to the right) and near enough to make out. Another arm soon.
    const far = armFar(arms[0]);
    const w = site.world(arms[0].dx * far, arms[0].dz * far);
    const px = w.x - car.x;
    const pz = w.z - car.z;
    const ahead = px * Math.cos(car.h) + pz * Math.sin(car.h);
    const right = -px * Math.sin(car.h) + pz * Math.cos(car.h);
    const ang = Math.atan2(right, ahead);
    if (Math.hypot(px, pz) < 700 && ang > -0.3 && ang < 1.7) {
      spawnClock.set(site, t + r.range(1, 3));
      return;
    }
    const v = newCross(site, arms[0], arms[1], 0, t);
    if (onAnother(v)) drop(v), cross.pop();
  }
  /** Would it pop up on top of another vehicle on the same arm, or too close for the one behind to slow down in time? */
  function onAnother(v: Veh): boolean {
    const p = v.path!.pts[0];
    return cross.some((o) => {
      if (o === v || o.site !== v.site || o.path!.pts[0][0] !== p[0] || o.path!.pts[0][1] !== p[1]) return false;
      const [back, front] = o.u > v.u ? [v, o] : [o, v];
      return front.u - back.u < (v.len + o.len) / 2 + 4 + Math.max(0, back.v * back.v - front.v * front.v) / 3.2;
    });
  }

  function updateCross(t: number, dt: number, night: number): void {
    for (let i = cross.length - 1; i >= 0; i--) {
      const v = cross[i];
      const p = v.path!;
      const j = v.site!.j;
      const front = v.u + v.len / 2;
      let allow = v.vt;
      // Red (or amber far enough off) at the light: stop at the line.
      if (front < p.stopU + 0.3) {
        const gap = p.stopU - front;
        if (j.kind === 'light') {
          const st = through(j, t, v.through);
          if (st === 'red' || (st === 'amber' && gap > (v.v * v.v) / 6)) allow = Math.min(allow, stopSpeed(Math.max(0, gap - 0.4), 1.8));
        }
        // Whoever is crossing the middle has the right of way: wait while our car is in the box, or setting off into it.
        // (With our own light, from straight ahead where our road turns: while we come up to it too.)
        const from = j.kind === 'light' && v.through ? j.s - 45 : last.car!.speed > 0.1 ? j.s - 2.6 : j.s - 1;
        if (lastCarS > from && lastCarS < j.s + (j.turn < 0 ? 30 : 24)) allow = Math.min(allow, stopSpeed(Math.max(0, gap - 0.4), 1.8));
      }
      // Cars ahead on the same path or the same arm.
      for (const o of cross) {
        if (o === v || o.site !== v.site) continue;
        const same = Math.hypot(o.path!.pts[0][0] - p.pts[0][0], o.path!.pts[0][1] - p.pts[0][1]) < 1 && o.u > v.u;
        if (!same) continue;
        const gap = o.u - o.len / 2 - front;
        if (gap < 30) allow = Math.min(allow, behind(o.v, gap - 3));
      }
      v.brake += clamp((allow < v.v - 0.4 || (v.v < 0.3 && allow < 0.5) ? 1 : 0) - v.brake, -dt * 8, dt * 8);
      v.v += clamp(allow - v.v, -2.6 * dt, 1.6 * dt);
      v.v = Math.max(0, v.v);
      v.u += v.v * dt;
      v.dist = (v.dist + v.v * dt) % 6283.185;
      // Signal the turn until through the crossing.
      if (v.u > p.boxEnd + 6) v.turn = 0;
      place(v, night, t);
      if (v.u > p.len - 4) {
        drop(v);
        cross.splice(i, 1);
      }
    }
  }

  // ---- Road traffic ---------------------------------------------------------------------------

  function newOncoming(car: CarView, t: number, asked?: VehicleKind): Veh {
    const r = new RNG(hash3(seed, Math.floor(t * 3), 31337));
    const zone = zoneAt(car.s + 700);
    const kind = asked ?? r.pick(PICK[zone].oncoming);
    const big = kind === 'semi' || kind === 'truck' || kind === 'bus' || kind === 'schoolbus' || kind === 'camper';
    const v = mk(kind, 'oncoming', r, undefined, zone);
    v.dir = -1;
    v.d = lane.oncoming;
    v.s = car.s + r.range(600, 800);
    v.vt = big ? r.range(13, 17) : kind === 'scooter' ? r.range(8, 12) : r.range(12, 19);
    v.v = v.vt;
    return v;
  }
  function spawnOncoming(car: CarView, t: number): void {
    const v = newOncoming(car, t);
    // Not on top of another, nor between a level crossing's gates while they're down.
    for (const o of road) if (o.dir < 0 && Math.abs(o.s - v.s) < o.len + v.len + 40) return drop(v);
    for (const g of levelGates) if (g.shut && v.s > g.ourStop - 10 && v.s < g.farStop + v.len + 10) return drop(v);
    road.push(v);
  }

  function updateRoad(car: CarView, t: number, dt: number, night: number): void {
    nextOncoming -= dt;
    if (nextOncoming <= 0) {
      nextOncoming = rng.range(14, 38) * (1 + night * 0.7) * (1 + env.caution * 1.2);
      if (road.filter((v) => v.dir < 0).length < 4) spawnOncoming(car, t);
    }
    for (let i = road.length - 1; i >= 0; i--) {
      const v = road[i];
      let want: { v: number; why: string };
      if (v.role === 'lead') want = leadSpeed(v, car, t, dt);
      else want = roadSpeed(v, t, dt);
      v.why = want.why;
      v.brake += clamp((want.v < v.v - 0.4 || (v.v < 0.3 && want.v < 0.5) ? 1 : 0) - v.brake, -dt * 8, dt * 8);
      if (v.role === 'lead') v.turn = v.pull > 0 && !v.hazard ? 1 : 0;
      v.v += clamp(want.v - v.v, -3 * dt, 1.5 * dt);
      v.v = Math.max(0, v.v);
      v.s += v.dir * v.v * dt;
      v.dist = (v.dist + v.v * dt) % 6283.185;
      place(v, night, t);
      const gone = v.dir < 0 ? v.s < car.s - 160 : v.s < car.s - 160 || (v.s > car.s + 1200);
      if (gone) {
        drop(v);
        road.splice(i, 1);
      }
    }
  }

  /** Is there room to pull off across the road from the child, from s on? (The land there is less seen to: rails, drops and banks close in.) */
  function kerbClear(s: number): boolean {
    if (lane.way > 0) return true;
    for (let a = s; a < s + 90; a += 10) for (const out of [1.9, 3.4]) if (Math.abs(R.groundAt(a, lane.ourSide(out)) - R.roadY(a)) > 0.6) return false;
    return !R.tunnelAt(s, 100);
  }

  function leadSpeed(v: Veh, car: CarView, t: number, dt: number): { v: number; why: string } {
    const base = roadSpeed(v, t, dt);
    let allow = Math.min(base.v, v.vt);
    // A run of road, then it pulls onto the shoulder (unless a crossing is near).
    if (v.pull === 0) {
      v.runLeft -= v.v * dt;
      const j = R.junctionAfter(v.s - 20);
      const near = j && j.s - v.s < 260;
      const br = R.crossingAt(v.s, 120);
      if (v.runLeft < 0 && !near && !br && kerbClear(v.s)) v.pull = 0.001;
    }
    if (v.pull > 0) {
      v.pull = Math.min(1, v.pull + dt / 7);
      v.d = lane.ours + (lane.ourSide(1.9) - lane.ours) * (v.pull * v.pull * (3 - 2 * v.pull));
      if (v.pull > 0.55) allow = Math.min(allow, Math.max(0, (1 - v.pull) * 8));
      v.hazard = v.pull > 0.9;
    }
    void car;
    return { v: allow, why: base.why };
  }

  // ---- Events -------------------------------------------------------------------------------

  function evValid(s: number, len: number, herd: boolean, kind: EvKind): boolean {
    R.ensure(s + 1500);
    for (const j of R.junctions) if (j.s > s - 420 && j.s < s + len + 480) return false;
    for (const cr of R.crossings) if (cr.s1 > s - 320 && cr.s0 < s + len + 320) return false;
    // Nor at a railway's level crossing (a herd over the rails, works by the gates), nor in or by a tunnel.
    for (const rw of R.railways) for (const q of rw.crossings) if (q.s > s - 260 && q.s < s + len + 260) return false;
    if (R.tunnelAt(s, 200) || R.tunnelAt(s + len, 200)) return false;
    if (kind === 'works') for (let a = s - 30; a < s + len + 20; a += 20) if (Math.abs(R.curve(a)) > 1e-5) return false;
    if (herd) {
      for (const f of R.fences) if (f.s1 > s - 40 && f.s0 < s + 40) return false;
      if (!HERD_BIOMES.has(R.stretchAt(s).biome)) return false;
      const w = R.biomeAt(s);
      if (w.w > 0.05) return false;
    }
    return true;
  }

  function evOf(i: number): Ev | null {
    if (events.has(i)) return events.get(i)!;
    const r = new RNG(hash3(seed, i, 505));
    let ev: Ev | null = null;
    if (i > 0 && r.chance(0.5)) {
      const roll = r.next();
      const kind: EvKind = roll < 0.34 ? 'herd' : roll < 0.6 ? 'works' : roll < 0.84 ? 'tractor' : 'slowcar';
      const length = kind === 'works' ? r.range(90, 140) : 0;
      // A few tries along the chunk for a good place.
      const from = r.range(350, 800);
      for (let a = 0; a < 900 && !ev; a += 30) {
        const s = i * CHUNK + 350 + ((from - 350 + a) % 950);
        if (evValid(s, length, kind === 'herd', kind)) ev = { kind, s, length, spawned: false, gone: false };
      }
    }
    events.set(i, ev);
    return ev;
  }

  /** Is a vehicle on the road too near place s to stop short of it, or not yet clear of it? */
  function tooClose(s: number): boolean {
    for (const v of road) {
      const gap = v.dir * (s - v.s) - HERD_ROOM - v.len / 2;
      if (gap < (v.v * v.v) / 5 + 3 && gap > -2 * HERD_ROOM - v.len) return true;
    }
    return false;
  }

  const active: Ev[] = [];
  function updateEvents(car: CarView, t: number, dt: number): void {
    // Wake events as the car comes within sight; put them away once passed.
    const a = Math.floor((car.s - 300) / CHUNK);
    const b = Math.floor((car.s + 800) / CHUNK);
    for (let i = Math.max(0, a); i <= b; i++) {
      const ev = evOf(i);
      if (!ev || ev.spawned || ev.gone) continue;
      const reach = ev.kind === 'tractor' || ev.kind === 'slowcar' ? 650 : ev.kind === 'works' ? 450 : 330;
      if (car.s < ev.s - reach || car.s > ev.s + 100) continue;
      ev.spawned = true;
      const r = new RNG(hash3(seed, i, 606));
      if (ev.kind === 'herd') ev.herd = new Herd(R, ev.s, R.stretchAt(ev.s).biome, r), world.add(ev.herd.group);
      else if (ev.kind === 'works') {
        ev.works = new Works(R, ev.s, ev.length, r, r.range(3.5, 6.5));
        world.add(ev.works.group);
      } else {
        const tractor = ev.kind === 'tractor';
        const zone = zoneAt(ev.s);
        const kind: VehicleKind = tractor ? 'tractor' : r.pick(PICK[zone].lead);
        const v = mk(kind, 'lead', r, tractor && r.chance(0.55) ? 'wagon' : undefined, zone);
        v.s = Math.max(ev.s, car.s + 380);
        v.d = lane.ours;
        v.vt = tractor ? r.range(4.6, 6.2) : r.range(10, 12.5);
        v.v = v.vt;
        v.runLeft = tractor ? r.range(520, 900) : r.range(500, 800);
        road.push(v);
      }
      active.push(ev);
    }
    for (let i = active.length - 1; i >= 0; i--) {
      const ev = active[i];
      if (ev.herd) {
        const dist = ev.s - (car.s + CARF);
        // (Not out in front of somebody who can't stop any more; and not once our own car is as near as that itself.)
        if (!ev.herd.started && dist < 135 && dist > 90 && !tooClose(ev.s)) ev.herd.started = true;
        ev.herd.update(dt, car);
        if (car.s > ev.s + 160) {
          ev.herd.dispose();
          ev.herd = undefined;
          ev.gone = true;
          active.splice(i, 1);
        }
      } else if (ev.works) {
        ev.works.update(dt, t, car.s, car.speed);
        if (car.s > ev.works.s1 + 160) {
          ev.works.dispose();
          ev.works = undefined;
          ev.gone = true;
          active.splice(i, 1);
        }
      } else if (ev.kind === 'tractor' || ev.kind === 'slowcar') {
        if (car.s > ev.s + 2400) {
          ev.gone = true;
          active.splice(i, 1);
        }
      }
    }
  }

  // ---- What the driving asks ----------------------------------------------------------------

  const NAMES: Record<string, string> = {
    tractor: 'tractor ahead',
    sedan: 'car ahead',
    hatch: 'car ahead',
    estate: 'car ahead',
    suv: 'car ahead',
    pickup: 'truck ahead',
    van: 'van ahead',
    minivan: 'van ahead',
    microvan: 'van ahead',
    truck: 'truck ahead',
    camper: 'motorhome ahead',
    scooter: 'scooter ahead',
    moto: 'motorbike ahead',
  };
  hooks.limits = (s: number, v: number, _t: number, out: Limit[]) => {
    void v;
    const front = s + CARF;
    // A slow vehicle in our lane ahead.
    for (const q of road) {
      if (q.dir < 0 || Math.abs(q.d - lane.ours) > 3.1) continue; // (pulled off onto the shoulder)
      const gap = q.s - q.len / 2 - front;
      if (gap < -4 || gap > 320) continue;
      const a = q.v + stopSpeed(Math.max(0, gap - 9), 1.2);
      out.push({ v: a, why: q.v < 0.5 && q.why ? `${NAMES[q.kind] ?? 'vehicle'} stopped (${q.why})` : NAMES[q.kind] ?? 'vehicle ahead' });
    }
    for (const ev of active) {
      if (ev.herd && ev.herd.active) {
        const to = ev.s - 10 - front;
        if (ev.herd.blocking && to > -6) out.push({ v: stopSpeed(Math.max(0, to)), why: 'herd crossing' });
      }
      if (ev.works && ev.works.flag !== 'done') {
        const w = ev.works;
        const to = w.lineS - front;
        if (w.flag === 'stop' && to > -2) out.push({ v: stopSpeed(Math.max(0, to)), why: 'flagger: stop' });
        if (to > -(w.s1 - w.s0) - 40 && front < w.s1 + 4) out.push({ v: zoneSpeed(Math.max(0, w.s0 - 25 - front), 4.5), why: 'road works' });
      }
    }
    // Narrow old bridges.
    R.crossings.forEach((cr, i) => {
      if (cr.s1 + 3 < s || cr.s0 - 300 > s) return;
      const st = styleOf(R, i);
      if (st.limit >= 14) return;
      out.push({ v: zoneSpeed(Math.max(0, cr.s0 - 6 - front), st.limit), why: `narrow ${st.name} bridge` });
    });
  };
  hooks.hold = (j: Junction, t: number) => {
    const i = R.junctions.indexOf(j);
    const site = sites.get(i);
    if (!site) return null;
    if (crossBusy(j)) return 'cross traffic';
    if (j.turn !== 0) {
      const centre = j.s + 9;
      const line = j.s + farLine(j);
      for (const o of road) {
        if (o.dir > 0 || o.role !== 'oncoming') continue;
        const f = o.s - o.len / 2;
        // (A long one coming round the corner, or about to: not beside it.)
        if (o.len > LONG && f + o.len > j.s && f < line + Math.max(6, o.v * 4) && !(o.v < 0.3 && f > line - 1)) return 'oncoming traffic';
        // (Turning across the lane of those coming the other way.)
        if (j.turn !== -lane.way) continue;
        if (f > centre - 6 && f < centre + 6 + Math.max(10, o.v * 4.5) && !(o.v < 0.3 && f > j.s + 16)) return 'oncoming traffic';
      }
    }
    void t;
    return null;
  };

  // ---- The frame ------------------------------------------------------------------------------

  /**
   * One of everything traffic builds only later (warm.ts): a car with its lamps and beam, a tractor
   * towing a wagon, a bus, a junction with its side roads, road works and a herd. Taken down
   * without disposing materials, so their programs stay compiled.
   */
  function warm(): Warm {
    const r = new RNG(hash3(seed, 99, 4242));
    const vs = [mk('sedan', 'oncoming', r), mk('tractor', 'lead', r, 'wagon'), mk('bus', 'oncoming', r), mk('truck', 'oncoming', r)];
    // (Far down the road, out of sight, and never a junction the drive will build for real soon.)
    const j = R.junctions[R.junctions.length - 1];
    const site = j ? new Site(R, j, R.junctions.length - 1, seed) : null;
    const s = (j?.s ?? 6000) + 300;
    const works = new Works(R, s, 60, r, 4);
    const herd = new Herd(R, s + 100, R.stretchAt(s + 100).biome, r);
    const roots: THREE.Object3D[] = [...vs.map((v) => v.obj), works.group, herd.group];
    if (site) roots.push(site.group);
    for (const o of roots) world.add(o);
    // (The vehicles stand at the world's origin: under the ground there.)
    vs.forEach((v, k) => v.obj.position.set(k * 20, -1000, 0));
    return {
      roots,
      done() {
        for (const v of vs) drop(v);
        works.dispose();
        herd.dispose();
        if (site) {
          site.group.removeFromParent();
          site.group.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
        }
      },
    };
  }

  const api = {
    warm,
    /** Everything on the road and by it again, for the other side: empty roads that fill as they do ahead of a drive. */
    reseat(): void {
      for (const v of road) drop(v);
      for (const v of cross) drop(v);
      road.length = cross.length = 0;
      for (const site of sites.values()) site.dispose();
      sites.clear();
      spawnClock.clear();
      for (const ev of active) {
        ev.herd?.dispose();
        ev.works?.dispose();
        ev.herd = ev.works = undefined;
        ev.spawned = false;
      }
      active.length = 0;
    },
    update(dt: number, t: number, car: CarView) {
      lamp.night.value = car.night;
      if (sprayMat) {
        sprayMat.opacity = 0.4 * Math.min(1, env.wet * 1.3);
        sprayMat.color.setRGB(0.87, 0.89, 0.91).multiplyScalar(1 - car.night * 0.75);
      }
      SITE_U.uShift.value.set(car.x, car.z);
      VEH_SHARED.uNight.value = car.night;
      VEH_SHARED.uWet.value = env.wet;
      VEH_SHARED.uTime.value = t;
      syncSky(world);
      lastCarS = car.s;
      last.car = car;
      last.t = t;
      updateSites(car, t, dt);
      updateEvents(car, t, dt);
      updateRoad(car, t, dt, car.night);
      updateCross(t, dt, car.night);
    },
  };
  (window as unknown as Record<string, unknown>).__rtTraffic = { ...api, road, cross, sites, active, stopLog, events, levelGates, /** Testing: an oncoming vehicle now. */ oncoming: () => (nextOncoming = 0),
    /** Testing: one of a kind coming the other way, its middle at road position s; and one crossing at a site, in by arm a and out by arm b, u metres along its way. */
    put(kind: VehicleKind, s: number) {
      const v = newOncoming(last.car!, last.t, kind);
      v.s = s;
      road.push(v);
      return v;
    },
    putCross: (site: Site, a: number, b: number, kind: VehicleKind, u: number) => newCross(site, site.arms[a], site.arms[b], u, last.t, kind),
  };
  return api;
}
