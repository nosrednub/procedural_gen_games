// How one winter chunk is laid out: frozen water at many scales (puddles,
// ponds, the share of a big lake), a cabin now and then, at most one small
// "vignette" (a camp, a woodshed, a bird hide, a frozen waterfall...), bridges
// where trails cross creeks, signposts at forks, then trees, bushes and the
// odd rock, all following the world-space biome so most of the land stays open.
//
// Every landmark registers a place with a FREE standing point (x, z) so the
// activities in spots.ts can find it; extra data rides on the place object.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { mesh, vcol, box } from '../../engine/kit';
import type { Chunk } from '../../engine/chunks';
import type { Obstacle } from '../../engine/world';
import { Stock, reveal } from '../../engine/stock';
import { bareTreeGeometry, coniferGeometry, rockGeometry } from '../../engine/flora';
import { Land, Site, PathPt, paintPond, ICE, BANK, PAINTED } from './land';
import { VB, SNOW_HEX, BushKind, bushGeometry, reedGeometry, birdGeometry, spruceGeometry, pineGeometry, firGeometry, snagGeometry, saplingGeometry } from './flora';

type Sp = 'spruce' | 'conifer' | 'fir' | 'pine' | 'birch' | 'oak' | 'bare' | 'snag' | 'sapling';

const SNOW = SNOW_HEX;
const BARK = [0x4b3640, 0x5a4038, 0x45383e, 0xd8d4cc]; // the last is birch
const WOOD = [0x6a4a3a, 0x5a3e30, 0x7a5a42, 0x4e3a30];
const GREY_WOOD = [0x7a7068, 0x6a625c, 0x8a7e70];
const STONE = [0x6a6a78, 0x5e5e6c, 0x76727e, 0x585866];
const HUTS = [0xb83a32, 0x2f6a8a, 0x3f7a4a, 0xd0a03a, 0x7a4a86];
const TENTS = [0xd0702a, 0x3a7a4a, 0xb83a32, 0x2f6a9a, 0xd0b03a];

type P = { x: number; z: number };

/** What index.ts lends the layout: its own builders and effects. */
export interface Builders {
  smoke(c: Chunk, top: THREE.Vector3): void;
  post(c: Chunk, x: number, z: number): void;
  cabin(c: Chunk, x: number, z: number): void;
  xmasTree(c: Chunk, x: number, z: number): void;
}

const put = (c: Chunk, vb: VB, x = 0, z = 0) => {
  if (!vb.empty) mesh(vb.geo(), vcol, x, 0, z, c.group);
};
const ring = (x: number, z: number, rx: number, rz: number, n = 24): P[] =>
  Array.from({ length: n }, (_, i) => ({ x: x + Math.cos((i / n) * 6.283) * rx, z: z + Math.sin((i / n) * 6.283) * rz }));

/** A soft painted patch (trampled snow, ash, chips) that the wind won't repaint. */
function patch(c: Chunk, x: number, z: number, rx: number, rz: number, fill: string, kind = PAINTED) {
  const g = c.ground;
  g.outline(ring(x, z, rx, rz));
  g.ctx.fillStyle = fill;
  g.ctx.fill();
  g.markSurface(kind, ring(x, z, rx, rz));
}

/** An unlit (glowing) box that is NOT merged, so it can flicker. */
function glowBox(c: Chunk, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const m = box(w, h, d, mat as THREE.MeshBasicMaterial, x, y, z, c.group);
  m.castShadow = false;
  return m;
}

/** One bush into a VB-less mesh (vcol, merged with the chunk). */
function bush(c: Chunk, r: RNG, kind: BushKind, x: number, z: number, size = r.range(0.8, 1.3)): number {
  const b = bushGeometry(r.fork(), kind, size);
  mesh(b.geometry, vcol, x, 0, z, c.group).rotation.y = r.range(0, 6.28);
  return b.radius;
}

/** Landmark bushes wait until the vignette's keep-clear area is lifted (see layout). */
let pendingBushes: (() => void)[] = [];

/** A couple of bushes tucked around a landmark (placed at the end of layout). */
function bushesAround(c: Chunk, land: Land, r: RNG, x: number, z: number, rad: number, n: number) {
  pendingBushes.push(() => placeBushes(c, land, r, x, z, rad, n));
}
function placeBushes(c: Chunk, land: Land, r: RNG, x: number, z: number, rad: number, n: number) {
  for (let i = 0; i < n * 3 && n > 0; i++) {
    const a = r.range(-Math.PI, 0.2); // mostly behind and to the sides, not in front
    const d = rad + r.range(0.6, 2);
    const bx = x + Math.cos(a) * d;
    const bz = z + Math.sin(a) * d * 0.8;
    if (!land.dry(bx, bz, 0.6) || !c.world.isFree(bx, bz, 0.6) || !inside(c, bx, bz, 1)) continue;
    const rad2 = bush(c, r, r.pick<BushKind>(['evergreen', 'twig', 'berry', 'juniper']), bx, bz);
    c.world.block(bx, bz, rad2 * 0.7);
    n--;
  }
}

const inside = (c: Chunk, x: number, z: number, m: number) => x > c.x0 + m && x < c.x0 + c.size - m && z > c.z0 + m && z < c.z0 + c.size - m;

// =====================================================================================
// The chunk
// =====================================================================================

export function layout(c: Chunk, land: Land, B: Builders): void {
  const { group: g, world: w, ground } = c;
  const r = c.rng;
  ground.fillNoise(land.noise, r.fork(), [236, 240, 252], { speck: 0.0012 });
  ground.styles[ICE] = { add: [60, 46, 30], decay: 0.007 };
  ground.styles[2] = { mul: [0.82, 0.85, 0.93], decay: 0.03 };
  ground.styles[BANK] = ground.styles[PAINTED] = ground.styles[0];
  const site = land.paint(c);
  const open = land.opening(c);
  const later: (() => void)[] = []; // 3D work that waits until the ground is frozen

  // ---- Frozen water at many scales --------------------------------------------------
  const huts: { x: number; z: number; hx: number; hz: number }[] = [];
  if (site.lake > 0.02) lakePaint(c, land, r, site, huts);
  const wantPond = open === 'pond' || (site.lake < 0.02 && r.chance(0.25));
  if (wantPond) {
    // Small round ponds are the most common; now and then a big one.
    const cls = open === 'pond' ? 'mid' : r.pick(['small', 'small', 'mid', 'mid', 'big']);
    const rx = cls === 'small' ? r.range(3, 5) : cls === 'mid' ? r.range(5.5, 8.5) : r.range(9, 12);
    const rz = rx * r.range(0.6, 0.85);
    const at = open === 'pond' ? land.openingSpot(c, r, (x, z) => land.dry(x, z, rx + 1)) : pick(c, r, rx + 3, (x, z) => land.dry(x, z, rx + 1) && land.density(x, z) < 0.5);
    if (at) pond(c, land, r, at.x, at.z, rx, rz, huts, B, later);
  }
  // Tiny ice puddles.
  if (r.chance(0.3))
    for (let i = r.int(1, 3); i > 0; i--) {
      const rad = r.range(0.8, 2.2);
      const p = pick(c, r, rad + 2, (x, z) => land.dry(x, z, rad + 0.5) && w.isFree(x, z, rad + 1));
      if (!p) continue;
      paintPond(c, p.x, p.z, rad, rad * r.range(0.6, 0.9), r);
      w.block(p.x, p.z, rad * 1.1, rad);
    }

  // ---- A cabin now and then --------------------------------------------------------------
  if (open === 'cabin' || r.chance(0.25)) {
    const p = open === 'cabin' ? land.openingSpot(c, r, (x, z) => land.dry(x, z, 6) && w.isFree(x, z, 6)) : pick(c, r, 9, (x, z) => land.dry(x, z, 6) && w.isFree(x, z, 6) && land.density(x, z) < 0.6);
    if (p) B.cabin(c, p.x, p.z);
  }

  // ---- At most one vignette ----------------------------------------------------------------
  const busy = (w.places.door ? 1 : 0) + (w.places.pond ? 1 : 0);
  const plan = r.chance(busy === 0 ? 0.48 : busy === 1 ? 0.3 : 0.15) ? planVignette(c, land, r) : null;

  ground.freeze();

  // ---- 3D -------------------------------------------------------------------------------------
  later.forEach((f) => f());
  for (const h of huts) fishHut(c, r, h.x, h.z, h.hx, h.hz, B);
  if (site.lake > 0.02) dressLake(c, land, r);
  for (const p of site.crossings) bridge(c, r, p);
  for (const p of site.forks) signpost(c, r, p);
  if (site.creek.length >= 24) {
    const p = site.creek[Math.floor(site.creek.length / 2)];
    w.places.creek = Object.assign({ x: p.x, z: p.z, rx: 1, rz: 1 }, { pts: site.creek });
  }
  if (site.trails.length > 8) {
    const p = site.trails[Math.floor(site.trails.length / 2)];
    w.places.trail = Object.assign({ x: p.x, z: p.z, rx: 1, rz: 1 }, { pts: site.trails });
  }
  if (plan) buildVignette(c, land, plan, B);
  // Dev aid: where every landmark is, by chunk (handy for finding them to look at).
  if (import.meta.env.DEV) {
    const g = globalThis as unknown as { __winterSites?: Map<string, { name: string; x: number; z: number }[]>; __winterLand?: Land };
    g.__winterLand = land;
    (g.__winterSites ??= new Map()).set(`${c.cx},${c.cz}`, Object.entries(w.places).map(([name, p]) => ({ name, x: Math.round(p.x), z: Math.round(p.z) })));
  }
  if (r.chance(0.12)) {
    const p = pick(c, r, 6, (x, z) => land.dry(x, z, 3) && w.isFree(x, z, 3) && land.density(x, z) < 0.5);
    if (p) B.xmasTree(c, p.x, p.z);
  }
  scatter(c, land, r, site);
  // The vignette's keep-clear area has done its job; its real obstacles stay.
  if (plan) w.obstacles.splice(w.obstacles.indexOf(plan.reserve), 1);
  const todo = pendingBushes;
  pendingBushes = [];
  todo.forEach((f) => f());
  void g;
}

