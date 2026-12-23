// A small town grown round a crossroads with a stop light (route.ts marks the
// junction; sights-plan.ts says how far main street runs): a welcome sign with
// its name, fifteen or so clapboard houses either side with porches, mailboxes
// and the odd picket fence, a sidewalk on the child's side, a general store and
// a white church up the street, the gas station on the corner (traffic-site.ts),
// a water tower over the roofs, cars parked in driveways and outside the store,
// street lamps that come on at dusk.
//
// Life in it, each with somewhere to come from and go to: kids ride their bikes
// down a driveway, along the sidewalk and into a friend's driveway, and stop
// there a while; a dog runs along its fence beside the car, barking, then trots
// back to the porch. The car slows to town speed through main street and stops
// at the light when it's red (drive.ts, like any light); cross traffic waits
// its turn (traffic.ts).
//
// For the hand: the mailbox flags pop up, the kids wave back, the dog jumps up
// at the fingers, the picket fences ride like any fence (they're lines), and
// while the car waits at the light the store's sign and the town's welcome sign
// can be traced.
import * as THREE from 'three';
import { RNG, clamp } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { TownPlan } from './sights-plan';
import type { Sight, SightCtx } from './sights';
import type { Track } from './track';
import { RANK } from './route';
import { PGeo, SK } from './traffic-geo';
import { store, church } from './traffic-site';
import { Figure, Dog, Bike, parkedCar } from './sight-people';
import { Mailbox } from './sight-mailbox';
import { moment } from './moments';
import { limitSpeed } from './drive';
import { zoneOf } from './traffic-veh';
import { lettering } from './side';

const WALLS = [0xe8e2d0, 0xe0d4a8, 0xa8bccc, 0xc4d4b4, 0xe2bca4, 0xc0b0a0, 0xf0ece4, 0xb8c8d8];
const ROOFS = [0x3a3a40, 0x5a3a30, 0x4a5058, 0x6a4a3a, 0x3e4a44];
const DOORS = [0x8a2a24, 0x2a4a6a, 0x3a5a3a, 0x4a2e1c, 0x1e2a3a];
const TRIM = 0xf2efe6;
/** Main street on the child's side: the sidewalk and the front-yard fences (distance beside the road). */
const WALK: [number, number] = [8.6, 10.2];
const PICKET = 11.9;
const TOWN_V = 11;
/** The light's cycle (drive.ts): green and amber, then red, CYCLE seconds round. */
const GREEN_AMBER = 23;
const CYCLE = 44;

interface Lot {
  s: number;
  side: 1 | -1;
  /** Half its width along the road. */
  w: number;
  /** Distance of the house front from the road. */
  front: number;
  floor: number;
  fence: boolean;
  /** Where its driveway meets the sidewalk (road position). */
  drive: number;
  style: 'ranch' | 'two' | 'gable';
  /** Road position of its front walk (and the mailbox, and the gap in its fence). */
  walk: number;
}

/** A spot to touch: a sign, with a word for it. */
interface Spot {
  p: THREE.Vector3;
  label: string;
  pts: number;
  t: number;
  rx: number;
  ry: number;
}

