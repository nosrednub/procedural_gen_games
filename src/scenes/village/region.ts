// The village plan and the chunk builder.
//
// Chunks are built independently, so anything that must line up across chunk
// edges is a pure function of world position and seed: the lane network, the
// squares at lane crossings, and how "village-y" a place is. Each chunk then
// fills in its own details (rows of houses along its lanes, yards, a stable,
// a pond, groves) from its own random stream.
import * as THREE from 'three';
import { RNG, Noise2D, fbm, hash3, smoothstep } from '../../engine/rng';
import type { Chunk } from '../../engine/chunks';
import type { Place } from '../../engine/world';
import { Builder, Palette, makePalette, setPalette, Smoke } from './props';
import { buildHouse, houseSize, addTree, House, Door, Kind } from './houses';
import { lantern, bigTree, marker, stall, stable, strand, fence, yardProp } from './landmarks';
import { buildPlaza, paintPlaza, HALF, DEEP } from './square';
import { buildSpecial, specialSize, type Special } from './specials';
import { SHOP_KINDS } from './shops';

/** Where the first view centres: the heart of the village (Santa's square). */
export const HEART = { x: 24, z: 24 };
const LX = 46; // spacing of the cross lanes running up the screen
const LZ = 19; // spacing of the long lanes across it: one row of houses each

export type Plan = ReturnType<typeof makePlan>;

/**
 * The village layout as pure functions of world position: long lanes across
 * the screen (each with a row of houses on its far side, facing us), cross
 * lanes every so often, squares at some crossings, and a "village" density
 * that thins to groves and fields at the outskirts.
 */
export function makePlan(seed: number, noise: Noise2D) {
  const h = (a: number, b: number, k: number) => hash3(seed + k * 7919, a, b) / 4294967296;
  const X0 = (i: number) => HEART.x + i * LX + (i ? (h(i, 0, 1) - 0.5) * 16 : 0);
  const Z0 = (j: number) => HEART.z + 3 + j * LZ + (j ? (h(0, j, 2) - 0.5) * 3 : 0);
  // Lanes curve gently: a sine of position with a seeded wavelength and phase.
  const xAt = (i: number, z: number) => X0(i) + Math.sin(z / (12 + h(i, 0, 3) * 14) + h(i, 0, 4) * 6.28) * (1 + h(i, 0, 5) * 2.5);
  const zAt = (j: number, x: number) => Z0(j) + Math.sin(x / (22 + h(0, j, 6) * 20) + h(0, j, 7) * 6.28) * (0.4 + h(0, j, 8) * 1.1);
  const iNear = (x: number) => Math.round((x - HEART.x) / LX);
  const jNear = (z: number) => Math.round((z - HEART.z - 3) / LZ);
  /** 0..1: how built-up this part of the world is (groves and fields where it is low). */
  const village = (x: number, z: number) =>
    Math.min(1, smoothstep(0.24, 0.4, fbm(noise, x / 140 + 50, z / 140 - 20, 3)) + Math.max(0, 1 - Math.hypot(x - HEART.x, z - HEART.z) / 50));
  const cross = (i: number, j: number) => {
    let x = X0(i);
    let z = zAt(j, x);
    x = xAt(i, z);
    z = zAt(j, x);
    return { x, z };
  };
  // Not every stretch of lane exists: between two crossings a lane is kept by
  // chance, likelier where the village is dense, so out at the edges the grid
  // frays into dead ends. Stretches end exactly at the crossings.
  const hOn = (j: number, x: number) => {
    let k = Math.floor((x - HEART.x) / LX);
    if (x < cross(k, j).x) k--;
    else if (x >= cross(k + 1, j).x) k++;
    if (j === 0 && (k === 0 || k === -1)) return true;
    return h(k, j, 11) < 0.1 + 0.9 * village((cross(k, j).x + cross(k + 1, j).x) / 2, Z0(j));
  };
  const vOn = (i: number, z: number) => {
    let k = Math.floor((z - HEART.z - 3) / LZ);
    if (z < cross(i, k).z) k--;
    else if (z >= cross(i, k + 1).z) k++;
    if (i === 0 && k === -1) return false; // the town hall stands at the head of the square
    return h(i, k, 12) < 0.15 + 0.75 * village(X0(i), (cross(i, k).z + cross(i, k + 1).z) / 2);
  };
  // Some villages have a frozen canal: one long meander running up the screen
  // between two cross lanes, clear of the town square, bridged where lanes cross.
  const canalOn = h(0, 0, 20) < 0.5;
  const canalBase = HEART.x + (h(0, 0, 21) < 0.5 ? 1 : -1) * (LX * 0.6 + (h(0, 0, 22) - 0.5) * 4);
  const canalW = 3.4 + h(0, 0, 23) * 1.8;
  const canalX = (z: number) => canalBase + Math.sin(z / (16 + h(0, 0, 24) * 12) + h(0, 0, 25) * 6.28) * 2.6 + Math.sin(z / 7.3) * 0.5;
  /** A square at some crossings (always at the heart): a big tree, or a market. */
  const square = (i: number, j: number) => {
    const c = cross(i, j);
    const heart = i === 0 && j === 0;
    if (!heart && (h(i, j, 9) > 0.32 * village(c.x, c.z) || (i === 0 && Math.abs(j) === 1))) return null;
    return { ...c, r: heart ? 8 : 6 + h(i, j, 10) * 1.5, heart, market: heart || h(i, j, 13) < 0.6, tree: heart || h(i, j, 14) < 0.6 };
  };
  /** Some stretches are proper streets, with a second row on the near side (backs to the lane). */
  const southRow = (j: number, x: number) => !(j === 0 && Math.abs(x - HEART.x) < 28) && h(Math.floor(x / 18), j, 15) < 0.5 * village(x, Z0(j));
  const near = (x: number, z: number) => {
    let dv = Infinity;
    let dh = Infinity;
    let zl = 0;
    let xl = 0;
    let jl = 0;
    for (let k = -1; k <= 1; k++) {
      const ax = xAt(iNear(x) + k, z);
      if (Math.abs(x - ax) < Math.abs(dv) && vOn(iNear(x) + k, z)) [dv, xl] = [x - ax, ax];
      const az = zAt(jNear(z) + k, x);
      if (Math.abs(z - az) < Math.abs(dh) && hOn(jNear(z) + k, x)) [dh, zl, jl] = [z - az, az, jNear(z) + k];
    }
    let sq = Infinity;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const s = square(iNear(x) + a, jNear(z) + b);
        if (s) sq = Math.min(sq, Math.hypot(x - s.x, z - s.z) - s.r);
      }
    return { dv, dh, xl, zl, jl, sq };
  };
  return {
    xAt,
    zAt,
    hOn,
    vOn,
    iNear,
    jNear,
    village,
    square,
    near,
    southRow,
    /** Inside the heart's cobbled plaza (plus a margin)? */
    inPlaza(x: number, z: number, m = 0) {
      const h0 = cross(0, 0);
      return Math.abs(x - h0.x) < HALF + m && z > h0.z - 1.3 - m && z < h0.z + DEEP + m;
    },
    /** The high street: the long lane through the heart, lined with shops. */
    high(j: number, x: number) {
      return j === 0 && Math.abs(x - cross(0, 0).x) < 48;
    },
    heart: () => cross(0, 0),
    canal: canalOn ? { x: canalX, w: canalW } : null,
    /** On the canal or its banks (plus a margin)? */
    inCanal(x: number, z: number, m = 0) {
      return canalOn && Math.abs(x - canalX(z)) < canalW / 2 + m;
    },
    /** In a strip where a row of houses stands (north of a lane, or south of it on a street)? */
    inRow(x: number, z: number) {
      const n = near(x, z);
      const north = n.dh < -1.3 && n.dh > -7.6;
      const south = n.dh > 1.3 && n.dh < 7.4 && southRow(n.jl, x);
      return (north || south) && Math.abs(n.dv) > 2 && n.sq > 0;
    },
  };
}