/** A random point inside the chunk (margin m) that passes `ok`, or null. */
function pick(c: Chunk, r: RNG, m: number, ok: (x: number, z: number) => boolean, tries = 40): P | null {
  for (let i = 0; i < tries; i++) {
    const x = c.x0 + m + r.next() * (c.size - 2 * m);
    const z = c.z0 + m + r.next() * (c.size - 2 * m);
    if (ok(x, z)) return { x, z };
  }
  return null;
}

// ---- Ponds ---------------------------------------------------------------------------------

function pond(c: Chunk, land: Land, r: RNG, x: number, z: number, rx: number, rz: number, huts: { x: number; z: number; hx: number; hz: number }[], B: Builders, later: (() => void)[]) {
  const w = c.world;
  paintPond(c, x, z, rx, rz, r);
  w.places.pond = { x, z, rx, rz };
  w.block(x, z, rx * 1.18, rz * 1.18);
  // Bigger ponds may carry an ice-fishing hut near the far shore.
  if (rx > 5 && r.chance(0.3)) {
    const hx = x + r.range(-0.4, 0.4) * rx;
    const hz = z - rz * 0.55;
    huts.push({ x: hx, z: hz, hx: hx + 0.3, hz: hz + 1.7 });
    hole(c, hx + 0.3, hz + 1.7);
  }
  // A bench and maybe a lamp on the far bank (not on tiny ponds).
  if (rx < 4.5 && r.chance(0.6)) return;
  later.push(() => {
    const bx = x + r.range(-0.4, 0.4) * rx;
    const bz = z - rz * 1.25 - 1.6;
    if (!land.dry(bx, bz, 1) || !inside(c, bx, bz, 2)) return;
    const vb = new VB();
    const wood = r.pick([0x5a3a2c, 0x6a4a3a, 0x3a4a5a]);
    vb.box(2.2, 0.14, 0.7, wood, 0, 0.55, 0);
    vb.box(2.2, 0.6, 0.12, wood, 0, 0.7, -0.34);
    vb.box(0.14, 0.55, 0.6, wood, -0.9, 0, 0);
    vb.box(0.14, 0.55, 0.6, wood, 0.9, 0, 0);
    vb.box(2.0, 0.1, 0.5, SNOW, 0, 0.69, 0.05);
    mesh(vb.geo(), vcol, bx, 0, bz, c.group).rotation.y = r.range(-0.15, 0.15);
    w.block(bx, bz, 1.5, 1.0);
    w.places.bench = { x: bx, z: bz + 0.8, rx: 1, rz: 0.4 };
    if (r.chance(0.6)) B.post(c, bx + r.pick([-3, 3]), bz);
  });
}

/** A dark fishing hole in the ice with a ring of slush. */
function hole(c: Chunk, x: number, z: number) {
  const g = c.ground;
  g.outline(ring(x, z, 0.55, 0.45));
  g.ctx.fillStyle = 'rgb(232,238,250)';
  g.ctx.fill();
  g.outline(ring(x, z, 0.32, 0.26));
  g.ctx.fillStyle = 'rgb(40,58,84)';
  g.ctx.fill();
}

function fishHut(c: Chunk, r: RNG, x: number, z: number, hx: number, hz: number, B: Builders) {
  const vb = new VB();
  const col = r.pick(HUTS);
  vb.box(1.7, 1.7, 1.5, col, 0, 0, 0);
  vb.roof(2.0, 0.6, 1.9, col, 0, 1.7, 0);
  vb.box(0.6, 1.2, 0.06, 0x3a2a2a, -0.35, 0, 0.76);
  vb.box(0.4, 0.3, 0.06, 0xf0e0a0, 0.45, 0.9, 0.76);
  vb.box(0.12, 0.9, 0.12, 0x3a3a40, 0.5, 1.9, -0.3);
  vb.box(1.6, 0.25, 0.4, SNOW, 0, 0, -0.95); // drift against the back
  put(c, vb, x, z);
  c.world.block(x, z, 1.1, 1.0);
  if (r.chance(0.5)) B.smoke(c, new THREE.Vector3(x + 0.5, 2.9, z - 0.3));
  c.world.places.fishhut ??= Object.assign({ x: hx + 0.9, z: hz + 0.4, rx: 0.8, rz: 0.8 }, { hole: { x: hx, z: hz } });
}

// ---- Lakes -----------------------------------------------------------------------------------

/** Before the ground freezes: a cleared skating rink and fishing holes on the lake. */
function lakePaint(c: Chunk, land: Land, r: RNG, site: Site, huts: { x: number; z: number; hx: number; hz: number }[]) {
  const w = c.world;
  // On a vast lake there is room for more: a few rinks and huts scattered far apart.
  const big = site.lake > 0.4 && land.grandDepth(c.x, c.z) > -3;
  const iceAt = (x: number, z: number, rad: number) => {
    if (!land.onIce(x, z) || land.lake(x, z) < 0.5) return false;
    for (let a = 0; a < 6.28; a += 0.8) if (!land.onIce(x + Math.cos(a) * rad, z + Math.sin(a) * rad) || land.lake(x + Math.cos(a) * rad, z + Math.sin(a) * rad) < 0.2) return false;
    return true;
  };
  // A rink swept clear of snow: it is the chunk's `pond`, so skaters come.
  if (site.lake > 0.2 && r.chance(big ? 0.45 : 0.6)) {
    const rx = r.range(5, 7.5);
    const rz = rx * r.range(0.6, 0.75);
    const p = pick(c, r, rx + 3, (x, z) => iceAt(x, z, rx + 1.2), 60);
    if (p) {
      const g = c.ground;
      g.outline(ring(p.x, p.z, rx + 0.6, rz + 0.6, 40));
      g.ctx.fillStyle = 'rgb(244,247,255)'; // the swept snow heaped round the edge
      g.ctx.fill();
      g.outline(ring(p.x, p.z, rx, rz, 40));
      const grad = g.ctx.createRadialGradient(g.tx(p.x), g.ty(p.z), 2, g.tx(p.x), g.ty(p.z), rx * 9);
      grad.addColorStop(0, '#c8def2');
      grad.addColorStop(1, '#a8c6e4');
      g.ctx.fillStyle = grad;
      g.ctx.fill();
      w.places.pond = { x: p.x, z: p.z, rx, rz };
      w.places.rink = { x: p.x, z: p.z, rx, rz };
    }
  }
  // Ice-fishing huts, out where it is deep.
  for (let i = r.chance(big ? 0.4 : 0.55) ? r.int(1, big ? 1 : 2) : 0; i > 0; i--) {
    const p = pick(c, r, 5, (x, z) => iceAt(x, z, 2.5) && !w.within('rink', x, z, 1.4) && !huts.some((h) => Math.hypot(h.x - x, h.z - z) < 8));
    if (!p) continue;
    huts.push({ x: p.x, z: p.z, hx: p.x + 0.3, hz: p.z + 1.7 });
    hole(c, p.x + 0.3, p.z + 1.7);
  }
}