function signTexture(lines: string[], bg: string, fg: string): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 128;
  const t = new THREE.CanvasTexture(cv);
  lettering(t, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = fg;
    g.lineWidth = 5;
    g.strokeRect(7, 7, 242, 114);
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach((l, i) => {
      g.font = i === lines.length - 1 ? 'bold 40px Georgia, serif' : '22px Georgia, serif';
      g.fillText(l, 128, lines.length === 1 ? 64 : 40 + i * 48);
    });
  });
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildTown(c: DecorCtx, p: TownPlan): Sight {
  const R = c.route;
  const rng = new RNG(p.seed);
  const group = new THREE.Group();
  c.world.add(group);
  const zone = zoneOf(R.stretchAt(p.j.s).region);
  const g = new PGeo();
  const yawAt = (s: number, side: number) => -R.at(s).h + (side < 0 ? Math.PI : 0);
  /** World point at road position s, d beside it. */
  const W = (s: number, d: number) => R.worldOf(s, d);
  const ground = (s: number, d: number) => R.groundAt(s, d);
  const jS = p.j.s;
  const disposers: (() => void)[] = [];

  // ---- The lots: houses either side of main street ----
  const lots: Lot[] = [];
  for (const side of [1, -1] as const) {
    let s = p.s0 + rng.range(10, 24);
    while (s < p.s1 - 12) {
      const w = rng.range(4.2, 5.6);
      const at = s + w;
      s += w * 2 + rng.range(9, 16);
      // The crossing, its corners (the gas station on ours), and the side roads stay clear.
      if (at > jS - (side > 0 ? 62 : 34) && at < jS + (side > 0 ? 58 : 44)) continue;
      if (rng.chance(0.12)) continue;
      const front = side > 0 ? rng.range(14, 15.5) : rng.range(15.5, 18);
      const depth = side > 0 ? 6.6 : 8.5;
      let lo = Infinity, hi = -Infinity, ok = true;
      for (const [a, b] of [[-w, front], [w, front], [-w, front + depth], [w, front + depth], [0, front + depth / 2]]) {
        const n = R.near(W(at + a, side * b).x, W(at + a, side * b).z);
        if (n.dist < 9 || Math.abs(n.s - (at + a)) > 25) ok = false;
        const gg = ground(at + a, side * b);
        lo = Math.min(lo, gg);
        hi = Math.max(hi, gg);
      }
      if (!ok || hi - lo > 2.6) continue;
      const style = rng.pick(['ranch', 'two', 'two', 'gable', 'ranch'] as const);
      lots.push({ s: at, side, w, front, floor: hi + 0.35, fence: side > 0 && rng.chance(0.55), drive: at + w + 1.8, style, walk: at + (style === 'ranch' ? -w * 0.3 : 0) });
    }
  }
  // Room for the general store on our side, on the far corner past the crossing (its sign in the
  // window to trace while we wait at the light), and the church across the road further on.
  const storeS = jS + rng.range(27, 31);
  const churchS = jS + rng.range(110, 150);
  for (let k = lots.length - 1; k >= 0; k--) {
    const l = lots[k];
    if ((l.side > 0 && Math.abs(l.s - storeS) < 22) || (l.side < 0 && Math.abs(l.s - churchS) < 24)) lots.splice(k, 1);
  }

  const houseAt = (lot: Lot, i: number) => {
    const yaw = yawAt(lot.s, lot.side);
    const c0 = W(lot.s, lot.side * lot.front);
    g.place(c0.x, lot.floor, c0.z, yaw);
    const hr = new RNG(p.seed + i * 977);
    const w = lot.w;
    const dp = lot.side > 0 ? 6.6 : 8.5;
    const wall = hr.pick(WALLS);
    const roof = hr.pick(ROOFS);
    const style = lot.style;
    const wallH = style === 'two' ? 5.3 : 2.9;
    const low = Math.min(ground(lot.s - w, lot.side * lot.front), ground(lot.s + w, lot.side * lot.front), ground(lot.s, lot.side * (lot.front + dp))) - lot.floor - 0.3;
    // Foundation, walls, roof.
    g.box(-w - 0.05, w + 0.05, low, 0.05, 0, dp, 0x9a968c, SK.plain);
    g.box(-w, w, 0, wallH, 0, dp, wall, SK.board);
    if (style === 'gable') g.gable(-w, w, 0, dp, wallH, wallH + w * 0.95, roof, wall, false, 0.4);
    else g.gable(-w, w, 0, dp, wallH, wallH + (style === 'two' ? 2.2 : 1.8), roof, wall, true, 0.45);
    // Front door and windows, trimmed white; upstairs windows on the tall ones.
    const door = hr.pick(DOORS);
    const dx = lot.walk - lot.s;
    g.box(dx - 0.5, dx + 0.5, 0, 2.1, -0.05, 0, door, SK.paint);
    g.box(dx - 0.62, dx + 0.62, 2.1, 2.22, -0.07, 0, TRIM, SK.plain);
    const wins = style === 'ranch' ? [dx - 2.2, dx + 2.0, dx + 3.6].filter((x) => Math.abs(x) < w - 0.8) : [-w * 0.55, w * 0.55];
    for (const x of wins) {
      g.box(x - 0.66, x + 0.66, 0.85, 2.05, -0.06, 0, TRIM, SK.plain);
      g.box(x - 0.54, x + 0.54, 0.95, 1.95, -0.09, -0.02, 0x26343c, SK.window);
      // Shutters.
      if (hr.chance(0.5)) for (const sx of [-1, 1]) g.box(x + sx * 0.66, x + sx * 0.9, 0.9, 2.0, -0.08, 0, roof, SK.board);
    }
    if (style === 'two') for (const x of [-w * 0.55, 0, w * 0.55]) {
      g.box(x - 0.56, x + 0.56, 3.35, 4.65, -0.06, 0, TRIM, SK.plain);
      g.box(x - 0.45, x + 0.45, 3.45, 4.55, -0.09, -0.02, 0x26343c, SK.window);
    }
    if (style === 'gable') {
      g.box(-0.5, 0.5, wallH + 0.6, wallH + 1.6, -0.09, -0.02, 0x26343c, SK.window);
    }
    // A porch across the front on most.
    if (style !== 'ranch' || hr.chance(0.4)) {
      const pw = style === 'ranch' ? 2.2 : w - 0.3;
      g.box(dx - pw, dx + pw, -0.25, 0.05, -2.2, 0, 0xb8aa94, SK.board);
      for (const px of [dx - pw + 0.15, dx + pw - 0.15]) g.box(px - 0.08, px + 0.08, 0, 2.7, -2.15, -1.99, TRIM, SK.plain);
      g.quad([[dx - pw - 0.1, 2.9, 0], [dx + pw + 0.1, 2.9, 0], [dx + pw + 0.1, 2.6, -2.35], [dx - pw - 0.1, 2.6, -2.35]], roof, SK.shingle, new THREE.Vector3(0, 1, -0.15));
    }
    // A brick chimney on some.
    if (hr.chance(0.5)) g.box(w * 0.5, w * 0.5 + 0.7, wallH, wallH + 2.6, dp * 0.6, dp * 0.6 + 0.7, 0x8a4a3a, SK.stone);
    // The front walk to the sidewalk (our side) or the road.
    // (Each slab on the ground where it lies: the lawn may fall away toward the road.)
    const to = lot.side > 0 ? WALK[1] - lot.front : -(lot.front - 7.2);
    for (let z = -2.2; z > to; z -= 1.2) {
      const gy0 = ground(lot.walk, lot.side * (lot.front + z - 0.3)) - lot.floor;
      g.box(dx - 0.6, dx + 0.6, gy0 - 0.25, gy0 + 0.04, z - 0.62, z, 0xc8c4bc, SK.plain);
    }
    g.place(null);
  };
  lots.forEach(houseAt);

  // Driveways: gravel from the road up beside each house, a car in some.
  const parked: ReturnType<typeof parkedCar>[] = [];
  for (const lot of lots) {
    const ds = lot.s + lot.w + 1.8;
    for (let d = 5; d < lot.front + 5; d += 1.6) {
      const y = ground(ds, lot.side * d);
      const w0 = W(ds, lot.side * d);
      g.place(w0.x, y, w0.z, yawAt(ds, 1));
      g.box(-1.4, 1.4, -0.25, 0.03, -0.82, 0.82, 0x8a8478, SK.plain);
    }
    g.place(null);
    if (rng.chance(0.45)) {
      const car = parkedCar(zone === 'us' ? rng.pick(['sedan', 'pickup', 'suv', 'minivan'] as const) : rng.pick(['hatch', 'estate', 'sedan'] as const), rng, zone);
      const d = lot.front + 2.5;
      const w0 = W(ds, lot.side * d);
      car.obj.position.set(w0.x, ground(ds, lot.side * d) + 0.02, w0.z);
      // Nose in toward the house.
      car.obj.rotation.y = -R.at(ds).h - (lot.side > 0 ? Math.PI / 2 : -Math.PI / 2);
      group.add(car.obj);
      parked.push(car);
    }
  }

  // ---- The sidewalk on our side, and the picket fences ----
  for (let s = p.s0; s < p.s1; s += 4) {
    if ((s > jS - 70 && s < jS + 14) || Math.abs(s - storeS) < 16) continue;
    const d = (WALK[0] + WALK[1]) / 2;
    const w0 = W(s, d);
    const n = R.near(w0.x, w0.z);
    if (n.dist < 6 || Math.abs(n.s - s) > 10) continue;
    g.place(w0.x, ground(s, d), w0.z, yawAt(s, 1));
    g.box(-2.02, 2.02, -0.3, 0.06, -0.8, 0.8, 0xc2beb6, SK.plain);
  }
  g.place(null);
  const fences: { s0: number; s1: number; gap: [number, number] }[] = [];
  for (const lot of lots) {
    if (!lot.fence) continue;
    const s0 = lot.s - lot.w - 3;
    const s1 = lot.s + lot.w;
    const gap: [number, number] = [lot.walk - 0.9, lot.walk + 0.9];
    fences.push({ s0, s1, gap });
    for (let s = s0; s <= s1; s += 0.22) {
      if (s > gap[0] && s < gap[1]) continue;
      const y = ground(s, PICKET);
      const w0 = W(s, PICKET);
      g.place(w0.x, y, w0.z, yawAt(s, 1));
      const post = Math.abs((s - s0) % 2.4) < 0.22;
      if (post) g.box(-0.06, 0.06, -0.3, 1.15, -0.06, 0.06, TRIM, SK.paint);
      else {
        g.box(-0.04, 0.04, -0.2, 0.95, -0.015, 0.015, TRIM, SK.paint);
        g.quad([[-0.04, 0.95, -0.016], [0.04, 0.95, -0.016], [0, 1.03, -0.016]], TRIM, SK.paint, new THREE.Vector3(0, 0, -1));
      }
    }
    // The rails, segment by segment.
    for (let s = s0; s < s1; s += 2.4) {
      const e = Math.min(s1, s + 2.4);
      const m = (s + e) / 2;
      const w0 = W(m, PICKET + 0.04);
      g.place(w0.x, ground(m, PICKET), w0.z, yawAt(m, 1));
      for (const y of [0.3, 0.78]) g.box(-(e - s) / 2, (e - s) / 2, y, y + 0.08, 0, 0.03, TRIM, SK.paint);
    }
    g.place(null);
  }

  // ---- The store, the church, the water tower, the street lamps, the welcome sign ----
  const spots: Spot[] = [];
  /** A big lot (the builders' frame: x along the road, z away from it from the road's middle), on a level pad. */
  const special = (s: number, side: 1 | -1, z0: number, build: (y: number) => void): number | null => {
    const yaw = yawAt(s, side);
    let lo = Infinity, hi = -Infinity;
    for (const [a, b] of [[-14, z0], [14, z0], [-14, z0 + 22], [14, z0 + 22]]) {
      const gg = ground(s + a, side * b);
      lo = Math.min(lo, gg);
      hi = Math.max(hi, gg);
    }
    if (hi - lo > 3 || R.near(W(s, side * (z0 + 8)).x, W(s, side * (z0 + 8)).z).dist < z0 + 4) return null;
    const base = (lo + hi) / 2;
    const w0 = W(s, 0);
    g.place(w0.x, base, w0.z, yaw);
    g.box(-15, 15, lo - base - 0.6, 0.02, z0 - 2.6, z0 + 24, 0x7a7e4e, SK.plain);
    build(0.02);
    g.place(null);
    return base;
  };
  const storeBase = special(storeS, 1, 9, (y) => store(g, rng, 0, 9, y, rng.chance(0.3)));
  if (storeBase !== null) {
    // Its name board over the false front, to trace.
    const front = 9 + 8.5 - 0.26;
    const w0 = W(storeS - 6, front - 0.4);
    const tex = signTexture([rng.pick(['GENERAL STORE', 'HARDWARE', 'GROCERY', 'FEED & SEED', 'MERCANTILE'])], '#f0e6c8', '#7a2a1c');
    const m = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 0.95), new THREE.MeshLambertMaterial({ map: tex }));
    const y = storeBase + 3.86;
    m.position.set(w0.x, y, w0.z);
    // Facing the road, turned a little toward a car waiting at the light.
    m.rotation.y = yawAt(storeS, 1) + Math.PI + 0.45;
    group.add(m);
    disposers.push(() => (m.geometry.dispose(), (m.material as THREE.Material).dispose(), tex.dispose()));
    spots.push({ p: new THREE.Vector3(w0.x, y, w0.z), label: 'store sign', pts: 3, t: -99, rx: 110, ry: 45 });
  }
  special(churchS, -1, 11, (y) => church(g, rng, 0, 11, y));
  // The water tower over the roofs.
  {
    const ts = jS + rng.range(-200, -150);
    const side = rng.chance(0.5) ? 1 : -1;
    const d = side * rng.range(40, 52);
    const w0 = W(ts, d);
    const y0 = R.ground(w0.x, w0.z);
    g.place(w0.x, y0, w0.z, yawAt(ts, 1));
    const legs: [number, number][] = [[-2.4, -2.4], [2.4, -2.4], [-2.4, 2.4], [2.4, 2.4]];
    for (const [x, z] of legs) g.post(x, z, 0.16, -0.5, 15.2, 0x9aa0a4, SK.plain, 6);
    for (const y of [5, 10]) {
      g.box(-2.4, 2.4, y, y + 0.12, -2.45, -2.35, 0x8a9094, SK.plain);
      g.box(-2.4, 2.4, y, y + 0.12, 2.35, 2.45, 0x8a9094, SK.plain);
      g.box(-2.45, -2.35, y, y + 0.12, -2.4, 2.4, 0x8a9094, SK.plain);
      g.box(2.35, 2.45, y, y + 0.12, -2.4, 2.4, 0x8a9094, SK.plain);
    }
    g.post(0, 0, 0.35, 0, 15.2, 0x8a9094, SK.plain, 6);
    g.post(0, 0, 3.6, 15, 19.5, 0xdcdedc, SK.paint, 16);
    g.post(0, 0, 3.62, 17.3, 18.2, 0x3a5a8a, SK.paint, 16);
    g.cone(0, 0, 3.8, 0.3, 19.5, 21.2, 0xc8cac8, SK.paint, 16);
    g.box(-0.08, 0.08, 21.2, 22.0, -0.08, 0.08, 0x6a6e72, SK.plain);
    g.place(null);
  }
  // Street lamps on our side.
  const lamps: THREE.Vector3[] = [];
  for (let s = p.s0 + 30; s < p.s1 - 10; s += 64) {
    if ((s > jS - 75 && s < jS + 20) || Math.abs(s - storeS) < 17) continue;
    const w0 = W(s, 7.9);
    const n = R.near(w0.x, w0.z);
    if (n.dist < 5) continue;
    const y = ground(s, 7.9);
    g.place(w0.x, y, w0.z, yawAt(s, 1));
    g.post(0, 0, 0.09, -0.3, 6.2, 0x4a4e52, SK.plain, 6);
    g.box(-0.06, 0.06, 6.0, 6.1, -1.6, 0, 0x4a4e52, SK.plain);
    g.box(-0.25, 0.25, 5.8, 6.0, -1.9, -1.4, 0x3a3e42, SK.plain);
    g.box(-0.2, 0.2, 5.78, 5.82, -1.85, -1.45, 0xfff0c8, SK.head);
    g.place(null);
    lamps.push(new THREE.Vector3(w0.x, y + 5.8, w0.z));
  }
  // Welcome to ...: a sign by the road as main street begins.
  {
    const s = p.s0 - 30;
    const w0 = W(s, 6.6);
    const y = ground(s, 6.6);
    g.place(w0.x, y, w0.z, yawAt(s, 1));
    for (const x of [-1.1, 1.1]) g.box(-0.06, 0.06, -0.4, 2.4, x - 0.06, x + 0.06, 0x6a5a44, SK.plain);
    g.place(null);
    const tex = signTexture(['Welcome to', p.name], '#2f5f3f', '#f2eee0');
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    m.position.set(w0.x, y + 1.85, w0.z);
    // Facing the car coming toward it (back along the road).
    m.rotation.y = -R.at(s).h - Math.PI / 2;
    group.add(m);
    disposers.push(() => (m.geometry.dispose(), (m.material as THREE.Material).dispose(), tex.dispose()));
    spots.push({ p: new THREE.Vector3(w0.x, y + 1.85, w0.z), label: p.name, pts: 3, t: -99, rx: 70, ry: 45 });
  }

  const mesh = g.mesh(true)!;
  group.add(mesh);

  // ---- Mailboxes at the end of each walk ----
  const boxes: Mailbox[] = [];
  for (const lot of lots) {
    const s = lot.walk + 1.6;
    const d = lot.side > 0 ? 7.0 : -7.6;
    const w0 = W(s, d);
    const yaw = lot.side > 0 ? -R.at(s).h - Math.PI / 2 : -R.at(s).h + Math.PI / 2;
    boxes.push(new Mailbox(group, w0.x, ground(s, d), w0.z, yaw, rng.pick([0x2a2a2e, 0x3a5a3a, 0x7a2a24, 0xd8d8d0, 0x2a3a6a])));
  }

  // ---- Kids on bikes: from one house to another along the sidewalk ----
  const ours = lots.filter((l) => l.side > 0);
  interface Kid {
    fig: Figure;
    bike: Bike;
    lot: Lot;
    path: [number, number][];
    u: number;
    len: number;
    wait: number;
    ride: boolean;
    spin: number;
    waveT: number;
    waveCool: number;
    near: number;
    head: THREE.Vector3;
  }
  const kids: Kid[] = [];
  const nKids = ours.length >= 3 ? rng.int(1, 2) : 0;
  for (let k = 0; k < nKids; k++) {
    const lot = ours[rng.int(0, ours.length - 1)];
    const fig = new Figure({ shirt: rng.pick([0xd84a3a, 0x3a8ad8, 0xe8c03a, 0x4ab85a, 0xc85ab8]), pants: rng.pick([0x2a3a5a, 0x5a4a3a, 0x3a3a3a]), hat: rng.chance(0.4) ? rng.pick([0xc83a2a, 0x2a5ac8]) : null, hair: rng.pick([0x3a2a1a, 0x8a5a2a, 0xd8b060, 0x1a1210]), k: 0.66 }, k + 3);
    const bike = new Bike(rng.pick([0xc83a2a, 0x2a6ac8, 0x3aa84a, 0xe8c030]));
    group.add(fig.root, bike.root);
    kids.push({ fig, bike, lot, path: [], u: 0, len: 0, wait: rng.range(1, 6), ride: false, spin: 0, waveT: -1, waveCool: -99, near: 0, head: new THREE.Vector3() });
  }
  const planRide = (kd: Kid) => {
    const others = ours.filter((l) => l !== kd.lot && Math.abs(l.s - kd.lot.s) > 30 && Math.abs(l.s - kd.lot.s) < 140 && (l.s < jS - 70) === (kd.lot.s < jS - 70));
    if (!others.length) return false;
    const to = others[Math.floor(Math.random() * others.length)];
    const mid = (WALK[0] + WALK[1]) / 2;
    kd.path = [[kd.lot.drive, kd.lot.front + 1], [kd.lot.drive, mid + 1.2], [kd.lot.drive + Math.sign(to.s - kd.lot.s) * 2, mid], [to.drive - Math.sign(to.s - kd.lot.s) * 2, mid], [to.drive, mid + 1.2], [to.drive, to.front + 1]];
    kd.len = 0;
    for (let i = 1; i < kd.path.length; i++) kd.len += Math.hypot(kd.path[i][0] - kd.path[i - 1][0], kd.path[i][1] - kd.path[i - 1][1]);
    kd.u = 0;
    kd.lot = to;
    kd.ride = true;
    return true;
  };
  const kidAt = (kd: Kid, u: number): [number, number, number] => {
    let acc = 0;
    for (let i = 1; i < kd.path.length; i++) {
      const a = kd.path[i - 1];
      const b = kd.path[i];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (u <= acc + L || i === kd.path.length - 1) {
        const f = clamp((u - acc) / Math.max(1e-3, L), 0, 1);
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[1] - a[1], b[0] - a[0])];
      }
      acc += L;
    }
    return [kd.path[0][0], kd.path[0][1], 0];
  };
  const placeKid = (kd: Kid, s: number, d: number, dir: number, x: SightCtx) => {
    const w0 = W(s, d);
    const y = ground(s, d);
    const h = R.at(s).h;
    // dir is the angle in road coordinates (s forward, d to the right).
    const yaw = -(h + dir);
    kd.bike.root.position.set(w0.x, y, w0.z);
    kd.bike.root.rotation.set(0, yaw, kd.ride ? 0 : 0.0);
    if (kd.ride) {
      kd.fig.root.position.set(w0.x, y + 0.08, w0.z);
      kd.fig.root.rotation.set(0, yaw, 0);
      kd.fig.root.translateX(-0.12);
      const ph = kd.spin * 0.45;
      kd.fig.body.rotation.z = -0.35;
      kd.fig.legR.rotation.z = 1.2 + Math.sin(ph) * 0.45;
      kd.fig.legL.rotation.z = 1.2 - Math.sin(ph) * 0.45;
      kd.fig.kneeR.rotation.z = -1.3 - Math.cos(ph) * 0.3;
      kd.fig.kneeL.rotation.z = -1.3 + Math.cos(ph) * 0.3;
      kd.fig.armL.rotation.set(0, 0, 1.1);
      kd.fig.foreL.rotation.set(0, 0, 0.3);
      if (kd.waveT < 0) {
        kd.fig.armR.rotation.set(0, 0, 1.1);
        kd.fig.foreR.rotation.set(0, 0, 0.3);
      }
    } else {
      // Off the bike, standing beside it.
      kd.fig.root.position.set(w0.x, y, w0.z);
      kd.fig.root.rotation.set(0, yaw, 0);
      kd.fig.root.translateZ(-0.55);
      kd.fig.body.rotation.z = 0;
      kd.fig.stride(0, 0);
      kd.fig.kneeR.rotation.z = 0;
      kd.fig.kneeL.rotation.z = 0;
      kd.fig.armL.rotation.set(0, 0, 0.6);
      if (kd.waveT < 0) kd.fig.armR.rotation.set(0, 0, 0.1);
    }
    if (kd.waveT >= 0) {
      kd.waveT += x.dt;
      const a = Math.min(1, kd.waveT * 4, (2.2 - kd.waveT) * 4);
      kd.fig.wave(kd.waveT, a);
      if (kd.waveT > 2.2) kd.waveT = -1;
    }
    kd.head.set(w0.x, y + (kd.ride ? 1.35 : 1.25), w0.z);
  };

  // ---- A dog behind one of the fences: runs along it beside the car, barking ----
  const yard = lots.find((l) => l.fence);
  const dog = yard ? new Dog(rng.pick([0x6a4a2a, 0x2a2420, 0xc8a060, 0xe8e0d0]), rng.range(0.85, 1.15)) : null;
  let dogS = yard ? yard.s - yard.w : 0;
  let dogSt: 'porch' | 'run' | 'bark' | 'home' = 'porch';
  let dogT = 0;
  let dogPh = 0;
  let dogJump = -1;
  let dogCool = -99;
  const dogD = PICKET + 1.1;
  if (dog) group.add(dog.root);
  const dogPos = new THREE.Vector3();

  let timed = false;
  const sp: [number, number] = [0, 0];
  const near = (x: SightCtx, v: THREE.Vector3, rx: number, ry: number) => {
    if (!x.tip) return false;
    const s = x.screen(v.x, v.y, v.z, sp);
    return !!s && Math.abs(s[0] - x.tip[0]) < rx && Math.abs(s[1] - x.tip[1]) < ry && x.see(v.x, v.y, v.z);
  };

  // The picket fences as lines for the hand (scene coordinates: the world minus the car).
  const tracks: Track[] = fences.map((f, i) => ({
    kind: 'fence',
    id: `picket:${Math.round(f.s0)}:${i}`,
    rank: RANK.fence,
    from: f.s0,
    to: f.s1,
    step: 1,
    at(u: number, out: THREE.Vector3) {
      if (u < f.s0 || u > f.s1 || (u > f.gap[0] && u < f.gap[1])) return false;
      const w0 = W(u, PICKET);
      const o = c.world.position;
      out.set(w0.x + o.x, ground(u, PICKET) + 1.0 + o.y, w0.z + o.z);
      return true;
    },
  }));

  return {
    kind: 'town',
    from: p.s0,
    to: p.s1,
    tracks: (s: number) => (s > p.s0 - 200 && s < p.s1 + 100 ? tracks : []),
    update(x) {
      const cs = x.car.s;
      // Town speed through main street (the light itself is drive.ts's, like any).
      if (cs > p.s0 - 50 && cs < p.s1) limitSpeed('town', TOWN_V, 0.6);
      // Coming into town, the light ahead usually turns red as we get there (a while to look about,
      // trace the shop sign, wave at the kids). Set once, well before the light can be made out.
      if (!timed && cs > jS - 380 && cs < jS - 300) {
        timed = true;
        if (rng.chance(0.75)) {
          const arrive = x.t + (jS - cs) / TOWN_V + 2;
          // Red for a few seconds already when we pull up (the cycle: 20 green, 3 amber, 21 red).
          p.j.phase = (((GREEN_AMBER + rng.range(3, 8) - arrive) % CYCLE) + CYCLE) % CYCLE;
        }
      }
      if (cs < p.s0 - 500 || cs > p.s1 + 150) return;
      for (const b of boxes) b.update(x);
      // Signs to trace (best while waiting at the light).
      // (Waiting at the light there's time to reach further for them.)
      const waiting = x.car.speed < 1 && Math.abs(cs - jS) < 20 ? 1.8 : 1;
      for (const sp2 of spots) {
        if (x.t - sp2.t < 20 || !near(x, sp2.p, sp2.rx * waiting, sp2.ry * waiting)) continue;
        sp2.t = x.t;
        moment({ label: sp2.label, pts: sp2.pts, x: sp2.p.x, y: sp2.p.y + 0.4, z: sp2.p.z });
      }
      // Kids.
      for (const kd of kids) {
        if (kd.ride) {
          kd.u += x.dt * 3.4;
          kd.spin += x.dt * 3.4 / 0.25;
          kd.bike.spin(kd.spin);
          if (kd.u >= kd.len) (kd.ride = false), (kd.wait = 8 + Math.random() * 14);
        } else if ((kd.wait -= x.dt) <= 0 && !planRide(kd)) kd.wait = 5;
        if (kd.path.length) {
          const [s, d, dir] = kidAt(kd, Math.min(kd.u, kd.len));
          placeKid(kd, s, d, kd.ride ? dir : Math.PI / 2, x);
        } else placeKid(kd, kd.lot.drive, kd.lot.front + 1, Math.PI / 2, x);
        if (near(x, kd.head, 120, 130)) kd.near += x.dt;
        else kd.near = 0;
        if ((kd.near > 0.4 || (x.pose === 'wave' && near(x, kd.head, 300, 260))) && x.t - kd.waveCool > 20) {
          kd.waveCool = x.t;
          kd.waveT = 0;
          x.wave();
          moment({ label: 'kid waves', pts: 3, x: kd.head.x, y: kd.head.y + 0.3, z: kd.head.z, ease: 3 });
        }
      }
      // The dog.
      if (dog && yard) {
        dogT += x.dt;
        const lot0 = yard.s - yard.w - 2.5;
        const lot1 = yard.s + yard.w - 0.5;
        let v = 0;
        let face = 0;
        if (dogSt === 'porch') {
          dogS += (yard.s - dogS) * Math.min(1, x.dt);
          // The car coming: off down the fence, keeping up with it.
          if (cs > lot0 - 45 && cs < lot1) (dogSt = 'run'), (dogS = lot0);
        } else if (dogSt === 'run') {
          v = Math.min(7.5, Math.max(3, x.car.speed));
          dogS += v * x.dt;
          if (dogS >= lot1) (dogSt = 'bark'), (dogT = 0);
        } else if (dogSt === 'bark') {
          face = Math.PI / 2;
          if (dogT > 4) dogSt = 'home';
        } else {
          v = 1.4;
          face = Math.PI;
          dogS -= v * x.dt;
          if (dogS <= yard.s) dogSt = 'porch';
        }
        dogPh += x.dt * (v > 3 ? 14 : 8);
        const dd = dogSt === 'porch' ? yard.front - 1.2 : dogD;
        const w0 = W(dogS, dd);
        let y = ground(dogS, dd);
        if (dogJump >= 0) {
          dogJump += x.dt;
          y += Math.max(0, Math.sin(dogJump * Math.PI * 2.2)) * 0.5;
          if (dogJump > 0.9) dogJump = -1;
        }
        dog.root.position.set(w0.x, y, w0.z);
        if (dogSt === 'porch') face = Math.PI / 2;
        dog.root.rotation.y = -R.at(dogS).h + face;
        dog.run(dogPh, v > 0 ? Math.min(1, v / 5) : 0);
        dog.head.rotation.z = dogSt === 'bark' ? Math.max(0, Math.sin(dogT * 9)) * 0.35 : 0;
        dogPos.set(w0.x, y + 0.6, w0.z);
        if (near(x, dogPos, 90, 90) && x.t - dogCool > 15) {
          dogCool = x.t;
          dogJump = 0;
          moment({ label: 'dog', pts: 3, x: dogPos.x, y: dogPos.y + 0.3, z: dogPos.z, ease: 3 });
        }
      }
      void lamps;
    },
    touchables(x, out) {
      for (const b of boxes) b.touchables(x, out);
      for (const kd of kids) {
        const s = x.screen(kd.head.x, kd.head.y, kd.head.z);
        if (s) out.push(s);
      }
      if (dog) {
        const s = x.screen(dogPos.x, dogPos.y, dogPos.z);
        if (s) out.push(s);
      }
      for (const sp2 of spots) {
        const s = x.screen(sp2.p.x, sp2.p.y, sp2.p.z);
        if (s) out.push(s);
      }
    },
    dispose() {
      group.removeFromParent();
      mesh.geometry.dispose();
      for (const b of boxes) b.dispose();
      for (const car of parked) car.dispose();
      for (const kd of kids) kd.fig.dispose(), kd.bike.dispose();
      dog?.dispose();
      for (const d of disposers) d();
    },
  } as Sight & { tracks(s: number): Track[] };
}
