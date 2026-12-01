// The chunk builder. The whole village was planned up front (plan.ts); a
// chunk only asks the plan for its own share (houses, trees, lamps, fences,
// fields, bridges...) and builds that, painting the ground under everything
// that crosses it (lanes, the stream, fields, greens, ponds, the square). Every
// object is built from its own seed, so chunk order never changes anything.
import * as THREE from 'three';
import { RNG, Noise2D, fbm } from '../../engine/rng';
import type { Chunk } from '../../engine/chunks';
import type { Place } from '../../engine/world';
import { Builder, Palette, makePalette, setPalette, Smoke } from './props';
import { buildHouse, addTree, SNOW, type House, type Door, type Kind } from './houses';
import { lantern, stable, strand, yardProp } from './landmarks';
import { buildPlaza, paintPlaza } from './square';
import { buildSpecial, type Special } from './specials';
import { C, HEART, CHUNK, isSpecial, type Village, type Pt, type Item, type Field } from './plan';

export { HEART };

/** Snow colour at a world texel; `shift` slides the drifts downwind over time. */
export function snowAt(noise: Noise2D, gx: number, gy: number, shift: number): [number, number, number] {
  const n = fbm(noise, (gx - shift) / 130, gy / 130, 4);
  const m = noise(gx / 8, gy / 8); // fine grain stays put; only the big drifts move
  const k = ((Math.imul(gx | 0, 73856093) ^ Math.imul(gy | 0, 19349663)) >>> 0) / 4294967296;
  if (k < 0.0012) return [255, 255, 255];
  const s = 0.86 + 0.12 * n + (m - 0.5) * 0.04 + (k - 0.5) * 0.02;
  return [226 * s, 232 * s, 250 * Math.min(1, s + 0.06)];
}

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
  trace(g.ctx, 0.8, 'rgb(200,208,232)');
  trace(g.ctx, 0, 'rgba(246,240,232,0.95)');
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



// ---- Places activities use ----------------------------------------------------------------

/** A stretch of lane as a place: x, z is its start; pts run along it. */
export type LanePlace = Place & { pts: Pt[] };
/** A door as a place: the threshold plus the step out in front of it (dx, dz). */
export type DoorPlace = Place & Door;
const doorPlace = (d: Door): DoorPlace => ({ ...d, rx: 0.6, rz: 0.6 });
/** All door places of a world (door0, door1, ...). */
export const doorsOf = (places: Record<string, Place>) => Object.keys(places).filter((k) => k.startsWith('door')).map((k) => places[k] as DoorPlace);

// ---- Small builders for the plan's items ------------------------------------------------------

const IRON = 0x2a2a3a;