/** After the freeze: reeds at the shallow edges and a jetty; registers `lake`. */
function dressLake(c: Chunk, land: Land, r: RNG) {
  const w = c.world;
  let reeds = 0;
  for (let i = 0; i < 220 && reeds < 16; i++) {
    const x = c.x0 + 1 + r.next() * (c.size - 2);
    const z = c.z0 + 1 + r.next() * (c.size - 2);
    const v = land.lake(x, z);
    if (v < -0.3 || v > 0.12 || land.creekDist(x, z) < 1 || !w.isFree(x, z, 0.6)) continue;
    // Reeds grow in clusters along part of the shore.
    if (land.noise(x / 9 + 55, z / 9 - 14) < 0.5) continue;
    mesh(reedGeometry(r.fork()), vcol, x, 0, z, c.group);
    reeds++;
  }
  const grad = (x: number, z: number) => {
    const gx = land.lake(x + 1, z) - land.lake(x - 1, z);
    const gz = land.lake(x, z + 1) - land.lake(x, z - 1);
    const l = Math.hypot(gx, gz) || 1;
    return { gx: gx / l, gz: gz / l };
  };
  shoreScenery(c, land, r, grad);
  iceRoute(c, land, r);
  // A shore point: just on land, with the ice downhill of it.
  const shore = pick(c, r, 8, (x, z) => {
    const v = land.lake(x, z);
    if (v > -0.15 || v < -0.6 || !w.isFree(x, z, 2) || land.trailDist(x, z) < 2) return false;
    const { gx, gz } = grad(x, z);
    return land.onIce(x + gx * 6, z + gz * 6) && inside(c, x + gx * 7, z + gz * 7, 2);
  }, 80);
  if (!shore) return;
  const { gx, gz } = grad(shore.x, shore.z);
  if (r.chance(land.grandDepth(shore.x, shore.z) > -2.5 ? 0.3 : 0.5)) {
    // A small wooden jetty running out over the ice.
    const len = r.range(5, 7);
    const vb = new VB();
    const wood = r.pick(GREY_WOOD);
    const px = -gz;
    const pz = gx;
    const ry = Math.atan2(-gz, gx);
    for (let u = 0; u <= len; u += 0.3) {
      const x = shore.x + gx * u;
      const z = shore.z + gz * u;
      vb.box(0.26, 0.1, 1.5, r.chance(0.5) ? wood : SNOW, x, 0.12, z, ry);
    }
    for (let u = 0.6; u <= len; u += 1.6)
      for (const s of [-0.7, 0.7]) vb.box(0.16, 0.5, 0.16, 0x4a3e38, shore.x + gx * u + px * s, 0, shore.z + gz * u + pz * s);
    put(c, vb);
    const ex = shore.x + gx * (len - 0.8);
    const ez = shore.z + gz * (len - 0.8);
    w.places.lake = Object.assign({ x: ex, z: ez, rx: 0.8, rz: 0.8 }, { shore: { x: shore.x - gx * 2, z: shore.z - gz * 2 }, ice: { x: ex + gx * 3, z: ez + gz * 3 }, jetty: true });
  } else {
    w.places.lake = Object.assign({ x: shore.x, z: shore.z, rx: 0.8, rz: 0.8 }, { shore: { x: shore.x - gx * 2, z: shore.z - gz * 2 }, ice: { x: shore.x + gx * 5, z: shore.z + gz * 5 }, jetty: false });
  }
}

/** Is (x, z) on or by one of the vast lakes (as opposed to a lake or pond)? */
const vast = (land: Land, x: number, z: number) => land.grandDepth(x, z) > -2.5;

/**
 * The look of a shore: loose groups of conifers right at the edge, boulders at
 * the waterline (more of both round a vast lake), and a bench facing the water.
 */
function shoreScenery(c: Chunk, land: Land, r: RNG, grad: (x: number, z: number) => { gx: number; gz: number }) {
  const w = c.world;
  const onShore = (x: number, z: number, lo: number, hi: number, rad: number) => {
    const v = land.lake(x, z);
    return v > lo && v < hi && land.creekDist(x, z) > rad + 1.2 && w.isFree(x, z, rad) && land.trailDist(x, z) > rad + 1.5 && inside(c, x, z, 1.5);
  };
  // Groups of trees a little back from the ice.
  for (let gi = r.int(0, 2) + (r.chance(0.6) && land.grandDepth(c.x, c.z) > -6 ? 1 : 0); gi > 0; gi--) {
    const p = pick(c, r, 4, (x, z) => onShore(x, z, -0.95, -0.3, 1.5), 60);
    if (!p || (!vast(land, p.x, p.z) && r.chance(0.6))) continue;
    for (let i = r.int(2, 5); i > 0; i--) {
      const x = p.x + r.range(-4, 4);
      const z = p.z + r.range(-4, 4);
      if (!onShore(x, z, -1.4, -0.25, 0.9)) continue;
      const h = r.range(4.5, 9);
      const t = r.chance(0.5) ? spruceGeometry(r.fork(), h) : r.chance(0.5) ? firGeometry(r.fork(), h * 0.7) : coniferGeometry(r.fork(), h);
      mesh(t.geometry, vcol, x, 0, z, c.group).rotation.y = r.range(0, 6.28);
      w.block(x, z, 0.8);
    }
  }
  // Boulders at the waterline, singly or in twos.
  for (let i = 0; i < 40; i++) {
    const x = c.x0 + 1 + r.next() * (c.size - 2);
    const z = c.z0 + 1 + r.next() * (c.size - 2);
    if (!onShore(x, z, -0.45, -0.06, 0.8) || r.next() > (vast(land, x, z) ? 0.35 : 0.08)) continue;
    const rad = r.range(0.5, 1.3);
    mesh(rockGeometry(r.fork(), land.noise, rad, r.chance(0.4)), vcol, x, 0, z, c.group).rotation.y = r.range(0, 6.28);
    w.block(x, z, rad * 1.1);
  }
  // A bench on a vast lake's bank, facing the water; registers `lakebench`.
  if (!r.chance(0.55)) return;
  const p = pick(c, r, 6, (x, z) => vast(land, x, z) && onShore(x, z, -0.4, -0.12, 1.4) && land.onIce(x + grad(x, z).gx * 7, z + grad(x, z).gz * 7), 70);
  if (!p) return;
  const { gx, gz } = grad(p.x, p.z);
  const vb = new VB();
  const wood = r.pick(GREY_WOOD);
  vb.box(2.2, 0.14, 0.7, wood, 0, 0.55, 0);
  vb.box(2.2, 0.6, 0.12, wood, 0, 0.7, -0.34);
  vb.box(0.14, 0.55, 0.6, wood, -0.9, 0, 0);
  vb.box(0.14, 0.55, 0.6, wood, 0.9, 0, 0);
  vb.box(2.0, 0.08, 0.5, SNOW, 0, 0.69, 0.05);
  mesh(vb.geo(), vcol, p.x, 0, p.z, c.group).rotation.y = Math.atan2(gx, gz);
  w.block(p.x, p.z, 1.3, 1.0);
  w.places.lakebench = Object.assign({ x: p.x, z: p.z, rx: 1, rz: 1 }, { face: { x: gx, z: gz } });
}

/**
 * A gentle line across the ice for walkers: the longest clear chord of this
 * chunk's ice, bowed a little so nobody walks a ruler. Registers `iceroute`.
 */
function iceRoute(c: Chunk, land: Land, r: RNG) {
  const w = c.world;
  const ok = (x: number, z: number) => inside(c, x, z, 2.5) && land.onIce(x, z) && land.lake(x, z) > 0.25 && w.isFree(x, z, 0.7);
  let best: { a: P; b: P } | null = null;
  let bestLen = 0;
  for (let t = 0; t < 14; t++) {
    const x = c.x0 + 4 + r.next() * (c.size - 8);
    const z = c.z0 + 4 + r.next() * (c.size - 8);
    if (!ok(x, z)) continue;
    const a = r.range(0, Math.PI);
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let lo = 0;
    let hi = 0;
    while (lo < 60 && ok(x - dx * (lo + 2), z - dz * (lo + 2))) lo += 2;
    while (hi < 60 && ok(x + dx * (hi + 2), z + dz * (hi + 2))) hi += 2;
    if (lo + hi > bestLen) {
      bestLen = lo + hi;
      best = { a: { x: x - dx * lo, z: z - dz * lo }, b: { x: x + dx * hi, z: z + dz * hi } };
    }
  }
  if (!best || bestLen < 20) return;
  const { a, b } = best;
  const n = Math.floor(bestLen / 3);
  const nx = -(b.z - a.z) / bestLen;
  const nz = (b.x - a.x) / bestLen;
  const build = (amp: number, k: number, ph: number) => {
    const pts: PathPt[] = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const off = Math.sin(u * Math.PI * k + ph) * amp * Math.sin(u * Math.PI);
      pts.push({ x: a.x + (b.x - a.x) * u + nx * off, z: a.z + (b.z - a.z) * u + nz * off, h: 0, dx: (b.x - a.x) / bestLen, dz: (b.z - a.z) / bestLen });
    }
    return pts;
  };
  let pts = build(Math.min(3.5, bestLen * 0.08), r.pick([1, 2]), r.range(0, 6.28));
  if (!pts.every((p) => ok(p.x, p.z))) pts = build(0, 1, 0);
  const m = pts[pts.length >> 1];
  w.places.iceroute = Object.assign({ x: m.x, z: m.z, rx: 1, rz: 1 }, { pts });
}

// ---- Bridges and signposts ------------------------------------------------------------------------