// ---- Snow paint --------------------------------------------------------------------------

/** Snow colour at a world texel; `shift` slides the drifts downwind over time. */
export function snowAt(noise: Noise2D, gx: number, gy: number, shift: number): [number, number, number] {
  const n = fbm(noise, (gx - shift) / 130, gy / 130, 4);
  const m = noise(gx / 8, gy / 8); // fine grain stays put; only the big drifts move
  const k = ((Math.imul(gx | 0, 73856093) ^ Math.imul(gy | 0, 19349663)) >>> 0) / 4294967296;
  if (k < 0.0012) return [255, 255, 255];
  const s = 0.86 + 0.12 * n + (m - 0.5) * 0.04 + (k - 0.5) * 0.02;
  return [226 * s, 232 * s, 250 * Math.min(1, s + 0.06)];
}

type Pt = { x: number; z: number };
type Stroke = { pts: Pt[]; w: number };

/**
 * Paint packed-snow paths: a soft bank, then the lighter trodden middle. The
 * same strokes go into a mask that marks the texels as surface 2, which has its
 * own, shallower and quicker-healing track style.
 */
function paintPaths(c: Chunk, strokes: Stroke[], circles: { x: number; z: number; r: number }[]) {
  const g = c.ground;
  const mask = document.createElement('canvas');
  mask.width = g.tw;
  mask.height = g.th;
  const mc = mask.getContext('2d', { willReadFrequently: true })!;
  const trace = (cx: CanvasRenderingContext2D, extra: number, style: string) => {
    cx.strokeStyle = cx.fillStyle = style;
    cx.lineCap = cx.lineJoin = 'round';
    for (const s of strokes) {
      cx.lineWidth = (s.w + extra) * g.tpu;
      cx.beginPath();
      s.pts.forEach((p, i) => (i ? cx.lineTo(g.tx(p.x), g.ty(p.z)) : cx.moveTo(g.tx(p.x), g.ty(p.z))));
      cx.stroke();
    }
    for (const q of circles) {
      cx.beginPath();
      cx.ellipse(g.tx(q.x), g.ty(q.z), (q.r + extra / 2) * g.tpu, (q.r + extra / 2) * g.tpu, 0, 0, Math.PI * 2);
      cx.fill();
    }
  };
  trace(mc, 0.8, '#000');
  trace(g.ctx, 0.8, 'rgb(214,222,242)');
  trace(g.ctx, 0, 'rgba(250,248,242,0.92)');
  const a = mc.getImageData(0, 0, g.tw, g.th).data;
  for (let i = 0; i < g.surface.length; i++) if (a[i * 4 + 3] > 128 && g.surface[i] === 0) g.surface[i] = 2;
  // A few darker flecks: old footprints frozen into the path.
  const r = c.rng;
  g.ctx.fillStyle = 'rgba(200,206,228,0.6)';
  for (let i = 0; i < 300; i++) {
    const x = r.int(0, g.tw - 1);
    const y = r.int(0, g.th - 1);
    if (g.surface[y * g.tw + x] === 2) g.ctx.fillRect(x, y, 1, 1);
  }
}