/** A run of fence between two points: picket, hedge, split rail, or a low stone wall. */
function run(b: Builder, r: RNG, kind: string, x1: number, z1: number, x2: number, z2: number) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  if (len < 0.3) return;
  const a = Math.atan2(z2 - z1, x2 - x1);
  const ry = -a; // a box's local x runs along the fence
  const mx = (x1 + x2) / 2;
  const mz = (z1 + z2) / 2;
  b.frame();
  if (kind === 'hedge') {
    b.box(len, 0.7, 0.6, r.pick([0x2f5a3e, 0x2a4e36]), mx, 0, mz, ry).box(len, 0.12, 0.5, SNOW, mx, 0.7, mz, ry);
  } else if (kind === 'wall' || kind === 'stone') {
    for (let s = 0; s < len; s += 0.9) {
      const u = (s + 0.45) / len;
      b.box(Math.min(0.9, len - s), r.range(0.5, 0.7), 0.5, r.pick([0x9a9aa6, 0x8a8a94, 0xa8a49a]), x1 + (x2 - x1) * u, 0, z1 + (z2 - z1) * u, ry);
    }
    b.box(len, 0.1, 0.45, SNOW, mx, 0.68, mz, ry);
  } else if (kind === 'rail') {
    const wood = r.pick([0x6a4428, 0x7a5232]);
    for (let s = 0; s <= len + 0.01; s += Math.max(1.6, len / Math.ceil(len / 2.2))) {
      const u = s / len;
      b.box(0.16, 1.1, 0.16, wood, x1 + (x2 - x1) * u, 0, z1 + (z2 - z1) * u).box(0.2, 0.08, 0.2, SNOW, x1 + (x2 - x1) * u, 1.1, z1 + (z2 - z1) * u);
    }
    b.box(len, 0.1, 0.08, wood, mx, 0.45, mz, ry).box(len, 0.1, 0.08, wood, mx, 0.85, mz, ry, 0.03);
  } else {
    const c = r.pick([0xf6f2ee, 0xf6f2ee, 0xd8303a, 0x8a6a40]);
    for (let s = 0; s <= len; s += 0.4) {
      const u = s / len;
      b.box(0.12, 0.8, 0.06, c, x1 + (x2 - x1) * u, 0, z1 + (z2 - z1) * u, ry).box(0.14, 0.06, 0.1, SNOW, x1 + (x2 - x1) * u, 0.8, z1 + (z2 - z1) * u, ry);
    }
    b.box(len, 0.08, 0.05, c, mx, 0.25, mz, ry).box(len, 0.08, 0.05, c, mx, 0.58, mz, ry);
  }
}

/** A humped stone bridge carrying a lane over the frozen stream, lanterns at the ends. */
function bridge(c: Chunk, b: Builder, P: Palette, it: Item) {
  const L = (it.s ?? 4) + 2.4;
  const h = it.rot ?? 0;
  b.frame(it.x, it.z, -h);
  const stone = 0xb0aab4;
  for (let i = 0; i < 5; i++) {
    const u = i / 4 - 0.5;
    const y = 0.45 * (1 - 4 * u * u);
    b.box(L / 5 + 0.05, 0.3, 2.8, stone, u * (L - L / 5), y, 0).box(L / 5 + 0.05, 0.08, 2.6, SNOW, u * (L - L / 5), y + 0.3, 0);
    for (const s of [-1, 1]) b.box(L / 5 + 0.05, 0.5, 0.18, stone, u * (L - L / 5), y + 0.3, s * 1.35).box(L / 5 + 0.05, 0.08, 0.22, SNOW, u * (L - L / 5), y + 0.8, s * 1.35);
  }
  for (const s of [-1, 1]) b.box(0.3, 1.2, 0.3, stone, s * (L / 2 + 0.2), 0, 1.5).glow(0.26, 0.3, 0.26, P.lantern, s * (L / 2 + 0.2), 1.2, 1.5).box(0.34, 0.08, 0.34, SNOW, s * (L / 2 + 0.2), 1.5, 1.5);
  b.frame();
  c.lamp(it.x, 1.6, it.z + 1.6, 8, 10);
}

/** The village gate over the road: candy-striped posts, an arch, a board with gold letters. */
function gate(b: Builder, P: Palette, it: Item) {
  const h = it.rot ?? 0;
  const half = (it.s ?? 2.8) / 2 + 0.7;
  const nx = -Math.sin(h);
  const nz = Math.cos(h);
  b.frame();
  for (const s of [-1, 1]) {
    const px = it.x + nx * half * s;
    const pz = it.z + nz * half * s;
    for (let y = 0; y < 3.6; y += 0.3) b.box(0.36, 0.3, 0.36, (y / 0.3) % 2 < 1 ? 0xd8303a : 0xf6f2ee, px, y, pz);
    b.glow(0.4, 0.4, 0.4, P.gold, px, 3.6, pz).box(0.5, 0.1, 0.5, SNOW, px, 4.0, pz);
    // Split-rail wings running off from each post.
    run(b, new RNG(it.seed + s), 'rail', px + nx * s * 0.4, pz + nz * s * 0.4, px + nx * s * 6, pz + nz * s * 6);
  }
  b.frame(it.x, it.z, -h);
  b.box(0.3, 0.3, half * 2 + 0.4, 0x7a2a2a, 0, 3.3, 0).box(0.3, 0.1, half * 2 + 0.4, SNOW, 0, 3.6, 0);
  b.frame(it.x, it.z, 0);
  b.box(3.2, 0.8, 0.1, 0x2f5a3e, 0, 3.75, 0).box(3.3, 0.08, 0.12, 0xe0b040, 0, 4.55, 0).box(3.3, 0.08, 0.12, 0xe0b040, 0, 3.7, 0);
  for (let i = 0; i < 9; i++) if (i !== 5) b.glow(0.22, 0.34, 0.06, P.gold, -1.28 + i * 0.32, 3.97, 0.08);
  b.frame();
}