function bridge(c: Chunk, r: RNG, p: PathPt) {
  const vb = new VB();
  const wood = r.pick(WOOD);
  const half = p.h + 1.4;
  const px = -p.dz;
  const pz = p.dx;
  const ry = Math.atan2(-p.dz, p.dx);
  // Planks across the trail, gently arched; rails on posts each side.
  for (let u = -half; u <= half; u += 0.32) {
    const y = 0.12 + 0.35 * Math.cos((u / half) * Math.PI * 0.5);
    vb.box(0.28, 0.1, 1.7, r.chance(0.3) ? SNOW : r.chance(0.5) ? wood : 0x5a4434, p.x + p.dx * u, y, p.z + p.dz * u, ry);
  }
  const posts: number[] = [];
  for (let u = -half; u <= half + 0.01; u += half / 2) posts.push(u);
  for (const s of [-0.85, 0.85]) {
    posts.forEach((u, i) => {
      const y = 0.12 + 0.35 * Math.cos((u / half) * Math.PI * 0.5);
      vb.box(0.14, 0.95, 0.14, wood, p.x + p.dx * u + px * s, 0, p.z + p.dz * u + pz * s);
      if (i) {
        const u0 = posts[i - 1];
        const y0 = 0.12 + 0.35 * Math.cos((u0 / half) * Math.PI * 0.5);
        const m = (u + u0) / 2;
        const len = u - u0;
        const tilt = Math.atan2(y - y0, len);
        vb.box(len + 0.1, 0.1, 0.12, wood, p.x + p.dx * m + px * s, (y + y0) / 2 + 0.75, p.z + p.dz * m + pz * s, ry, 0, tilt);
        vb.box(len + 0.1, 0.06, 0.16, SNOW, p.x + p.dx * m + px * s, (y + y0) / 2 + 0.85, p.z + p.dz * m + pz * s, ry, 0, tilt);
      }
    });
  }
  put(c, vb);
  c.world.places.bridge = Object.assign({ x: p.x, z: p.z, rx: 0.8, rz: 0.8 }, {
    a: { x: p.x - p.dx * (half + 3), z: p.z - p.dz * (half + 3) },
    b: { x: p.x + p.dx * (half + 3), z: p.z + p.dz * (half + 3) },
    dx: p.dx,
    dz: p.dz,
    half,
  });
}

function signpost(c: Chunk, r: RNG, p: PathPt) {
  const vb = new VB();
  const x = p.x + 1.7;
  const z = p.z - 1.6;
  const wood = r.pick(GREY_WOOD);
  vb.box(0.2, 2.5, 0.2, wood, 0, 0, 0);
  vb.box(0.26, 0.1, 0.26, SNOW, 0, 2.5, 0);
  const dirs = [0, Math.PI, Math.PI / 2 + r.range(-0.3, 0.3)];
  dirs.forEach((a, i) => {
    const y = 2.1 - i * 0.38;
    // A board pointing along a; its tip end is a little narrower.
    vb.box(1.1, 0.24, 0.07, r.pick([0x8a6a4a, 0x7a5a3a, 0xa08060]), Math.cos(a) * 0.55, y, -Math.sin(a) * 0.55, a);
    vb.box(1.0, 0.06, 0.1, SNOW, Math.cos(a) * 0.55, y + 0.24, -Math.sin(a) * 0.55, a);
  });
  vb.blob(0.5, SNOW, r, 0, 0, 0, 1.4, 0.4, 1.4, -2);
  put(c, vb, x, z);
  c.world.block(x, z, 0.35);
  c.world.places.signpost = Object.assign({ x: x + 0.4, z: z + 1.7, rx: 0.8, rz: 0.8 }, { post: { x, z }, fork: { x: p.x, z: p.z } });
}

// =====================================================================================
// Vignettes: small, rare, distinct places
// =====================================================================================

type Kind = 'camp' | 'woodshed' | 'wall' | 'fence' | 'hide' | 'well' | 'birdhouse' | 'giant' | 'falls' | 'shrine' | 'picnic' | 'logs';
const KINDS: { kind: Kind; weight: number; r: number; edge: boolean }[] = [
  { kind: 'camp', weight: 1.3, r: 4.5, edge: false },
  { kind: 'woodshed', weight: 1, r: 4, edge: true },
  { kind: 'wall', weight: 0.8, r: 7, edge: false },
  { kind: 'fence', weight: 1, r: 6, edge: false },
  { kind: 'hide', weight: 0.9, r: 3, edge: true },
  { kind: 'well', weight: 0.8, r: 3, edge: false },
  { kind: 'birdhouse', weight: 1, r: 2.5, edge: false },
  { kind: 'giant', weight: 0.8, r: 5, edge: false },
  { kind: 'falls', weight: 0.8, r: 5, edge: true },
  { kind: 'shrine', weight: 0.9, r: 4, edge: false },
  { kind: 'picnic', weight: 0.8, r: 3, edge: false },
  { kind: 'logs', weight: 0.7, r: 3, edge: true },
];

interface Plan {
  kind: Kind;
  x: number;
  z: number;
  r: RNG;
  reserve: Obstacle;
  /** Extra layout decided before the freeze (e.g. wall angle). */
  a: number;
}

/** Choose this chunk's vignette and its spot; paint its ground. Before freeze. */
function planVignette(c: Chunk, land: Land, r: RNG): Plan | null {
  const w = c.world;
  let t = r.next() * KINDS.reduce((s, k) => s + k.weight, 0);
  const k = KINDS.find((q) => (t -= q.weight) < 0) ?? KINDS[0];
  let best: P | null = null;
  let score = -1e9;
  for (let i = 0; i < 30; i++) {
    const x = c.x0 + k.r + 3 + r.next() * (c.size - 2 * (k.r + 3));
    const z = c.z0 + k.r + 3 + r.next() * (c.size - 2 * (k.r + 3));
    const d = land.density(x, z);
    if (d > 0.6 || !land.dry(x, z, k.r) || !w.isFree(x, z, k.r + 1)) continue;
    const s = k.edge ? -Math.abs(d - 0.35) : -d;
    if (s > score) (score = s), (best = { x, z });
  }
  if (!best) return null;
  const pr = r.fork();
  const plan: Plan = { kind: k.kind, x: best.x, z: best.z, r: pr, reserve: w.block(best.x, best.z, k.r + 1.5), a: pr.range(-0.35, 0.35) };
  const { x, z } = plan;
  // Ground first (it must be painted before the freeze).
  if (k.kind === 'camp') {
    patch(c, x + 0.6, z + 0.4, 3.4, 2.8, 'rgba(214,218,238,0.9)');
    patch(c, x + 1.2, z + 0.6, 0.75, 0.6, 'rgb(96,88,92)');
  } else if (k.kind === 'woodshed') {
    patch(c, x + 0.4, z + 2.4, 1.8, 1.3, 'rgba(220,222,238,0.9)');
    c.ground.ctx.fillStyle = 'rgb(176,140,104)';
    for (let i = 0; i < 26; i++) c.ground.ctx.fillRect(Math.round(c.ground.tx(x + 0.4 + pr.range(-1.4, 1.4))), Math.round(c.ground.ty(z + 2.4 + pr.range(-1, 1))), 1, 1);
  } else if (k.kind === 'falls') {
    const pts = ring(x, z + 0.4, 2.6, 1.6, 30);
    const g = c.ground;
    g.markSurface(BANK, ring(x, z + 0.4, 3.1, 2.0, 30));
    g.outline(ring(x, z + 0.4, 3.0, 1.95, 30));
    g.ctx.fillStyle = 'rgb(246,249,255)';
    g.ctx.fill();
    g.outline(pts);
    g.ctx.fillStyle = 'rgb(168,198,228)';
    g.ctx.fill();
    g.markSurface(ICE, pts);
  } else if (k.kind === 'well' || k.kind === 'picnic' || k.kind === 'shrine') {
    patch(c, x, z + 1.0, 2.0, 1.6, 'rgba(222,226,244,0.9)');
  }
  return plan;
}