function paintPond(c: Chunk, p: { x: number; z: number; rx: number; rz: number }): Pt[] {
  const r = c.rng;
  const g = c.ground;
  const wob = [r.range(0, 6.28), r.range(0, 6.28), r.range(0, 6.28)];
  const k = (th: number) => 1 + 0.12 * Math.sin(2 * th + wob[0]) + 0.08 * Math.sin(3 * th + wob[1]) + 0.05 * Math.sin(5 * th + wob[2]);
  const pts = Array.from({ length: 48 }, (_, i) => {
    const th = (i / 48) * Math.PI * 2;
    return { x: p.x + Math.cos(th) * p.rx * k(th), z: p.z + Math.sin(th) * p.rz * k(th) };
  });
  g.markSurface(1, pts);
  const cx = g.ctx;
  const px = g.tx(p.x);
  const py = g.ty(p.z);
  cx.save();
  g.outline(pts);
  const grad = cx.createRadialGradient(px, py, 4, px, py, p.rx * 9.6);
  grad.addColorStop(0, '#b8d2ea');
  grad.addColorStop(1, '#8fb0d2');
  cx.fillStyle = grad;
  cx.fill();
  cx.clip();
  cx.strokeStyle = 'rgba(255,255,255,0.28)';
  for (let i = 0; i < 20; i++) {
    const x0 = px + r.range(-1, 1) * p.rx * 8;
    const y0 = py + r.range(-1, 1) * p.rz * 8;
    const a = r.range(0, Math.PI);
    const len = r.range(8, 36);
    cx.beginPath();
    cx.moveTo(x0, y0);
    cx.lineTo(x0 + Math.cos(a) * len, y0 + Math.sin(a) * len * 0.6);
    cx.stroke();
  }
  cx.restore();
  g.outline(pts);
  cx.strokeStyle = 'rgba(246,249,255,0.9)';
  cx.lineWidth = 3;
  cx.stroke();
  return pts;
}


// ---- One chunk --------------------------------------------------------------------------

export interface BuildOpts {
  plan: Plan;
  noise: Noise2D;
}

/** A stretch of lane as a place: x, z is its west end; pts run along it. */
export type LanePlace = Place & { pts: Pt[] };
/** A door as a place: the threshold plus the step out in front of it (dx, dz). */
export type DoorPlace = Place & Door;
const doorPlace = (d: Door): DoorPlace => ({ ...d, rx: 0.6, rz: 0.6 });
/** All door places of a world (door0, door1, ...). */
export const doorsOf = (places: Record<string, Place>) => Object.keys(places).filter((k) => k.startsWith('door')).map((k) => places[k] as DoorPlace);

/** What stands at the next spot along a row: shops crowd the high street, landmarks are rare. */
function pickKind(r: RNG, v: number, high: boolean, specials: Set<string>): Kind | Special {
  const k = r.next();
  const town = SHOP_KINDS.filter((s) => s !== 'feed' && s !== 'repair');
  if (high) return k < 0.9 ? r.pick(town) : k < 0.95 && !specials.has('church') ? 'church' : 'cottage';
  if (k < 0.1) return r.pick(town);
  if (k < 0.13 && v > 0.5) return 'workshop';
  if (k < 0.16) return r.pick(['feed', 'repair'] as const);
  if (k < 0.19 && !specials.size) return r.pick(['church', 'tower', 'factory'] as const);
  return 'cottage';
}
const SPECIALS = ['townhall', 'church', 'tower', 'factory', 'greenhouse', 'windmill'];