/** A signpost: a pole with arrow boards pointing different ways, snow on top. */
function signpost(b: Builder, it: Item) {
  const r = new RNG(it.seed);
  b.frame(it.x, it.z);
  b.box(0.16, 2.6, 0.16, 0x6a4428, 0, 0, 0).box(0.26, 0.1, 0.26, SNOW, 0, 2.6, 0);
  for (let i = 0; i < 3; i++) b.box(1.2, 0.26, 0.06, r.pick([0xf0e8d0, 0xd8303a, 0x2f7a4a]), 0.4 * (i % 2 ? -1 : 1), 1.6 + i * 0.32, 0, r.range(-0.8, 0.8));
  b.frame();
}

function haystack(b: Builder, it: Item) {
  b.geo(new THREE.CylinderGeometry(0.8, 0.9, 1.0, 8).translate(it.x, 0.5, it.z), 0xd8b860);
  b.geo(new THREE.ConeGeometry(0.9, 0.8, 8).translate(it.x, 1.4, it.z), 0xc8a850);
  b.geo(new THREE.ConeGeometry(0.6, 0.5, 8).translate(it.x, 1.6, it.z), SNOW);
}

/** A snowman standing guard over a field: stick arms, a battered hat, a scarf. */
function scarecrow(b: Builder, it: Item) {
  const r = new RNG(it.seed);
  b.frame(it.x, it.z, r.range(-0.4, 0.4));
  b.box(0.9, 0.8, 0.9, SNOW, 0, 0, 0).box(0.66, 0.6, 0.66, SNOW, 0, 0.75, 0).box(0.46, 0.44, 0.46, SNOW, 0, 1.33, 0);
  b.box(1.8, 0.06, 0.06, 0x5a3a24, 0, 1.15, 0, 0, 0.2).box(0.7, 0.12, 0.7, r.pick([0xd8303a, 0x2f7a4a, 0x6a4a7a]), 0, 1.3, 0);
  b.box(0.6, 0.08, 0.6, 0x3a2a22, 0, 1.77, 0).box(0.36, 0.4, 0.36, 0x3a2a22, 0, 1.8, 0).box(0.08, 0.08, 0.28, 0xe87a2a, 0, 1.5, 0.3);
  b.frame();
}

/** The middle of a green: an old stone well with a little roof, and a bench. */
function well(b: Builder, it: Item) {
  b.frame(it.x, it.z);
  b.geo(new THREE.CylinderGeometry(0.8, 0.85, 0.8, 8).translate(it.x, 0.4, it.z), 0x9a9aa6);
  b.geo(new THREE.CylinderGeometry(0.65, 0.65, 0.06, 8).translate(it.x, 0.82, it.z), 0x2a3040);
  for (const s of [-1, 1]) b.box(0.12, 1.8, 0.12, 0x6a4428, s * 0.75, 0.6, 0);
  b.box(2.0, 0.12, 1.2, 0x7a2a2a, 0, 2.3, 0).box(1.9, 0.1, 1.0, SNOW, 0, 2.42, 0).box(0.3, 0.3, 0.3, 0x8a6a40, 0.1, 1.2, 0);
  b.box(1.8, 0.14, 0.5, 0x6a4428, 0, 0.45, 2.0).box(0.12, 0.45, 0.4, IRON, -0.7, 0, 2.0).box(0.12, 0.45, 0.4, IRON, 0.7, 0, 2.0).box(1.7, 0.08, 0.4, SNOW, 0, 0.6, 2.0);
  b.frame();
}