function buildVignette(c: Chunk, land: Land, p: Plan, B: Builders) {
  const { x, z, r } = p;
  const w = c.world;
  const vb = new VB();
  const place = (name: string, sx: number, sz: number, extra: object = {}) => {
    w.places[name] = Object.assign({ x: sx, z: sz, rx: 0.8, rz: 0.8 }, extra);
  };
  switch (p.kind) {
    case 'camp': {
      // A ridge tent, a ring of stones round a fire, logs to sit on.
      const tent = r.pick(TENTS);
      const tx = x - 3.2;
      const tz = z - 1.9;
      vb.roof(2.6, 1.7, 2.3, tent, tx, 0, tz, Math.PI / 2, tent);
      vb.box(0.1, 0.05, 2.7, SNOW, tx, 1.7, tz); // snow along the ridge
      vb.roof(0.06, 1.1, 1.0, 0x2a2224, tx, 0, tz + 1.31, Math.PI / 2, 0x2a2224); // the door
      vb.box(0.5, 0.5, 0.35, r.pick([0x6a5a3a, 0x3a4a6a, 0x8a3a2a]), tx + 1.5, 0, tz + 0.6); // a pack
      const fx = x + 1.2;
      const fz = z + 0.6;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * 6.28;
        vb.blob(0.17, r.pick(STONE), r, fx + Math.cos(a) * 0.62, 0.05, fz + Math.sin(a) * 0.5, 1, 0.7, 1, 0.6);
      }
      vb.box(0.9, 0.14, 0.16, 0x3a2a24, fx, 0.04, fz, 0.6);
      vb.box(0.9, 0.14, 0.16, 0x3a2a24, fx, 0.08, fz, -0.6);
      const seats: { x: number; z: number; rot: number }[] = [];
      for (const a of [Math.PI + 0.3, -0.3, Math.PI / 2 + 0.2]) {
        const sx = fx + Math.cos(a) * 2.0;
        const sz = fz + Math.sin(a) * 1.7;
        vb.log(1.3, 0.22, r.pick(BARK.slice(0, 3)), 0xb08a60, sx, 0.22, sz, Math.PI / 2 - a);
        vb.box(1.1, 0.06, 0.2, SNOW, sx, 0.42, sz, Math.PI / 2 - a);
        seats.push({ x: sx, z: sz, rot: Math.atan2(fx - sx, fz - sz) });
      }
      put(c, vb);
      // Flames: unlit boxes that flicker; a firelight lamp after dark.
      const hot = c.glows.add(0xffb040, 0.95);
      const core = c.glows.add(0xffe08a, 1);
      const flame = (mat: THREE.Material, fw: number, fh: number, ox: number, oz: number) => {
        const m = mesh(new THREE.BoxGeometry(fw, fh, fw).translate(0, fh / 2, 0), mat, fx + ox, 0.1, fz + oz, c.group);
        m.castShadow = false; // not merged, so it can flicker
        return m;
      };
      const flames = [flame(hot, 0.36, 0.5, 0, 0), flame(hot, 0.24, 0.36, 0.18, -0.08), flame(core, 0.18, 0.3, -0.04, 0.04)];
      // The fire burns down unless somebody feeds it (campfire-gather adds logs and spent sticks).
      const fuel = { v: 1 };
      c.acts.push({
        update(dt, t) {
          fuel.v = Math.max(0.3, fuel.v - dt / 100);
          const f0 = 0.5 + 0.55 * Math.min(1.3, fuel.v);
          flames.forEach((f, i) => {
            const k = (0.75 + 0.35 * Math.sin(t * 9 + i * 2.1) * Math.sin(t * 5.3 + i)) * f0;
            f.scale.set(1, k, 1);
          });
        },
      });
      // A kindling rack (roasting sticks with a marshmallow on the tip) and a small log pile, both counted stocks.
      const rack = { x: fx - 1.0, z: fz - 1.8 };
      const pile = { x: fx + 0.9, z: fz - 1.8 };
      const rackG = new THREE.Group();
      rackG.position.set(rack.x, 0, rack.z);
      w.scene.add(rackG);
      box(0.9, 0.18, 0.18, 0x3a2a24, 0, 0, 0.12, w.scene).position.set(rack.x, 0.09, rack.z + 0.12);
      const nSticks = 4;
      for (let i = 0; i < nSticks; i++) {
        const st = new THREE.Group();
        st.position.set(-0.3 + i * 0.2, 0, 0);
        st.rotation.z = 0.16;
        box(0.05, 1.3, 0.05, 0x5a4030, 0, 0.1, 0, st);
        box(0.12, 0.12, 0.12, 0xf8f4ec, 0, 1.4, 0, st);
        rackG.add(st);
      }
      const sticks = w.addStock(new Stock({ name: 'sticks', x: rack.x, z: rack.z, cap: nSticks, low: 1, n: r.int(3, 4), stand: { x: rack.x, z: rack.z + 1.0 }, show: (n) => reveal(rackG, n), slot: (_i, o) => o.set(rack.x, 1.2, rack.z) }));
      const pileG = new THREE.Group();
      pileG.position.set(pile.x, 0, pile.z);
      w.scene.add(pileG);
      for (let i = 0; i < 6; i++) box(0.5, 0.16, 0.18, i % 2 ? 0x8a6038 : 0x6a4426, ((i % 3) - 1) * 0.2, Math.floor(i / 3) * 0.16, 0, pileG);
      const campWood = w.addStock(new Stock({ name: 'campwood', x: pile.x, z: pile.z, cap: 6, low: 1, n: r.int(3, 5), stand: { x: pile.x, z: pile.z + 0.9 }, show: (n) => reveal(pileG, n), slot: (i, o) => o.set(pile.x + ((i % 3) - 1) * 0.2, 0.1 + Math.floor(i / 3) * 0.16, pile.z) }));
      c.lamp(fx, 1.0, fz + 0.4, 16, 16, 0xff9040, false, 0.35);
      B.smoke(c, new THREE.Vector3(fx, 1.0, fz));
      w.block(fx, fz, 0.7, 0.6);
      w.block(tx, tz, 1.4, 1.4);
      place('campfire', fx, fz + 2.9, { fire: { x: fx, z: fz }, seats, fuel, sticks, campWood });
      bushesAround(c, land, r, x, z, 4, r.int(1, 2));
      break;
    }
    case 'woodshed': {
      const wood = r.pick(WOOD);
      // A lean-to: tall back, short front, a sloping snowy roof, wood stacked inside.
      vb.box(3.8, 2.4, 0.16, wood, 0, 0, -0.8);
      vb.box(0.16, 2.4, 1.6, wood, -1.85, 0, 0);
      vb.box(0.16, 2.4, 1.6, wood, 1.85, 0, 0);
      for (const sx of [-1.85, 1.85]) vb.box(0.18, 1.9, 0.18, wood, sx, 0, 0.8);
      const slope = Math.atan2(0.55, 1.8);
      vb.box(4.2, 0.12, 2.0, 0x4a3a34, 0, 2.15, 0, 0, slope);
      vb.box(4.3, 0.16, 2.05, SNOW, 0, 2.27, 0, 0, slope);
      for (let row = 0; row < 5; row++)
        for (let i = 0; i < 10; i++) {
          if (row === 4 && r.chance(0.4)) continue;
          const lx = -1.55 + i * 0.34 + (row % 2) * 0.12;
          vb.box(0.3, 0.3, 1.0, r.pick([0x5a4030, 0x6a4a38, 0x4a3628]), lx, 0.02 + row * 0.31, -0.1);
          vb.box(0.24, 0.24, 0.04, r.pick([0xc8a070, 0xb08a60, 0xd0b080]), lx, 0.05 + row * 0.31, 0.42);
        }
      // Chopping block out front, with a little heap of split wood.
      const bx = 0.4;
      const bz = 2.4;
      vb.cyl(0.4, 0.44, 0.55, 7, (_x, _y, _z, ny) => (ny > 0.9 ? 0xc8a070 : 0x4a3630), bx, 0, bz);
      for (let i = 0; i < 5; i++) vb.box(0.4, 0.14, 0.16, r.pick([0xc8a070, 0x8a6a4a]), bx - 1.4 + r.range(-0.3, 0.3), i * 0.08, bz - 0.3 + r.range(-0.3, 0.3), r.range(0, 3));
      put(c, vb, x, z);
      w.block(x, z, 2.1, 1.1);
      w.block(x + bx, z + bz, 0.45);
      place('woodshed', x + bx + 0.9, z + bz + 0.4, { block: { x: x + bx, z: z + bz }, heap: { x: x + bx - 1.4, z: z + bz - 0.3 } });
      bushesAround(c, land, r, x, z, 2.5, 1);
      break;
    }
    case 'wall':
    case 'fence': {
      // A dry-stone wall, or a split-rail fence (with a sled left leaning on it).
      const len = r.range(10, 15);
      const a = p.a;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const ry = Math.atan2(-dz, dx);
      const curve = r.range(-0.03, 0.03);
      const at = (u: number) => ({ x: x + dx * u - dz * curve * u * u, z: z + dz * u + dx * curve * u * u });
      if (p.kind === 'wall') {
        const gap = r.chance(0.5) ? r.range(-2, 2) : 99;
        for (let u = -len / 2; u < len / 2; u += 0.62) {
          if (Math.abs(u - gap) < 0.9) continue;
          const q = at(u);
          const hgt = r.int(2, 3);
          for (let k = 0; k < hgt; k++) vb.box(r.range(0.55, 0.75), r.range(0.28, 0.36), r.range(0.5, 0.65), r.pick(STONE), q.x - x + r.range(-0.05, 0.05), k * 0.3, q.z - z, ry + r.range(-0.15, 0.15));
          vb.box(0.66, 0.14, 0.7, SNOW, q.x - x, hgt * 0.3, q.z - z, ry);
          if (Math.round(u / 0.62) % 3 === 0) w.block(q.x, q.z, 0.8, 0.6);
        }
      } else {
        const wood = r.pick(GREY_WOOD);
        let prev: P | null = null;
        for (let u = -len / 2; u <= len / 2; u += 2.2) {
          const q = at(u);
          vb.box(0.18, 1.25, 0.18, wood, q.x - x, 0, q.z - z);
          vb.box(0.22, 0.08, 0.22, SNOW, q.x - x, 1.25, q.z - z);
          if (prev) {
            const m = { x: (q.x + prev.x) / 2 - x, z: (q.z + prev.z) / 2 - z };
            const rr = Math.atan2(-(q.z - prev.z), q.x - prev.x);
            vb.box(2.25, 0.12, 0.1, wood, m.x, 0.55, m.z, rr);
            vb.box(2.25, 0.12, 0.1, wood, m.x, 1.0, m.z, rr);
            vb.box(2.2, 0.06, 0.14, SNOW, m.x, 1.12, m.z, rr);
            vb.blob(0.6, SNOW, r, m.x, 0, m.z - 0.3, 1.6, 0.3, 0.8, -2);
          }
          w.block(q.x, q.z, 0.4);
          prev = q;
        }
        if (r.chance(0.65)) {
          // The sled: leaning against the near side of the fence, runners down.
          const q = at(r.range(-1.5, 1.5));
          const sz = q.z - z + 0.75;
          const sx = q.x - x;
          vb.box(0.08, 0.1, 1.6, 0x5a3a2c, sx - 0.32, 0.1, sz, ry, 0.95);
          vb.box(0.08, 0.1, 1.6, 0x5a3a2c, sx + 0.32, 0.1, sz, ry, 0.95);
          vb.box(0.74, 0.08, 1.35, r.pick([0xb5523a, 0x2f6a8a, 0x3f7a4a]), sx, 0.25, sz - 0.05, ry, 0.95);
        }
      }
      put(c, vb, x, z);
      place(p.kind, x - dz * 2.2, z + dx * 2.2, { a, len });
      break;
    }
    case 'hide': {
      // A hunter's lookout / bird hide on stilts, open to the front so we can see in.
      const wood = r.pick(WOOD);
      const H = 3.4;
      for (const sx of [-0.95, 0.95]) for (const sz of [-0.95, 0.95]) vb.box(0.2, H + 2.2, 0.2, wood, sx, 0, sz);
      vb.box(2.3, 0.18, 2.3, wood, 0, H, 0);
      vb.box(2.3, 1.1, 0.12, wood, 0, H + 0.18, -1.05);
      vb.box(0.12, 1.1, 2.1, wood, -1.05, H + 0.18, 0);
      vb.box(0.12, 1.1, 2.1, wood, 1.05, H + 0.18, 0);
      vb.box(2.3, 0.55, 0.12, wood, 0, H + 0.18, 1.05);
      vb.roof(2.7, 0.8, 2.5, wood, 0, H + 2.2, -0.15);
      // Ladder against the front.
      const tilt = Math.atan2(0.7, H);
      for (const lx of [0.3, 0.85]) vb.box(0.09, H + 0.5, 0.09, 0x6a5040, lx, 0, 1.85, 0, -tilt);
      for (let k = 1; k * 0.45 < H; k++) vb.box(0.62, 0.07, 0.09, 0x6a5040, 0.575, k * 0.45, 1.85 - (k * 0.45 * 0.7) / H);
      vb.blob(0.8, SNOW, r, 0, 0, 0, 1.8, 0.3, 1.8, -2);
      put(c, vb, x, z);
      w.block(x, z, 1.3, 1.3);
      place('hide', x + 0.6, z + 2.9, { foot: { x: x + 0.575, z: z + 2.0 }, top: { x: x + 0.575, z: z + 1.15 }, seat: { x: x - 0.25, z: z + 0.75 }, h: H });
      bushesAround(c, land, r, x, z, 2, r.int(1, 3));
      break;
    }
    case 'well': {
      vb.cyl(0.95, 1.0, 0.95, 10, (_x, _y, _z, ny) => (ny > 0.9 ? 0x223044 : r.pick(STONE)), 0, 0, 0);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * 6.28;
        vb.box(0.42, 0.1, 0.24, SNOW, Math.cos(a) * 0.88, 0.95, Math.sin(a) * 0.88, -a + Math.PI / 2);
      }
      const wood = r.pick(WOOD);
      for (const sx of [-1.0, 1.0]) vb.box(0.16, 2.3, 0.16, wood, sx, 0, 0);
      vb.roof(2.6, 0.8, 1.7, wood, 0, 2.3, 0);
      vb.box(2.0, 0.1, 0.1, 0x4a3a30, 0, 1.75, 0); // axle
      vb.box(0.08, 0.4, 0.08, 0x3a3a40, 1.12, 1.4, 0.0); // crank
      put(c, vb, x, z);
      w.block(x, z, 1.15);
      // The bucket and rope stay hanging from the axle (well-water winds them up and down).
      const hang = { by: 1.2, bucket: box(0.32, 0.32, 0.32, 0x6a5040, 0, 0, 0, w.scene), rope: new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, 1.75, z), new THREE.Vector3(x, 1.52, z)]), new THREE.LineBasicMaterial({ color: 0x8a7a60 })) };
      hang.bucket.position.set(x, hang.by, z);
      hang.rope.frustumCulled = false;
      w.scene.add(hang.rope);
      place('well', x + 0.3, z + 1.8, { centre: { x, z }, axle: 1.75, hang });
      bushesAround(c, land, r, x, z, 1.5, r.int(0, 2));
      break;
    }
    case 'birdhouse': {
      const wood = r.pick(GREY_WOOD);
      vb.box(0.16, 2.4, 0.16, wood, 0, 0, 0);
      vb.box(0.6, 0.6, 0.55, r.pick([0x8a5a3a, 0x3a6a5a, 0xb05040, 0xd8c8a0]), 0, 2.4, 0);
      vb.roof(0.75, 0.38, 0.8, 0x5a3a30, 0, 3.0, 0);
      vb.box(0.16, 0.16, 0.04, 0x1a1418, 0, 2.7, 0.28);
      vb.box(1.0, 0.06, 0.7, wood, 0, 1.6, 0); // a feeding tray
      vb.box(0.9, 0.06, 0.5, SNOW, 0, 1.66, 0);
      vb.blob(0.5, SNOW, r, 0, 0, 0, 1.4, 0.35, 1.4, -2);
      put(c, vb, x, z);
      w.block(x, z, 0.35);
      const perches = [
        { x, y: 3.38, z },
        { x: x - 0.35, y: 1.72, z },
        { x: x + 0.35, y: 1.72, z: z + 0.1 },
      ];
      birds(c, r, x, z, perches, r.int(2, 4));
      place('birdhouse', x + 0.2, z + 2.3, { post: { x, z } });
      bushesAround(c, land, r, x, z, 1.5, r.int(1, 2));
      break;
    }
    case 'giant': {
      // A lone ancient tree, much bigger than anything around it.
      let trunk = 1.0;
      if (r.chance(0.6)) {
        mesh(bareTreeGeometry(r.fork(), r.range(18, 23)), r.chance(0.2) ? BARK[3] : r.pick(BARK.slice(0, 3)), x, 0, z, c.group).rotation.y = r.range(0, 6.28);
        trunk = 0.95;
      } else {
        const { geometry, baseRadius } = coniferGeometry(r.fork(), r.range(14, 17));
        mesh(geometry, vcol, x, 0, z, c.group);
        trunk = baseRadius * 0.85;
      }
      vb.blob(1.4, SNOW, r, 0, 0, 0, 1.7, 0.3, 1.5, -2);
      put(c, vb, x, z);
      w.block(x, z, trunk);
      place('giant', x + 0.3, z + trunk + 1.6, { trunk: { x, z }, r: trunk });
      break;
    }
    case 'falls': {
      // A little cliff of rocks with a waterfall frozen down its face.
      for (let i = -3; i <= 3; i++) {
        const a = (i / 3) * 0.9;
        const rx = Math.sin(a) * 3.2;
        const rz = -1.9 - Math.cos(a) * 0.8;
        if (i !== 0) mesh(rockGeometry(r.fork(), land.noise, r.range(1.2, 1.8)), vcol, x + rx, 0, z + rz, c.group).rotation.y = r.range(0, 6);
        if (Math.abs(i) <= 2) mesh(rockGeometry(r.fork(), land.noise, r.range(1.0, 1.5)), vcol, x + rx * 0.8, 1.4, z + rz - 0.6, c.group).rotation.y = r.range(0, 6);
      }
      mesh(rockGeometry(r.fork(), land.noise, 1.6), vcol, x, 2.0, z - 3.4, c.group);
      // The ice: a column of pale blue lumps and icicles spilling into the pool.
      const ice = [0xd8eaf8, 0xb8d4ee, 0xa0c2e4, 0xf0f6ff];
      for (let y = 0; y < 3.4; y += 0.32) {
        const wdt = 0.9 + 0.5 * Math.sin(y * 1.7) + (3.4 - y) * 0.08;
        vb.box(wdt, 0.36, 0.5, r.pick(ice), r.range(-0.12, 0.12), y, -1.45 - y * 0.12);
      }
      for (let i = 0; i < 10; i++) vb.box(0.12, r.range(0.4, 1.2), 0.12, r.pick(ice), r.range(-1.6, 1.6), r.range(1.2, 2.6), -1.2 - r.range(0, 0.5));
      vb.box(1.6, 0.3, 0.9, 0xe8f2fc, 0, 0, -0.9);
      put(c, vb, x, z);
      w.block(x, z - 2.2, 3.3, 1.6);
      place('falls', x + r.range(-1, 1), z + 3.2, { pool: { x, z: z + 0.4 } });
      bushesAround(c, land, r, x, z - 1, 3.4, r.int(2, 3));
      break;
    }
    case 'shrine': {
      const light = c.glows.add(0xffc860, 0.0);
      let lx = x;
      let ly = 1.5;
      let lz = z + 0.32;
      if (r.chance(0.4)) {
        // A tiny chapel: steep roof, a bell cote over the door, a lantern on a post.
        const wall = r.pick([0xe8e0d0, 0xd8c8a8, 0xb8a890, 0xc8b8b0]);
        vb.box(3.0, 2.4, 4.0, wall, 0, 0, -0.5);
        vb.roof(4.4, 2.2, 3.6, wall, 0, 2.4, -0.5, Math.PI / 2);
        vb.box(0.9, 1.6, 0.08, 0x4a2a24, 0, 0, 1.52);
        vb.box(0.7, 1.0, 0.7, wall, 0, 3.6, 1.0);
        vb.roof(0.9, 0.6, 0.9, 0x5a4a48, 0, 4.6, 1.0, Math.PI / 2);
        vb.box(0.3, 0.3, 0.06, 0xc8a040, 0, 3.9, 1.36);
        vb.box(0.12, 1.5, 0.12, 0x2a2a30, 1.0, 0, 1.9);
        put(c, vb, x, z);
        glowBox(c, light, 0.26, 0.3, 0.26, x + 1.0, 1.5, z + 1.9);
        glowBox(c, c.glows.add(0xffc870, 0.25), 0.35, 0.7, 0.08, x - 0.9, 1.0, z + 1.52);
        lx = x + 1.0;
        lz = z + 1.9;
        w.block(x, z - 0.5, 1.8, 2.4);
        w.block(lx, lz, 0.25);
        place('shrine', lx - 0.2, lz + 1.4, { lantern: { x: lx, y: 1.5, z: lz }, chapel: true });
      } else {
        // A wayside shrine: a stone pillar with a little roof and a niche for a lantern.
        const st = r.pick(STONE);
        vb.box(0.9, 0.5, 0.8, st, 0, 0, 0);
        vb.box(0.66, 1.6, 0.6, st, 0, 0.5, 0);
        vb.box(0.42, 0.5, 0.06, 0x2a2430, 0, 1.3, 0.28);
        vb.roof(0.9, 0.45, 1.0, 0x5a4a48, 0, 2.1, 0, Math.PI / 2);
        vb.blob(0.5, SNOW, r, 0, 0, 0.3, 1.5, 0.3, 1.2, -2);
        put(c, vb, x, z);
        glowBox(c, light, 0.16, 0.22, 0.06, x, 1.4, z + 0.3);
        ly = 1.4;
        w.block(x, z, 0.6);
        place('shrine', x + 0.1, z + 1.5, { lantern: { x, y: ly + 0.6, z: lz }, chapel: false });
      }
      c.lamp(lx, ly + 0.4, lz + 0.6, 7, 10, 0xffb060);
      bushesAround(c, land, r, x, z, 2, r.int(1, 2));
      break;
    }
    case 'picnic': {
      // A picnic table half buried: thick snow on top, drifts round the legs.
      const wood = r.pick(GREY_WOOD);
      vb.box(2.1, 0.1, 0.95, wood, 0, 0.72, 0);
      vb.box(2.0, 0.28, 0.9, SNOW, 0, 0.82, 0);
      for (const s of [-0.85, 0.85]) {
        vb.box(2.1, 0.08, 0.32, wood, 0, 0.42, s);
        vb.box(2.0, 0.18, 0.3, SNOW, 0, 0.5, s);
      }
      for (const sx of [-0.8, 0.8]) vb.box(0.12, 0.72, 1.6, wood, sx, 0, 0, 0, 0, 0);
      vb.blob(0.9, SNOW, r, -0.6, 0, -0.3, 1.6, 0.45, 1.2, -2);
      vb.blob(0.8, SNOW, r, 0.9, 0, 0.2, 1.4, 0.4, 1.1, -2);
      put(c, vb, x, z);
      w.block(x, z, 1.2, 0.45);
      place('picnic', x, z + 1.9, { seat: { x: x + r.range(-0.5, 0.5), z: z + 0.85 } });
      bushesAround(c, land, r, x, z, 1.8, r.int(0, 2));
      break;
    }
    case 'logs': {
      // A stack of felled logs with snow along the top, and a sawhorse.
      const len = r.range(2.6, 3.4);
      const bark = r.pick(BARK.slice(0, 3));
      const rows = r.int(3, 4);
      for (let row = 0; row < rows; row++)
        for (let i = 0; i < rows - row + 1; i++) {
          const lz = (i - (rows - row) / 2) * 0.5;
          vb.log(len + r.range(-0.2, 0.2), 0.25, bark, 0xc8a070, 0, 0.25 + row * 0.43, lz);
        }
      vb.box(len * 0.9, 0.14, 0.5 * (2 - 0.5), SNOW, 0, 0.25 + (rows - 1) * 0.43 + 0.2, 0);
      const sx = len / 2 + 1.0;
      vb.box(0.1, 1.0, 0.1, 0x6a5040, sx, 0, -0.3, 0, 0.4);
      vb.box(0.1, 1.0, 0.1, 0x6a5040, sx, 0, 0.3, 0, -0.4);
      vb.box(0.1, 1.0, 0.1, 0x6a5040, sx + 0.8, 0, -0.3, 0, 0.4);
      vb.box(0.1, 1.0, 0.1, 0x6a5040, sx + 0.8, 0, 0.3, 0, -0.4);
      vb.log(1.4, 0.2, bark, 0xc8a070, sx + 0.4, 0.95, 0);
      put(c, vb, x, z);
      w.block(x, z, len / 2 + 0.3, 1.1);
      place('logs', x + 0.5, z + 1.9, { stack: { x, z } });
      bushesAround(c, land, r, x, z, 2, 1);
      break;
    }
  }
}