export function buildChunk(c: Chunk, o: BuildOpts): void {
  const { plan, noise } = o;
  const r = c.rng;
  const w = c.world;
  const P = makePalette(c.glows);
  setPalette(w, P);
  const b = new Builder();
  const strokes: Stroke[] = [];
  const circles: { x: number; z: number; r: number }[] = [];
  const chimneys: THREE.Vector3[] = [];
  const x1 = c.x0 + c.size;
  const z1 = c.z0 + c.size;
  const own = (x: number, z: number, m = 0) => x >= c.x0 + m && x < x1 - m && z >= c.z0 + m && z < z1 - m;
  const iRange = [plan.iNear(c.x0) - 1, plan.iNear(x1) + 1];
  const jRange = [plan.jNear(c.z0) - 1, plan.jNear(z1) + 1];
  c.ground.fillNoise(noise, r.fork(), [236, 240, 252], { speck: 0.0012 });
  c.ground.styles[2] = { mul: [0.86, 0.88, 0.94], decay: 0.05 }; // paths: faint prints that heal fast

  // Activities pick their spots through world.spot(): keep those out of the house rows.
  const spot0 = w.spot.bind(w);
  w.spot = (rad, rr, inset) => {
    for (let i = 0; i < 8; i++) {
      const p = spot0(rad, rr, inset);
      if (!p || !plan.inRow(p.x, p.z)) return p;
    }
    return null;
  };

  // ---- Lanes (world functions, so they meet across chunk edges) ----------------------------
  for (let i = iRange[0]; i <= iRange[1]; i++) {
    let pts: Pt[] = [];
    for (let z = c.z0 - 6; z <= z1 + 6; z += 1) {
      const on = plan.vOn(i, z);
      if (on) pts.push({ x: plan.xAt(i, z), z });
      if ((!on || z + 1 > z1 + 6) && pts.length) {
        if (pts.some((p) => p.x > c.x0 - 6 && p.x < x1 + 6)) strokes.push({ pts, w: 2.6 });
        pts = [];
      }
    }
  }
  for (let j = jRange[0]; j <= jRange[1]; j++) {
    let pts: Pt[] = [];
    for (let x = c.x0 - 6; x <= x1 + 6; x += 1) {
      const on = plan.hOn(j, x);
      if (on) pts.push({ x, z: plan.zAt(j, x) });
      if ((!on || x + 1 > x1 + 6) && pts.length) {
        if (pts.some((p) => p.z > c.z0 - 6 && p.z < z1 + 6)) strokes.push({ pts, w: 2.6 });
        pts = [];
      }
    }
  }

  // The longest stretch of lane inside the chunk, for things that travel along a lane
  // (a cart, a parade): points along its south edge, where the lamp posts are not.
  for (let j = jRange[0]; j <= jRange[1]; j++) {
    let run: Pt[] = [];
    for (let x = c.x0 + 2; x <= x1 - 2; x += 1) {
      const z = plan.zAt(j, x) + 0.4;
      const ok = plan.hOn(j, x) && z > c.z0 + 2 && z < z1 - 2;
      if (ok) run.push({ x, z });
      if ((!ok || x + 1 > x1 - 2) && run.length) {
        const cur = w.places.lane as LanePlace | undefined;
        if (run.length > 16 && (!cur || run.length > cur.pts.length)) w.places.lane = { x: run[0].x, z: run[0].z, rx: 1, rz: 1, pts: run } as LanePlace;
        run = [];
      }
    }
  }

  // ---- Squares: a big tree, a market of stalls, or both; the Pole at the heart -------------
  let stalls = 0;
  for (let j = jRange[0]; j <= jRange[1]; j++)
    for (let i = iRange[0]; i <= iRange[1]; i++) {
      const s = plan.square(i, j);
      if (!s || s.heart) continue; // the heart gets the full town square below
      circles.push(s);
      if (!own(s.x, s.z)) continue;
      w.places.square = { x: s.x, z: s.z, rx: s.r, rz: s.r };
      if (s.tree) {
        const tr = bigTree(c, b, P, s.x, s.z, s.heart ? r.range(10, 11.5) : r.range(7, 9.5));
        w.places.tree = { x: s.x, z: s.z, rx: tr + 0.7, rz: tr + 0.7 };
      } else lantern(c, b, P, s.x, s.z, true, 2);
      if (s.market) {
        const n = s.heart ? 4 : r.int(2, 4);
        for (let k = 0; k < n; k++) {
          const a = -Math.PI * (0.18 + (0.64 * (k + 0.5)) / n);
          stall(c, b, P, s.x + Math.cos(a) * (s.r - 1.4), s.z + Math.sin(a) * (s.r - 1.5), stalls++);
        }
      }
      if (s.heart || r.chance(0.3)) {
        const a = Math.PI * r.range(0.3, 0.42) * r.pick([1, 3]);
        marker(b, P, s.x + Math.cos(a) * (s.r - 1.8), s.z + Math.sin(a) * (s.r - 1.8));
        w.block(s.x + Math.cos(a) * (s.r - 1.8), s.z + Math.sin(a) * (s.r - 1.8), 0.8);
      }
      for (const a of [0, Math.PI]) lantern(c, b, P, s.x + Math.cos(a) * (s.r + 0.7), s.z + 0.8, true, 1);
    }

  // ---- Houses: a row along the far side of every lane, doors facing us ------------------------
  let doorN = 0;
  function addHouse(h: House, zl: number) {
    w.block(h.x, h.z, h.rx, h.rz);
    w.places[`door${doorN++}`] = doorPlace(h.door);
    if (h.eave) w.places.bare = Object.assign(doorPlace(h.door), { eave: h.eave });
    chimneys.push(...h.chimneys);
    if (h.lamp) c.lamp(h.lamp.x, h.lamp.y, h.lamp.z, h.lamp.power, h.lamp.reach);
    strokes.push({ pts: [{ x: h.door.x, z: h.door.z }, { x: h.door.x, z: zl }], w: 1.3 }); // a short path to the lane
  }
  const sq0 = plan.square(0, 0)!;
  const heart = own(sq0.x, sq0.z);
  const side = r.chance(0.5) ? 1 : -1;
  const specials = new Set<string>();
  if (heart) {
    // The town square, with the town hall, Santa's house and shops round it.
    const out = buildPlaza(c, b, P, sq0.x, sq0.z, side, (x) => plan.zAt(0, x));
    for (const { house, zl } of out.houses) {
      addHouse(house, zl);
      registerShop(house);
    }
    specials.add('townhall');
  }
  // Beside the heart: the reindeer stable to the west and the sleigh yard to the east.
  const hc = { cx: Math.floor(sq0.x / c.size), cz: Math.floor(sq0.z / c.size) };
  const besideHeart = c.cz === hc.cz && Math.abs(c.cx - hc.cx) === 1 ? c.cx - hc.cx : 0;
  function registerShop(h: House) {
    if (h.kind === 'cottage' || h.kind === 'santa') return;
    const d = doorPlace(h.door);
    w.places[`shop_${h.kind}`] ??= d;
    if (h.kind === 'bakery') w.places.bakery ??= d;
    if (h.kind === 'post') w.places.post ??= d;
    if (h.kind === 'workshop' || h.kind === 'repair' || h.kind === 'toys') w.places.hall ??= d;
  }
  // Out where the village thins, sometimes a lake: houses and trees keep clear of it.
  if (!heart && !besideHeart && plan.village(c.x, c.z) < 0.5 && r.chance(0.35)) {
    const lk = { x: c.x + r.range(-6, 6), z: c.z + r.range(-6, 6), rx: r.range(9, 13), rz: r.range(5.5, 8) };
    if (!plan.inCanal(lk.x, lk.z, lk.rx + 2)) {
      c.ground.styles[1] = { add: [60, 46, 30], decay: 0.007 };
      paintPond(c, lk);
      w.places.pond = lk;
      w.block(lk.x, lk.z, lk.rx * 1.1, lk.rz * 1.15);
    }
  }
  let bare = !w.places.bare && r.chance(0.6);
  for (let j = jRange[0]; j <= jRange[1]; j++) for (const sideZ of [-1, 1]) {
    let x = c.x0 + r.range(0.5, 2.5);
    let prev: (House & { front: number }) | null = null;
    let off = 0;
    while (x < x1) {
      if (sideZ > 0 && !plan.southRow(j, x)) {
        x += 2;
        prev = null;
        continue;
      }
      const v = plan.village(x, plan.zAt(j, x));
      const kind = pickKind(r, v, plan.high(j, x) && sideZ < 0, specials);
      const special = SPECIALS.includes(kind);
      const sz = special ? specialSize(kind as Special) : houseSize(r, kind as Kind);
      const hx = x + sz.w / 2;
      if (hx + sz.w / 2 > x1 - 0.5) break;
      const zl = plan.zAt(j, hx);
      if (!prev || prev.x + prev.w / 2 < x - 0.1) off = r.range(0, 0.8); // terraced houses share a building line
      // North rows face the lane; south rows turn their backs to it (doors still face us).
      const front = sideZ < 0 ? zl - 2.2 - off : zl + 2.1 + off + sz.d;
      const hz = front - sz.d / 2;
      const n = plan.near(hx, zl - 0.5);
      const ok =
        own(hx, hz) &&
        plan.hOn(j, hx) &&
        Math.abs(hx - n.xl) > sz.w / 2 + 2.4 &&
        plan.near(hx, hz).sq > Math.max(sz.w, sz.d) / 2 &&
        !plan.inPlaza(hx, hz, Math.max(sz.w, sz.d) / 2) &&
        !plan.inCanal(hx, hz, sz.w / 2 + 1.2) &&
        !plan.inCanal(hx, zl, sz.w / 2 + 1.2) &&
        v > 0.3 + r.next() * 0.15 &&
        w.isFree(hx, hz, 0.3);
      if (!ok) {
        x += r.range(1.5, 3);
        prev = null;
        continue;
      }
      const built = special ? buildSpecial(b, r, P, kind as Special, hx, hz) : buildHouse(b, r, P, hx, hz, 0, { kind: kind as Kind, ...sz, bare: bare && kind === 'cottage' });
      if (special) specials.add(kind);
      const house = { ...built, front };
      if (house.eave) bare = false;
      addHouse(house, sideZ < 0 ? zl : front + 1.2);
      registerShop(house);
      if ((kind === 'workshop' || kind === 'repair') && !w.places.sleigh) {
        const sx = hx + r.pick([-1, 1]) * 3;
        if (!plan.inRow(sx, zl + 6) && !plan.inRow(sx + 5, zl + 6) && !plan.inPlaza(sx, zl + 6, 4)) w.places.sleigh = { x: sx, z: zl + 6, rx: 3, rz: 1.5 };
      }
      // Garlands strung across the gap to the neighbour.
      const gap = x - (prev ? prev.x + prev.w / 2 : -1e9);
      if (prev && gap > 1 && gap < 4.5 && !w.places.gap && sideZ < 0 && r.chance(0.5)) {
        // Left bare: elves will come with ladders and string a garland here.
        w.places.gap = { x: x - gap / 2, z: front + 1.2, rx: 0.5, rz: 0.5, ax: prev.x + prev.w / 2 - 0.1, ay: prev.H - 0.2, az: prev.front + 0.35, bx: hx - sz.w / 2 + 0.1, by: house.H - 0.2, bz: front + 0.35 } as Place;
      } else if (prev && gap > 1 && gap < 4.5 && r.chance(0.6))
        strand(b, P, prev.x + prev.w / 2 - 0.1, prev.H - 0.2, prev.front + 0.35, hx - sz.w / 2 + 0.1, house.H - 0.2, front + 0.35, r.range(0.3, 0.7), doorN);
      prev = house;
      x = hx + sz.w / 2 + (r.chance(0.3) ? 0 : r.range(1.4, 3.8));
    }
  }

  // ---- Lamp posts along the lanes, fences along the yards ----------------------------------------
  for (let j = jRange[0]; j <= jRange[1]; j++) {
    let lit = r.chance(0.5);
    for (let x = c.x0 + r.range(1, 4); x < x1 - 0.5; x += r.range(6, 9)) {
      const z = plan.zAt(j, x) + 1.9;
      const n = plan.near(x, z);
      if (!own(x, z) || !plan.hOn(j, x) || plan.southRow(j, x) || plan.inPlaza(x, z, 1.5) || plan.inCanal(x, z, 1.5) || Math.abs(n.dv) < 2.4 || n.sq < 0.8 || !w.isFree(x, z, 0.4)) continue;
      lantern(c, b, P, x, z, (lit = !lit), r.int(0, 2));
      // A stretch of picket fence along the yard edge, now and then.
      const len = r.range(2.5, 5);
      if (r.chance(0.35) && Math.abs(plan.near(x + 1 + len, z).dv) > 2.5 && w.isFree(x + 1 + len / 2, z + 0.5, 0.3) && own(x + 1 + len, z)) {
        fence(b, x + 0.8, x + 0.8 + len, z + 0.5, r.pick([0xf6f2ee, 0x8a6a40, 0xd8303a]));
        w.block(x + 0.8 + len / 2, z + 0.5, len / 2, 0.25);
      }
    }
  }
  for (let i = iRange[0]; i <= iRange[1]; i++) {
    for (let z = c.z0 + r.range(1, 5); z < z1; z += r.range(7, 10)) {
      const x = plan.xAt(i, z) + 2.1;
      const n = plan.near(x, z);
      if (own(x, z) && plan.vOn(i, z) && Math.abs(n.dh) > 2.4 && !plan.inRow(x, z) && !plan.inPlaza(x, z, 1.5) && !plan.inCanal(x, z, 1.5) && w.isFree(x, z, 0.4)) lantern(c, b, P, x, z, r.chance(0.4), r.int(0, 2));
    }
  }

  // ---- Yards: a stable or a pond sometimes, then clutter and the odd tree ------------------------
  const yard = (rx: number, rz: number) => {
    for (let k = 0; k < 40; k++) {
      const x = c.x0 + rx + 2 + r.next() * (c.size - 2 * rx - 4);
      const z = c.z0 + rz + 2 + r.next() * (c.size - 2 * rz - 4);
      const n = plan.near(x, z);
      const sl = w.places.sleigh; // keep the sleigh yard open for landings
      if (sl && Math.abs(x - sl.x - 2) < rx + 6 && Math.abs(z - sl.z) < rz + 3) continue;
      const clear = !plan.inPlaza(x, z, Math.max(rx, rz) + 1.5) && !plan.inCanal(x, z, rx + 1.5) && !plan.inRow(x - rx, z - rz) && !plan.inRow(x + rx, z - rz) && !plan.inRow(x - rx, z + rz) && !plan.inRow(x + rx, z + rz) && !plan.inRow(x, z);
      if (clear && n.dh > rz + 2.4 && n.dh < LZ - 8.2 - rz && Math.abs(n.dv) > rx + 2.4 && n.sq > Math.max(rx, rz) + 1 && w.isFree(x, z, Math.max(rx, rz))) return { x, z };
    }
    return null;
  };
  if (besideHeart < 0) {
    const p = yard(10, 3.4);
    if (p) stable(c, b, P, p.x - 2.5, p.z, 1);
  } else if (besideHeart > 0) {
    const p = yard(5, 2.5);
    if (p) w.places.sleigh = { x: p.x - 2, z: p.z, rx: 3, rz: 1.5 };
  } else if (!heart) {
    const roll = r.next();
    if (roll < 0.18) {
      const p = yard(10, 3.4);
      if (p) stable(c, b, P, p.x - 2.5, p.z, 1);
    } else if (roll < 0.5) {
      // Ponds come in sizes: a little round one, a skating pond, or a long one filling the yard.
      const size = r.pick([[2.2, 2.0], [4.5, 2.8], [7.5, 3.2]]);
      const p = yard(size[0] + 0.5, size[1] + 0.3);
      if (p) {
        const pond = { x: p.x, z: p.z, rx: size[0] * r.range(0.9, 1.1), rz: size[1] * r.range(0.9, 1.05) };
        c.ground.styles[1] = { add: [60, 46, 30], decay: 0.007 }; // skate marks: pale scratches
        paintPond(c, pond);
        w.places.pond = pond;
        w.block(pond.x, pond.z, pond.rx * 1.12, pond.rz * 1.15);
      }
    }
  }
  // A greenhouse or a windmill in some yards (windmills out where it is open).
  if (!heart && r.chance(0.35)) {
    const kind: Special = plan.village(c.x, c.z) < 0.7 && r.chance(0.6) ? 'windmill' : 'greenhouse';
    const sz = specialSize(kind);
    const p = yard(sz.w / 2 + 0.5, sz.d / 2 + 0.5);
    if (p) {
      const s = buildSpecial(b, r, P, kind, p.x, p.z);
      w.block(p.x, p.z, s.rx, s.rz);
      if (s.sails) {
        // The sails are the one moving part: added outside the static merge and turned each frame.
        const sails = s.sails;
        c.group.add(sails);
        const speed = r.range(0.15, 0.35);
        c.acts.push({ update: (dt) => void (sails.rotation.z -= dt * speed * (0.6 + w.gust)) });
      }
    }
  }
  for (let k = 0; k < 14; k++) {
    const p = yard(1, 1);
    if (!p || r.chance(0.35)) continue;
    const rad = yardProp(b, r, noise, p.x, p.z);
    if (rad > 0) w.block(p.x, p.z, rad);
  }
  // Groves where the village thins; elsewhere only a tree here and there.
  const placed: Pt[] = [];
  for (let k = 0; k < 140; k++) {
    const x = c.x0 + r.next() * c.size;
    const z = c.z0 + r.next() * c.size;
    const v = plan.village(x, z);
    const n = plan.near(x, z);
    if (Math.abs(n.dv) < 3.8 || Math.abs(n.dh) < 3.8 || n.sq < 3.5 || plan.inRow(x, z) || plan.inPlaza(x, z, 3) || plan.inCanal(x, z, 2)) continue;
    if (r.next() > 0.03 + smoothstep(0.7, 0.3, v) * 0.85 || !w.isFree(x, z, 1.4)) continue;
    const sl = w.places.sleigh;
    if (sl && Math.abs(x - sl.x - 2) < 8 && Math.abs(z - sl.z) < 4) continue;
    if (placed.some((q) => Math.hypot(q.x - x, q.z - z) < 2)) continue;
    placed.push({ x, z });
    const rad = addTree(b, r, noise, x, z, v > 0.5 ? 0.75 : 1);
    if (rad > 0) w.block(x, z, rad);
  }

  // ---- Ground: paths over the snow, then freeze the clean paint ------------------------------
  paintPaths(c, strokes, circles);
  if (plan.canal) canal(c, b, P, plan, jRange);
  if (heart) paintPlaza(c, sq0.x, sq0.z);
  c.ground.freeze();
  c.ground.reshade(0, c.ground.th, (x, z, kind) => (kind === 0 ? snowAt(noise, x * c.ground.tpu, z * c.ground.tpu, 0) : null));
  b.build(c.group);

  // ---- Chimney smoke, one job for the whole chunk --------------------------------------------
  if (chimneys.length) {
    const smoke = new Smoke(c.group, r, chimneys.length, 12);
    chimneys.forEach((p) => smoke.add(p));
    c.acts.push({ update: (dt) => smoke.update(dt, 0.6 + w.gust * 5, w.night) });
  }

  // ---- Life: the director sizes it to the viewer's "people" setting and keeps it changing ----
  c.populate();
}