/**
 * Paint a field into the ground: snowy furrows, allotment beds, or smooth
 * pasture, clipped to its turned rectangle. Fields are their own surface so
 * the drifting-snow repaint leaves them alone.
 */
function paintField(c: Chunk, f: Field) {
  const g = c.ground;
  const cv = g.ctx;
  const r = new RNG(f.seed);
  const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, d]) => {
    const x = (a * f.w) / 2;
    const z = (d * f.d) / 2;
    return { x: f.x + x * Math.cos(f.rot) + z * Math.sin(f.rot), z: f.z - x * Math.sin(f.rot) + z * Math.cos(f.rot) };
  });
  g.markSurface(4, cs);
  cv.save();
  g.outline(cs);
  cv.clip();
  cv.translate(g.tx(f.x), g.ty(f.z));
  cv.rotate(-f.rot);
  const W = f.w * g.tpu;
  const D = f.d * g.tpu;
  cv.fillStyle = f.kind === 'pasture' ? 'rgb(236,240,252)' : 'rgb(222,228,246)';
  cv.fillRect(-W / 2, -D / 2, W, D);
  if (f.kind === 'furrow') {
    // Ridges of snow over the ploughed rows: a shadowed line and a bright one.
    for (let y = -D / 2 + 2; y < D / 2; y += 5) {
      cv.fillStyle = 'rgba(176,186,216,0.9)';
      cv.fillRect(-W / 2, y, W, 1);
      cv.fillStyle = 'rgba(250,252,255,0.95)';
      cv.fillRect(-W / 2, y + 1, W, 2);
    }
  } else if (f.kind === 'allot') {
    for (let x = -W / 2 + 4; x < W / 2 - 10; x += 14)
      for (let y = -D / 2 + 4; y < D / 2 - 8; y += 12) {
        cv.fillStyle = r.chance(0.5) ? 'rgba(150,140,150,0.8)' : 'rgba(200,206,228,0.9)';
        cv.fillRect(x, y, 10, 8);
        cv.fillStyle = 'rgba(248,250,255,0.9)';
        cv.fillRect(x, y, 10, 2);
      }
  } else {
    for (let i = 0; i < 40; i++) {
      cv.fillStyle = 'rgba(214,222,242,0.5)';
      cv.fillRect(r.range(-W / 2, W / 2), r.range(-D / 2, D / 2), r.int(3, 10), r.int(1, 3));
    }
  }
  cv.restore();
  g.styles[4] = { mul: [0.8, 0.84, 0.94], decay: 0.02 };
}

/** The fence or wall round a field, with a gap for the gate on one side. */
function fieldFence(b: Builder, f: Field) {
  if (!f.fence) return;
  const r = new RNG(f.seed ^ 0x77);
  const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, d]) => {
    const x = (a * f.w) / 2;
    const z = (d * f.d) / 2;
    return { x: f.x + x * Math.cos(f.rot) + z * Math.sin(f.rot), z: f.z - x * Math.sin(f.rot) + z * Math.cos(f.rot) };
  });
  const gateSide = r.int(0, 3);
  for (let i = 0; i < 4; i++) {
    const a = cs[i];
    const e = cs[(i + 1) % 4];
    if (i === gateSide) {
      run(b, r, f.fence, a.x, a.z, a.x + (e.x - a.x) * 0.42, a.z + (e.z - a.z) * 0.42);
      run(b, r, f.fence, a.x + (e.x - a.x) * 0.58, a.z + (e.z - a.z) * 0.58, e.x, e.z);
    } else run(b, r, f.fence, a.x, a.z, e.x, e.z);
  }
}