/** Songbirds round a birdhouse: they perch, peck, hop about and flit between perches. */
function birds(c: Chunk, r: RNG, x: number, z: number, perches: { x: number; y: number; z: number }[], n: number) {
  type B = { m: THREE.Mesh; x: number; y: number; z: number; mode: 0 | 1 | 2; t: number; fx: number; fy: number; fz: number; tx: number; ty: number; tz: number; u: number; dur: number };
  const list: B[] = [];
  const ground = () => ({ x: x + r.range(-1.6, 1.6), y: 0, z: z + r.range(0.4, 1.8) });
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(birdGeometry(r.fork()), vcol);
    m.castShadow = true;
    m.userData.dynamic = true;
    c.world.scene.add(m);
    const p = i < perches.length ? perches[i] : ground();
    list.push({ m, x: p.x, y: p.y, z: p.z, mode: 0, t: r.range(1, 5), fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0, u: 0, dur: 1 });
  }
  const go = (b: B, to: { x: number; y: number; z: number }, dur: number, mode: 1 | 2) => {
    Object.assign(b, { fx: b.x, fy: b.y, fz: b.z, tx: to.x, ty: to.y, tz: to.z, u: 0, dur, mode });
    b.m.rotation.y = Math.atan2(to.x - b.x, to.z - b.z);
  };
  c.acts.push({
    update(dt, t) {
      for (const b of list) {
        if (b.mode === 0) {
          b.t -= dt;
          // Peck now and then while sitting.
          b.m.rotation.x = Math.sin(t * 7 + b.fx) > 0.85 ? 0.5 : 0;
          if (b.t <= 0) {
            b.m.rotation.x = 0;
            if (b.y === 0 && r.chance(0.6)) go(b, { x: b.x + r.range(-0.5, 0.5), y: 0, z: b.z + r.range(-0.4, 0.4) }, 0.25, 1);
            else go(b, r.chance(0.5) ? r.pick(perches) : ground(), r.range(0.8, 1.4), 2);
          }
        } else {
          b.u = Math.min(1, b.u + dt / b.dur);
          const h = b.mode === 1 ? 0.25 : 1.2;
          b.x = b.fx + (b.tx - b.fx) * b.u;
          b.z = b.fz + (b.tz - b.fz) * b.u;
          b.y = b.fy + (b.ty - b.fy) * b.u + Math.sin(b.u * Math.PI) * h;
          if (b.u >= 1) (b.mode = 0), (b.t = r.range(0.6, 4));
        }
        c.world.cam.place(b.m, b.x, b.z, b.y);
      }
    },
  });
}