/**
 * The frozen canal through this chunk: stone banks, ice with skate scratches
 * (surface 1), little arched bridges where lanes cross, lanterns along one bank.
 */
function canal(c: Chunk, b: Builder, P: Palette, plan: Plan, jRange: number[]) {
  const cn = plan.canal!;
  const g = c.ground;
  const w = c.world;
  const pts: Pt[] = [];
  for (let z = c.z0 - 4; z <= c.z0 + c.size + 4; z += 1) pts.push({ x: cn.x(z), z });
  if (!pts.some((p) => p.x > c.x0 - 6 && p.x < c.x0 + c.size + 6)) return;
  const draw = (cv: CanvasRenderingContext2D, width: number, style: string) => {
    cv.strokeStyle = style;
    cv.lineWidth = width * g.tpu;
    cv.lineCap = 'butt';
    cv.beginPath();
    pts.forEach((p, i) => (i ? cv.lineTo(g.tx(p.x), g.ty(p.z)) : cv.moveTo(g.tx(p.x), g.ty(p.z))));
    cv.stroke();
  };
  draw(g.ctx, cn.w + 1.2, 'rgb(150,148,162)'); // stone banks
  draw(g.ctx, cn.w + 0.7, 'rgb(236,240,252)'); // snow on the coping
  draw(g.ctx, cn.w, 'rgb(160,192,220)');
  draw(g.ctx, cn.w * 0.5, 'rgba(190,214,236,0.8)'); // paler middle where the ice is smooth
  // The ice texels take the skating style.
  const mask = document.createElement('canvas');
  mask.width = g.tw;
  mask.height = g.th;
  const mc = mask.getContext('2d', { willReadFrequently: true })!;
  draw(mc, cn.w, '#000');
  const a = mc.getImageData(0, 0, g.tw, g.th).data;
  for (let i = 0; i < g.surface.length; i++) if (a[i * 4 + 3] > 128) g.surface[i] = 1;
  g.styles[1] = { add: [60, 46, 30], decay: 0.007 };
  const inside = pts.filter((p) => p.z > c.z0 + 1 && p.z < c.z0 + c.size - 1 && p.x > c.x0 && p.x < c.x0 + c.size);
  if (inside.length > 10) w.places.canal = { x: inside[0].x, z: inside[0].z, rx: cn.w / 2, rz: 1, pts: inside } as Place;
  // Bridges where the long lanes cross.
  for (let j = jRange[0]; j <= jRange[1]; j++) {
    let x = cn.x(plan.zAt(j, cn.x(0)));
    const z = plan.zAt(j, x);
    x = cn.x(z);
    if (!plan.hOn(j, x) || !(x >= c.x0 && x < c.x0 + c.size && z >= c.z0 && z < c.z0 + c.size)) continue;
    const L = cn.w + 2;
    b.frame(x, z);
    const stone = 0xb0aab4;
    for (let i = 0; i < 5; i++) {
      const u = i / 4 - 0.5;
      const y = 0.45 * (1 - 4 * u * u); // a gentle hump
      b.box(L / 5 + 0.05, 0.3, 2.8, stone, u * (L - L / 5), y, 0).box(L / 5 + 0.05, 0.08, 2.6, SNOW_C, u * (L - L / 5), y + 0.3, 0);
      for (const s of [-1, 1]) b.box(L / 5 + 0.05, 0.5, 0.18, stone, u * (L - L / 5), y + 0.3, s * 1.35).box(L / 5 + 0.05, 0.08, 0.22, SNOW_C, u * (L - L / 5), y + 0.8, s * 1.35);
    }
    b.box(cn.w * 0.6, 0.5, 0.4, 0x8a8494, 0, 0, 1.3).box(cn.w * 0.6, 0.5, 0.4, 0x8a8494, 0, 0, -1.3); // the arch's shadowed underside
    b.frame();
    for (const s of [-1, 1]) {
      b.frame(x + s * (L / 2 + 0.2), z + 1.55).box(0.3, 1.2, 0.3, stone, 0, 0, 0).glow(0.26, 0.3, 0.26, P.lantern, 0, 1.2, 0).box(0.34, 0.08, 0.34, SNOW_C, 0, 1.5, 0).frame();
    }
    c.lamp(x, 1.6, z + 1.8, 9, 11);
  }
  // Lanterns along the east bank.
  for (const p of inside) {
    if (Math.round(p.z) % 9 !== 0) continue;
    const lx = p.x + cn.w / 2 + 1.0;
    if (Math.abs(plan.near(lx, p.z).dh) < 2.6 || plan.inRow(lx, p.z) || !w.isFree(lx, p.z, 0.5)) continue;
    lantern(c, b, P, lx, p.z, false, 1);
  }
}
const SNOW_C = 0xeef2ff;