// ---- One chunk ----------------------------------------------------------------------------------

export interface BuildOpts {
  village: Village;
  noise: Noise2D;
}

export function buildChunk(c: Chunk, o: BuildOpts): void {
  const { village: V, noise } = o;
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
  const own = (x: number, z: number) => x >= c.x0 && x < x1 && z >= c.z0 && z < z1;
  const near = (x: number, z: number, m: number) => x > c.x0 - m && x < x1 + m && z > c.z0 - m && z < z1 + m;
  c.ground.fillNoise(noise, r.fork(), [236, 240, 252], { speck: 0.0012 });
  c.ground.styles[2] = { mul: [0.86, 0.88, 0.94], decay: 0.05 }; // paths: faint prints that heal fast

  // Activities and wanderers pick spots through world.spot(): keep those off the houses and the ice.
  const spot0 = w.spot.bind(w);
  w.spot = (rad, rr, inset) => {
    for (let i = 0; i < 8; i++) {
      const p = spot0(rad, rr, inset);
      if (!p || (!V.onPlot(p.x, p.z, rad + 0.5) && !V.inStream(p.x, p.z, rad))) return p;
    }
    return null;
  };

  // ---- Lanes, and the longest stretch inside this chunk for things that travel along one ----------
  for (const L of V.lanes) {
    if (!L.pts.some((p) => near(p.x, p.z, 6))) continue;
    strokes.push({ pts: L.pts, w: L.w });
    if (L.kind === 'track') continue;
    let runPts: Pt[] = [];
    const flush = () => {
      const cur = w.places.lane as LanePlace | undefined;
      if (runPts.length > 14 && (!cur || runPts.length > cur.pts.length)) w.places.lane = { x: runPts[0].x, z: runPts[0].z, rx: 1, rz: 1, pts: runPts } as LanePlace;
      runPts = [];
    };
    for (const p of L.pts) {
      if (own(p.x, p.z) && near(p.x, p.z, -2) && !V.inPlaza(p.x, p.z, 1)) runPts.push(p);
      else flush();
    }
    flush();
  }
  for (const g of V.greens) if (near(g.x, g.z, g.r + 2)) circles.push(g);

  let doorN = 0;
  // ---- The square, if it is here -----------------------------------------------------------------
  const heart = own(C.x, C.z + 5);
  if (heart) {
    const out = buildPlaza(c, b, P, C.x, C.z, r.chance(0.5) ? 1 : -1, () => C.z);
    for (const { house } of out.houses) addHouse(house, null);
  }

  // ---- Houses whose plots fall in this chunk; every plot overlapping it is an obstacle here --------
  function addHouse(h: House, path: Pt | null) {
    w.places[`door${doorN++}`] = doorPlace(h.door);
    if (h.eave) w.places.bare ??= Object.assign(doorPlace(h.door), { eave: h.eave });
    chimneys.push(...h.chimneys);
    if (h.lamp) c.lamp(h.lamp.x, h.lamp.y, h.lamp.z, h.lamp.power, h.lamp.reach);
    if (path) strokes.push({ pts: [{ x: h.door.x, z: h.door.z }, { x: h.door.x + h.door.dx, z: h.door.z + h.door.dz }, path], w: 1.2 });
    if (h.kind !== 'cottage' && h.kind !== 'santa') {
      const d = doorPlace(h.door);
      w.places[`shop_${h.kind}`] ??= d;
      if (h.kind === 'bakery') w.places.bakery ??= d;
      if (h.kind === 'post') w.places.post ??= d;
      if (h.kind === 'workshop' || h.kind === 'repair' || h.kind === 'toys') w.places.hall ??= d;
    }
  }
  for (let dx = -1; dx <= 1; dx++)
    for (let dz = -1; dz <= 1; dz++)
      for (const pl of V.plotsIn(c.cx + dx, c.cz + dz)) {
        const rad = Math.hypot(pl.w, pl.d) / 2;
        if (!near(pl.x, pl.z, rad)) continue;
        const ca = Math.abs(Math.cos(pl.rot));
        const sa = Math.abs(Math.sin(pl.rot));
        w.block(pl.x, pl.z, (pl.w * ca + pl.d * sa) / 2 + 0.1, (pl.w * sa + pl.d * ca) / 2 - 0.25);
        if (dx || dz) continue;
        const pr = new RNG(pl.seed);
        if (isSpecial(pl.kind)) {
          const s = buildSpecial(b, pr, P, pl.kind as Special, pl.x, pl.z);
          chimneys.push(...s.chimneys);
          if (s.lamp) c.lamp(s.lamp.x, s.lamp.y, s.lamp.z, s.lamp.power, s.lamp.reach);
          w.places[`door${doorN++}`] = doorPlace(s.door);
          if (s.sails) {
            const sails = s.sails;
            c.group.add(sails);
            const speed = pr.range(0.15, 0.35);
            c.acts.push({ update: (dt) => void (sails.rotation.z -= dt * speed * (0.6 + w.gust)) });
          }
          continue;
        }
        const h = buildHouse(b, pr, P, pl.x, pl.z, pl.rot, { kind: pl.kind as Kind, w: pl.w, d: pl.d, bare: pl.bare, palette: pl.district.palette, storeys: [pl.storeys] });
        addHouse(h, pl.path);
      }

  // ---- The plan's small things in this chunk -------------------------------------------------------
  for (const it of V.itemsIn(c.cx, c.cz)) {
    const ir = new RNG(it.seed);
    switch (it.kind) {
      case 'tree': {
        const rad = addTree(b, ir, noise, it.x, it.z, it.s ?? 1);
        if (rad > 0) w.block(it.x, it.z, rad);
        break;
      }
      case 'lamp':
        lantern(c, b, P, it.x, it.z, ir.chance(0.45), it.s ?? 0);
        break;
      case 'prop': {
        const rad = yardProp(b, ir, noise, it.x, it.z);
        if (rad > 0) w.block(it.x, it.z, rad);
        break;
      }
      case 'fence':
      case 'hedge':
      case 'rail':
      case 'wall':
        run(b, ir, it.kind, it.x, it.z, it.x2!, it.z2!);
        break;
      case 'garland':
        strand(b, P, it.x, it.y!, it.z, it.x2!, it.y2!, it.z2!, ir.range(0.3, 0.6), it.seed & 7);
        break;
      case 'gap':
        // Left bare for elves with ladders; a second one in the same chunk just gets its garland.
        if (!w.places.gap) w.places.gap = { x: (it.x + it.x2!) / 2, z: (it.z + it.z2!) / 2 + 1.2, rx: 0.5, rz: 0.5, ax: it.x, ay: it.y, az: it.z, bx: it.x2, by: it.y2, bz: it.z2 } as Place;
        else strand(b, P, it.x, it.y!, it.z, it.x2!, it.y2!, it.z2!, 0.45, 3);
        break;
      case 'bridge':
        bridge(c, b, P, it);
        break;
      case 'gate':
        gate(b, P, it);
        c.lamp(it.x, 3.6, it.z + 1, 10, 12);
        break;
      case 'sign':
        signpost(b, it);
        break;
      case 'haystack':
        haystack(b, it);
        w.block(it.x, it.z, 0.9);
        break;
      case 'scarecrow':
        scarecrow(b, it);
        w.block(it.x, it.z, 0.6);
        break;
      case 'well':
        well(b, it);
        w.block(it.x, it.z, 1.0);
        w.places.green ??= { x: it.x, z: it.z + 3, rx: 3, rz: 2 };
        break;
    }
  }

  // ---- Fields, ponds, the stream, the stables, the sleigh yard, the sledding slope ------------------
  for (const f of V.fields) {
    if (!near(f.x, f.z, Math.hypot(f.w, f.d) / 2 + 2)) continue;
    paintField(c, f);
    if (own(f.x, f.z)) fieldFence(b, f);
  }
  for (const p of V.ponds) {
    if (!near(p.x, p.z, p.rx + 3)) continue;
    c.ground.styles[1] = { add: [60, 46, 30], decay: 0.007 }; // skate marks: pale scratches
    paintPond(c, p);
    if (own(p.x, p.z)) {
      w.places.pond = { ...p };
      w.block(p.x, p.z, p.rx * 1.1, p.rz * 1.15);
    }
  }
  if (V.stream && V.stream.pts.some((p) => near(p.x, p.z, 6))) paintStream(c, V);
  if (V.stable && own(V.stable.x, V.stable.z)) stable(c, b, P, V.stable.x - 2.5, V.stable.z, 1);
  if (V.sleigh && own(V.sleigh.x, V.sleigh.z)) w.places.sleigh = { x: V.sleigh.x, z: V.sleigh.z, rx: 3, rz: 1.5 };
  if (V.slope && own(V.slope.x, V.slope.z)) w.places.slope = { x: V.slope.x, z: V.slope.z, rx: 6, rz: 4 };

  // ---- Ground: paths, the stream and fields painted; then the square; freeze; drifts ------------
  paintPaths(c, strokes, circles);
  if (heart) paintPlaza(c, C.x, C.z);
  c.ground.freeze();
  c.ground.reshade(0, c.ground.th, (x, z, kind) => (kind === 0 ? snowAt(noise, x * c.ground.tpu, z * c.ground.tpu, 0) : null));
  b.build(c.group);

  if (chimneys.length) {
    const smoke = new Smoke(c.group, r, chimneys.length, 12);
    chimneys.forEach((p) => smoke.add(p));
    c.acts.push({ update: (dt) => smoke.update(dt, 0.6 + w.gust * 5, w.night) });
  }
  c.populate();
}