// =====================================================================================
// Trees, bushes, rocks: the biome decides
// =====================================================================================

function scatter(c: Chunk, land: Land, r: RNG, site: Site) {
  const w = c.world;
  const g = c.group;
  const placed: P[] = [];
  const near = (x: number, z: number, s: number) => placed.some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 < s * s);
  const at = () => ({ x: c.x0 + r.next() * c.size, z: c.z0 + r.next() * c.size });
  const edge = (d: number) => 4 * d * (1 - d);

  // Trees come in species, and each stretch of woods has its own character
  // (dark spruce woods, mixed woods, old pines with birch and oak), so the
  // forest never repeats two shapes. Bare trees are slow to grow: capped.
  let bare = 0;
  const flavour = (x: number, z: number) => land.noise(x / 110 + 61.7, z / 110 - 23.1);
  const species = (x: number, z: number, d: number): Sp => {
    const roll = r.next();
    if (roll < 0.1) return 'sapling';
    if (roll < 0.15) return 'snag';
    const f = flavour(x, z);
    if (f < 0.4) return r.pick<Sp>(['spruce', 'spruce', 'spruce', 'fir', 'conifer']);
    if (f < 0.62) return r.pick<Sp>(['conifer', 'fir', 'spruce', 'birch', 'bare', 'pine']);
    return d > 0.6 ? r.pick<Sp>(['pine', 'pine', 'birch', 'oak', 'conifer']) : r.pick<Sp>(['birch', 'birch', 'oak', 'bare', 'pine']);
  };
  const grow = (sp: Sp, x: number, z: number, big = 1): number => {
    if ((sp === 'birch' || sp === 'oak' || sp === 'bare') && bare >= 12) sp = 'conifer';
    switch (sp) {
      case 'spruce': {
        const t = spruceGeometry(r.fork(), r.range(6, 11) * big);
        mesh(t.geometry, vcol, x, 0, z, g);
        return t.radius * 0.8;
      }
      case 'fir': {
        const t = firGeometry(r.fork(), r.range(3.5, 6.5) * big);
        mesh(t.geometry, vcol, x, 0, z, g).rotation.y = r.range(0, 6.28);
        return t.radius * 0.8;
      }
      case 'pine': {
        const t = pineGeometry(r.fork(), r.range(8, 12) * big);
        mesh(t.geometry, vcol, x, 0, z, g).rotation.y = r.range(0, 6.28);
        return 0.6;
      }
      case 'snag':
        mesh(snagGeometry(r.fork(), r.range(3, 6.5)), vcol, x, 0, z, g).rotation.y = r.range(0, 6.28);
        return 0.4;
      case 'sapling':
        mesh(saplingGeometry(r.fork()), vcol, x, 0, z, g).rotation.y = r.range(0, 6.28);
        return 0.3;
      case 'birch':
      case 'oak':
      case 'bare': {
        bare++;
        const h = (sp === 'oak' ? r.range(6, 9) : r.range(7, 12)) * big;
        const color = sp === 'birch' ? BARK[3] : r.pick(BARK.slice(0, 3));
        const m = mesh(bareTreeGeometry(r.fork(), h), color, x, 0, z, g);
        m.rotation.y = r.range(0, 6.28);
        if (sp === 'oak') m.scale.set(1.5, 0.8, 1.5); // squat and spreading
        if (sp === 'birch') m.scale.set(0.7, 1, 0.7); // slender
        return 0.6;
      }
      default: {
        const t = coniferGeometry(r.fork(), r.range(4, 8.5) * big);
        mesh(t.geometry, vcol, x, 0, z, g);
        return t.baseRadius * 0.8;
      }
    }
  };
  // The middle of the opening view stays open so the people there are easy to see.
  const centre = (x: number, z: number) => Math.hypot(x, z * 1.3) < 13;
  for (let i = 0; i < 160; i++) {
    const { x, z } = at();
    const d = land.density(x, z);
    if (d < 0.06 || r.next() > 0.02 + d ** 1.3 || centre(x, z)) continue;
    if (near(x, z, 1.9) || !land.dry(x, z, 0.8) || !w.isFree(x, z, 1)) continue;
    w.block(x, z, grow(species(x, z, d), x, z));
    placed.push({ x, z });
  }
  // The open snow keeps lone trees (their long blue shadows are the point) and,
  // with more vegetation, little copses: a few trees with bushes at their feet,
  // so the woods never feel far away. Counts follow the trees slider.
  const fl = land.flora;
  const lone = Math.floor(fl * 3 + r.next() * (0.6 + fl));
  for (let k = 0; k < lone; k++) {
    const p = pick(c, r, 4, (x, z) => land.density(x, z) < 0.05 && land.dry(x, z, 1.5) && w.isFree(x, z, 4) && !near(x, z, 8) && !centre(x, z), 20);
    if (!p) break;
    w.block(p.x, p.z, Math.max(0.8, grow(r.pick<Sp>(['bare', 'birch', 'oak', 'oak', 'pine', 'spruce', 'conifer']), p.x, p.z, 1.1)));
    placed.push(p);
  }
  if (r.next() < fl * 1.1) {
    const p = pick(c, r, 8, (x, z) => land.density(x, z) < 0.1 && land.dry(x, z, 4) && w.isFree(x, z, 5) && !near(x, z, 6) && !centre(x, z), 20);
    if (p) {
      const n = r.int(3, 6);
      const kind = r.pick<Sp>(['spruce', 'pine', 'birch', 'fir', 'conifer']);
      for (let k = 0; k < n; k++) {
        const x = p.x + r.range(-3.2, 3.2);
        const z = p.z + r.range(-2.6, 2.6);
        if (near(x, z, 1.6) || !land.dry(x, z, 0.8) || !w.isFree(x, z, 1)) continue;
        w.block(x, z, grow(r.chance(0.75) ? kind : r.pick<Sp>(['sapling', 'bare', 'spruce']), x, z, r.range(0.6, 1)));
        placed.push({ x, z });
      }
      for (let k = 0; k < 3; k++) {
        const x = p.x + r.range(-4, 4);
        const z = p.z + r.range(-3.4, 3.4);
        if (near(x, z, 1.2) || !land.dry(x, z, 0.5) || !w.isFree(x, z, 0.7)) continue;
        w.block(x, z, bush(c, r, r.pick<BushKind>(['juniper', 'evergreen', 'twig', 'berry']), x, z) * 0.7);
        placed.push({ x, z });
      }
    }
  }
  // Islands on a lake get a few small firs.
  if (site.lake > 0.05)
    for (let i = 0; i < 320; i++) {
      const { x, z } = at();
      if (land.islandAt(land.lake(x, z), x, z) < 0.005 || near(x, z, 1.3)) continue;
      w.block(x, z, Math.min(0.8, grow(r.pick<Sp>(['spruce', 'fir', 'sapling']), x, z, 0.6)));
      placed.push({ x, z });
    }
  // Bushes: thickest along the woodland edge, a few in the open, willows by the creek.
  for (let i = 0; i < 70; i++) {
    const { x, z } = at();
    const d = land.density(x, z);
    const odds = d < 0.05 ? 0.012 + 0.08 * fl : d > 0.75 ? 0.08 : 0.08 + edge(d) * 0.5;
    if (r.next() > odds || near(x, z, 1.3) || !land.dry(x, z, 0.5) || !w.isFree(x, z, 0.7)) continue;
    const kind = d < 0.15 ? r.pick<BushKind>(['berry', 'berry', 'twig', 'twig', 'juniper', 'evergreen']) : d < 0.6 ? r.pick<BushKind>(['evergreen', 'evergreen', 'juniper', 'juniper', 'twig', 'berry']) : r.pick<BushKind>(['evergreen', 'evergreen', 'evergreen', 'juniper']);
    w.block(x, z, bush(c, r, kind, x, z) * 0.7);
    placed.push({ x, z });
  }
  for (let i = 0; i < site.creek.length; i += 12) {
    const p = site.creek[i];
    if (!r.chance(0.45)) continue;
    const s = r.chance(0.5) ? 1 : -1;
    const x = p.x - p.dz * s * (p.h + 1.7);
    const z = p.z + p.dx * s * (p.h + 1.7);
    if (!w.isFree(x, z, 0.6) || land.lake(x, z) > -0.3 || land.trailDist(x, z) < 1.5) continue;
    bush(c, r, 'twig', x, z, r.range(0.9, 1.3));
    w.block(x, z, 0.5);
  }
  // Rocks and snow mounds: rare, and mostly where the woods begin.
  for (let i = 0; i < 10; i++) {
    const { x, z } = at();
    const d = land.density(x, z);
    if (r.next() > edge(d) * 0.55 || !land.dry(x, z, 1) || !w.isFree(x, z, 1)) continue;
    const rad = r.range(0.6, 1.4);
    mesh(rockGeometry(r.fork(), land.noise, rad), vcol, x, 0, z, g).rotation.y = r.range(0, 6.28);
    w.block(x, z, rad * 1.1);
  }
  for (let i = 0; i < 10; i++) {
    const { x, z } = at();
    const d = land.density(x, z);
    if (r.next() > 0.01 + edge(d) * 0.25 || !land.dry(x, z, 1) || !w.isFree(x, z, 0.8)) continue;
    mesh(rockGeometry(r.fork(), land.noise, r.range(1, 2.2), true), vcol, x, 0, z, g).rotation.y = r.range(0, 6.28);
  }
}