/** The frozen stream through this chunk: stone banks, ice that takes skate scratches (surface 1). */
function paintStream(c: Chunk, V: Village) {
  const s = V.stream!;
  const g = c.ground;
  const draw = (cv: CanvasRenderingContext2D, width: number, style: string) => {
    cv.strokeStyle = style;
    cv.lineWidth = width * g.tpu;
    cv.lineCap = 'butt';
    cv.beginPath();
    s.pts.forEach((p, i) => (i ? cv.lineTo(g.tx(p.x), g.ty(p.z)) : cv.moveTo(g.tx(p.x), g.ty(p.z))));
    cv.stroke();
  };
  draw(g.ctx, s.w + 1.2, 'rgb(150,148,162)');
  draw(g.ctx, s.w + 0.7, 'rgb(236,240,252)');
  draw(g.ctx, s.w, 'rgb(160,192,220)');
  draw(g.ctx, s.w * 0.5, 'rgba(190,214,236,0.8)');
  const mask = document.createElement('canvas');
  mask.width = g.tw;
  mask.height = g.th;
  const mc = mask.getContext('2d', { willReadFrequently: true })!;
  draw(mc, s.w, '#000');
  const a = mc.getImageData(0, 0, g.tw, g.th).data;
  for (let i = 0; i < g.surface.length; i++) if (a[i * 4 + 3] > 128) g.surface[i] = 1;
  g.styles[1] = { add: [60, 46, 30], decay: 0.007 };
  const inside = s.pts.filter((p) => p.z > c.z0 + 1 && p.z < c.z0 + c.size - 1 && p.x > c.x0 + 1 && p.x < c.x0 + c.size - 1 && V.rel(p.x, p.z) < 1.2);
  if (inside.length > 10) c.world.places.canal = { x: inside[0].x, z: inside[0].z, rx: s.w / 2, rz: 1, pts: inside } as Place;
}
