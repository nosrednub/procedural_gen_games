// One chunk of park. `buildChunk` fills a 48 x 48 square from the chunk's own
// seeded RNG: ponds, a gazebo or swings, benches and lamps along the path,
// picnic tables, trees, then paints the ground and populates characters.
//
// Anything that must continue across chunk edges is a function of world
// position, never of the chunk's RNG:
//   - the path (Park.laneZ),
//   - where trees stand (`treeAt`: one candidate per 6.5-unit grid cell,
//     accepted by grove noise, with its own hash-seeded RNG), so a chunk can
//     also ask about its NEIGHBOURS' trees and paint the leaves they drop
//     over the border,
//   - the ground paint itself (`groundColor`), including the bare grass
//     the wind uncovers when it lifts a leaf (weather.ts).
import * as THREE from 'three';
import { RNG, Noise2D, fbm, smoothstep, lerp, hash3 } from '../../engine/rng';
import { mesh, vcol } from '../../engine/kit';
import type { Chunk } from '../../engine/chunks';
import { bareTreeGeometry } from '../../engine/flora';
import { Park, Plot, setPlot, PATH_W } from './park';
import { Batch, bench, lampPost, picnicTable, gazebo, swingSet, pumpkin, hayBale, reeds, jetty, trinket } from './props';
import { swingSeats } from './play';
import { makeLake, chunkLake, paintLake, lakeFeatures, bridgeRuns, paintBridges, bridgeRails } from './water';
import { PALETTES, PaletteName, TreeShape, leafyTreeGeometry, bushGeometry, pineGeometry } from './trees';

export interface Env {
  park: Park;
  seed: number;
  noise: Noise2D;
  /** 0 = early October (greener), 1 = November (rust, bare branches). */
  season: number;
  /** How thick the leaf litter is. */
  fall: number;
  /** The trees slider, 0 open .. 1 wooded; 0.5 is the park's own balance. */
  flora: number;
}

// ---- Trees as a function of position ------------------------------------------------

const CELL = 6.5;
// Palettes from green to rust: a region's place on this ramp is how far its
// trees have turned. Big slow noise gives the park colour "neighbourhoods".
const RAMP: PaletteName[] = ['green', 'gold', 'orange', 'red', 'rust'];
const BUSHES = [[0xb02a2a, 0xc83a30, 0x9a2430], [0x4a6a34, 0x5a7a3a, 0x3e5a30], PALETTES.gold, PALETTES.orange];

export interface TreeSpec {
  x: number;
  z: number;
  kind: 'leafy' | 'bare' | 'pine' | 'bush';
  h: number;
  r: number;
  shape: TreeShape;
  birch: boolean;
  palette: readonly number[];
  seed: number;
}

/** 0..1: how wooded the park is here. Slow world noise: groves and open meadows. */
export const grove = (n: Noise2D, x: number, z: number) => smoothstep(0.36, 0.64, fbm(n, x / 34 + 9, z / 34 + 4, 3));

function regionPalette(env: Env, x: number, z: number, wobble: number): readonly number[] {
  const v = fbm(env.noise, x / 90 + 200, z / 90 - 50, 2);
  const i = Math.round((v - 0.3) * 9 + env.season * 2 - 0.5 + wobble);
  return PALETTES[RAMP[Math.max(0, Math.min(4, i))]];
}

/** The tree (if any) of grid cell (ix, iz). Same answer from every chunk. */
export function treeAt(env: Env, ix: number, iz: number): TreeSpec | null {
  const r = new RNG(hash3(env.seed ^ 0x51ed, ix, iz));
  const x = (ix + 0.5 + r.range(-0.38, 0.38)) * CELL;
  const z = (iz + 0.5 + r.range(-0.38, 0.38)) * CELL;
  // The trees slider scales the acceptance odds (x1 at 0.5), so no extra draws and 0.5 keeps every seed.
  if (r.next() > (0.06 + grove(env.noise, x, z) * 0.9) * (0.1 + 1.8 * env.flora)) return null;
  if (env.park.laneDist(x, z) < PATH_W / 2 + 1.4) return null;
  if (env.park.water?.near(x, z, 1.8)) return null;
  const roll = r.next();
  const kind = roll < 0.72 ? 'leafy' : roll < 0.72 + 0.1 + env.season * 0.08 ? 'bare' : roll < 0.92 ? 'pine' : 'bush';
  const shape: TreeShape = r.pick(['round', 'round', 'wide', 'tall']);
  const birch = shape === 'tall' && r.chance(0.5);
  let h = (shape === 'wide' ? r.range(6.5, 9) : shape === 'tall' ? r.range(8, 11) : r.range(6, 10)) * r.range(0.8, 1.1);
  if (kind === 'bush') h = r.range(0.7, 1.3);
  if (kind === 'pine') h = r.range(5, 8.5);
  const rad = kind === 'bush' ? h : kind === 'leafy' ? h * (shape === 'wide' ? 0.42 : shape === 'tall' ? 0.25 : 0.34) : 2;
  const palette = kind === 'bush' ? r.pick(BUSHES) : birch ? PALETTES[r.chance(0.7) ? 'gold' : 'green'] : regionPalette(env, x, z, r.range(-0.9, 0.9));
  return { x, z, kind, h, r: rad, shape, birch, palette, seed: r.int(0, 2 ** 31) };
}

// ---- Ground paint as a function of position --------------------------------------------

/** Integer hash of a texel to 0..1: fixed per texel, so grain doesn't crawl. */
function hash01(x: number, y: number, s: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(s, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/**
 * Builds the paint functions for one chunk: `grass` (bare lawn) and `color`
 * (lawn with its starting carpet of leaves: single texels, densest under each
 * crown in that tree's colours and nudged downwind, plus a few drifts). After
 * that the leaves move one by one (weather.ts), using `grass` to uncover lawn.
 */
function groundColor(env: Env, c: Chunk) {
  const { noise } = env;
  const T = c.ground.tpu;
  // Every tree that can drop leaves here: cells of this chunk plus a margin.
  const ax = Math.floor(c.x0 / CELL) - 2;
  const az = Math.floor(c.z0 / CELL) - 2;
  const n = Math.ceil(c.size / CELL) + 5;
  const grid: (TreeSpec | null)[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) grid.push(treeAt(env, ax + i, az + j));
  const rgb = (h: number) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
  const pal = new Map<readonly number[], number[][]>();
  const rgbOf = (p: readonly number[]) => pal.get(p) ?? (pal.set(p, p.map(rgb)), pal.get(p)!);
  const out: [number, number, number] = [0, 0, 0];

  /** Bare grass: olive, drying to straw in patches, with fixed per-texel grain. */
  const grass = (x: number, z: number): [number, number, number] => {
    const g = noise(x / 9, z / 9);
    const dry = smoothstep(0.42, 0.78, fbm(noise, x / 22 + 40, z / 22 + 11, 2));
    const s = 0.86 + 0.2 * g + (hash01(Math.floor(x * T), Math.floor(z * T), 1) - 0.5) * 0.1;
    out[0] = lerp(108, 168, dry) * s;
    out[1] = lerp(122, 150, dry) * s;
    out[2] = lerp(62, 88, dry) * s;
    return out;
  };

  const color = (x: number, z: number): [number, number, number] => {
    const gx = Math.floor(x * T);
    const gy = Math.floor(z * T);
    grass(x, z);
    // Nearest crown in the 3 x 3 cells around.
    const ci = Math.floor(x / CELL) - ax;
    const cj = Math.floor(z / CELL) - az;
    let best = 0;
    let tree: TreeSpec | null = null;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const t = grid[j * n + i];
        if (!t || t.kind === 'pine') continue;
        const q = Math.hypot(x - t.x - 0.8, (z - t.z) * 1.2) / (t.r * 1.25);
        if (q >= 1) continue;
        const k = (1 - q) * (1 - q) * (t.kind === 'bare' ? 0.35 : 0.85);
        if (k > best) {
          best = k;
          tree = t;
        }
      }
    const drift = smoothstep(0.6, 0.76, noise(x / 5, z / 3.5 + 31)) * 0.45;
    const d = (0.035 + best + drift) * env.fall;
    if (hash01(gx, gy, 2) < d) {
      const p = rgbOf(tree && best > drift ? tree.palette : regionPalette(env, x, z, hash01(gx, gy, 5) * 2 - 1));
      const col = p[Math.floor(hash01(gx, gy, 3) * p.length)];
      const k = 0.7 + 0.3 * hash01(gx, gy, 4);
      out[0] = col[0] * k;
      out[1] = col[1] * k;
      out[2] = col[2] * k;
    }
    return out;
  };
  return { color, grass };
}

/** Paint every texel of the chunk from `fn` (the reshade job later repaints bands of it). */
function paintBase(c: Chunk, fn: (x: number, z: number) => [number, number, number]) {
  const g = c.ground;
  const id = g.ctx.createImageData(g.tw, g.th);
  for (let y = 0, j = 0; y < g.th; y++)
    for (let x = 0; x < g.tw; x++, j += 4) {
      const col = fn(g.wx(x), g.wz(y));
      id.data[j] = col[0];
      id.data[j + 1] = col[1];
      id.data[j + 2] = col[2];
      id.data[j + 3] = 255;
    }
  g.ctx.putImageData(id, 0, 0);
}

/** A wobbly closed outline: an ellipse whose radius breathes with a few sines. */
function blobOutline(rng: RNG, x: number, z: number, rx: number, rz: number, n = 40) {
  const w = [rng.range(0, 6.28), rng.range(0, 6.28), rng.range(0, 6.28)];
  return Array.from({ length: n }, (_, i) => {
    const th = (i / n) * Math.PI * 2;
    const k = 1 + 0.12 * Math.sin(2 * th + w[0]) + 0.08 * Math.sin(3 * th + w[1]) + 0.05 * Math.sin(5 * th + w[2]);
    return { x: x + Math.cos(th) * rx * k, z: z + Math.sin(th) * rz * k };
  });
}

// ---- One chunk -------------------------------------------------------------------------

/** A patch of open water in a chunk: a mid pond, a small lily pond or a puddle. */
interface Water {
  kind: 'pond' | 'lily' | 'puddle';
  x: number;
  z: number;
  rx: number;
  rz: number;
  pts: { x: number; z: number }[];
}

export function buildChunk(env: Env, c: Chunk): { grass: (x: number, z: number) => [number, number, number] } {
  const { park, noise } = env;
  const { rng, world, ground, group } = c;
  const plot = new Plot(park);
  setPlot(world, plot);
  // Track styles per surface kind: 0 grass and leaves (scuffs show darker
  // earth), 1 gravel (faint, heals fast), 2 water (pale ripples that fade in
  // seconds), 3 the muddy pond bank.
  ground.styles = [
    { mul: [0.74, 0.72, 0.66], decay: 0.03 },
    { mul: [0.88, 0.86, 0.82], decay: 0.08 },
    { add: [34, 44, 46], decay: 0.4 },
    { mul: [0.8, 0.78, 0.74], decay: 0.03 },
  ];
  if (park.rain) world.places.rain = { x: c.x, z: c.z, rx: 0, rz: 0 }; // a flag for activities that `need` rain
  const b = new Batch();
  const x1 = c.x0 + c.size;
  const z1 = c.z0 + c.size;
  const inChunk = (m: number) => ({ x: rng.range(c.x0 + m, x1 - m), z: rng.range(c.z0 + m, z1 - m) });
  const clear = (x: number, z: number, r: number) => plot.pathDist(x, z) > PATH_W / 2 + r && world.isFree(x, z, r) && !plot.inPond(x, z, 1.25);
  const lanes = [...new Set([park.nearestLane(c.z0), park.nearestLane(z1)])];
  // Places where people do things: trees keep out of them, and out of the
  // patch just in front (down-screen), where a crown would hide them.
  const clearings: { x: number; z: number; r: number }[] = [];

  // Where do lanes cross this chunk? Path walkers start from these points.
  for (const k of lanes)
    for (let x = c.x0 + 2; x < x1 - 2; x += 4) {
      const z = park.laneZ(k, x);
      if (z > c.z0 + 1 && z < z1 - 1) plot.lanes.push({ k, x });
    }
  if (plot.lanes.length) {
    const l = plot.lanes[Math.floor(plot.lanes.length / 2)];
    world.places.path = { x: l.x, z: park.laneZ(l.k, l.x), rx: PATH_W / 2, rz: PATH_W / 2 };
  }

  // ---- Water: a lake (water.ts: a field over the whole park), else a mid pond, lily pond, puddles ----
  const waters: Water[] = [];
  park.water ??= makeLake(noise, park);
  const lake = chunkLake(c, park.water);
  let lakeRes: ReturnType<typeof lakeFeatures> | null = null;
  if (lake) lakeRes = lakeFeatures(c, lake, park.water, plot, b, rng, clearings, (x, z, r) => world.isFree(x, z, r));
  else {
    // Mid ponds: about every other chunk, clear of the path.
    if (rng.chance(0.45)) {
      for (let i = 0; i < 12 && !waters.length; i++) {
        const rx = rng.range(5.5, 9);
        const rz = rng.range(3.6, 5.5);
        const p = inChunk(rx + 2);
        if (park.laneDist(p.x, p.z) < rz * 1.3 + PATH_W) continue;
        waters.push({ kind: 'pond', ...p, rx, rz, pts: blobOutline(rng, p.x, p.z, rx, rz) });
        const place = { x: p.x, z: p.z, rx, rz };
        plot.ponds.push(place);
        world.places.pond = place;
        world.block(p.x, p.z, rx * 1.1, rz * 1.1);
        clearings.push({ x: p.x, z: p.z, r: rz });
        // Reeds in clumps on the far bank (up-screen, where they don't hide the water).
        for (let k = rng.int(3, 7); k > 0; k--) {
          const th = rng.range(Math.PI * 1.05, Math.PI * 1.95);
          reeds(b, rng, p.x + Math.cos(th) * rx * 1.04, p.z + Math.sin(th) * rz * 1.04);
        }
        if (rng.chance(0.5)) {
          // A jetty from the near bank, pointing into the water.
          const th = rng.range(0.5, Math.PI - 0.5);
          const jx = p.x + Math.cos(th) * rx * 1.08;
          const jz = p.z + Math.sin(th) * rz * 1.08;
          const rot = Math.atan2(Math.cos(th), Math.sin(th));
          jetty(b, rng, jx, jz, rot, rng.range(2.5, 3.5));
          world.places.jetty = { x: jx, z: jz, rx: rot, rz: 0 };
        }
      }
    }
    // A small lily pond (2-5 units across), tucked in somewhere quiet.
    if (rng.chance(0.4)) {
      for (let i = 0; i < 10; i++) {
        const rx = rng.range(1.1, 2.6);
        const rz = rx * rng.range(0.6, 0.9);
        const p = inChunk(rx + 3);
        if (!clear(p.x, p.z, rx * 1.3 + 0.5) || waters.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < q.rx + rx + 3)) continue;
        waters.push({ kind: 'lily', ...p, rx, rz, pts: blobOutline(rng, p.x, p.z, rx, rz, 24) });
        world.block(p.x, p.z, rx * 1.1, rz * 1.1);
        world.places.lilypond = { x: p.x, z: p.z, rx, rz };
        clearings.push({ x: p.x, z: p.z, r: rx });
        break;
      }
    }
    // After rain: puddles, 2-5 units across, on the lawn and on the path.
    if (park.rain)
      for (let n = rng.int(3, 7); n > 0; n--) {
        const rx = rng.range(0.9, 2.5);
        const p = inChunk(rx + 2);
        if (!world.isFree(p.x, p.z, rx * 0.7) || waters.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < q.rx + rx + 1)) continue;
        waters.push({ kind: 'puddle', ...p, rx, rz: rx * rng.range(0.55, 0.85), pts: blobOutline(rng, p.x, p.z, rx, rx * 0.7, 20) });
        world.places.puddle = { x: p.x, z: p.z, rx, rz: rx * 0.7 };
      }
  }

  // ---- A gazebo or a swing set, with a spur of path leading to it -----------------
  const feature = rng.chance(0.4) ? (rng.chance(0.5) ? 'gazebo' : 'swings') : null;
  for (let i = 0; feature && i < 14; i++) {
    const p = inChunk(7);
    const k = park.nearestLane(p.z);
    const lz = park.laneZ(k, p.x);
    const gap = Math.abs(p.z - lz);
    if (gap < 7 || gap > 15 || lz < c.z0 + 1 || lz > z1 - 1 || !clear(p.x, p.z, 5)) continue;
    if (feature === 'gazebo') {
      const { r } = gazebo(b, rng, p.x, p.z);
      world.block(p.x, p.z, r + 0.4);
      world.places.gazebo = { x: p.x, z: p.z, rx: r, rz: r };
      clearings.push({ x: p.x, z: p.z, r: r + 1 });
      c.lamp(p.x, 2.3, p.z, 10, 12);
      for (let n = rng.int(1, 3); n > 0; n--) {
        const hx = p.x + rng.range(-4, 4);
        const hz = p.z + (r + rng.range(1.5, 2.5)) * Math.sign(lz - p.z);
        hayBale(b, rng, noise, hx, hz);
        world.block(hx, hz, 0.9);
      }
    } else {
      const rot = rng.range(-0.25, 0.25);
      swingSet(b, rng, p.x, p.z, rot);
      plot.swingBlock = world.block(p.x, p.z, 2.6, 1.2);
      clearings.push({ x: p.x, z: p.z, r: 3.5 });
      world.places.swings = { x: p.x, z: p.z, rx: rot, rz: 0 };
    }
    // The spur stops at the edge of the feature, coming from the lane side.
    plot.spurs.push([p.x, lz, p.x, p.z + Math.sign(lz - p.z) * 2.2]);
    break;
  }

  // ---- Along the path: lamps on a fixed global spacing, benches, bins, pumpkins ----
  for (const k of lanes) {
    for (let x = Math.ceil(c.x0); x < x1; x += 1) {
      const z = park.laneZ(k, x);
      if (z < c.z0 + 1 || z >= z1 - 1) continue;
      const s = park.laneSlope(k, x);
      const nl = Math.sqrt(1 + s * s);
      // Lamps every 24 units of x, alternating sides. Decided by x alone, so
      // chunks never disagree about them.
      if (x % 24 === 0) {
        const side = (x / 24) % 2 ? 1 : -1;
        const lx = x - (s / nl) * side * (PATH_W / 2 + 0.6);
        const lz = z + (1 / nl) * side * (PATH_W / 2 + 0.6);
        if (clear(lx, lz, 0.2)) {
          const h = lampPost(b, rng, lx, lz);
          mesh(new THREE.BoxGeometry(0.4, 0.56, 0.4), c.glows.add(0xffd890, 0.3), lx, h + 0.3, lz, group).castShadow = false;
          c.lamp(lx, h, lz, 24, 18);
          world.block(lx, lz, 0.4);
        }
        continue;
      }
      if (!rng.chance(0.045)) continue;
      const side = rng.chance(0.5) ? 1 : -1;
      const d = PATH_W / 2 + 0.9;
      const bx = x - (s / nl) * side * d;
      const bz = z + (1 / nl) * side * d;
      if (!clear(bx, bz, 1.2)) continue;
      // Face the path: the bench's front (+z) turned to point back across it.
      const rot = Math.atan2(s * side, -side);
      const pick = rng.next();
      if (pick < 0.6) {
        bench(b, rng, bx, bz, rot);
        world.block(bx, bz, 1.3, 0.8);
        for (const sx of [-0.55, 0.55])
          plot.seats.push({ x: bx + sx * Math.cos(rot) + Math.sin(rot) * 0.05, z: bz - sx * Math.sin(rot) + Math.cos(rot) * 0.05, rot, by: null });
        world.places.bench = { x: bx, z: bz, rx: 1, rz: 0.5 };
        clearings.push({ x: bx, z: bz, r: 1.4 });
      } else if (pick < 0.8) {
        trinket(b, rng, bx, bz, rot);
        world.block(bx, bz, 0.5);
      } else {
        for (let n = rng.int(2, 4); n > 0; n--) pumpkin(b, rng, noise, bx + rng.range(-0.8, 0.8), bz + rng.range(-0.5, 0.5));
        world.block(bx, bz, 0.9);
      }
    }
  }

  // ---- Picnic tables in the open -----------------------------------------------------
  for (let n = rng.int(0, 2); n > 0; n--) {
    const p = inChunk(4);
    if (!clear(p.x, p.z, 2.5)) continue;
    const rot = rng.range(-0.4, 0.4);
    picnicTable(b, rng, p.x, p.z, rot);
    world.block(p.x, p.z, 1.5, 1.4);
    plot.tables.push({ x: p.x, z: p.z, rot, by: null });
    clearings.push({ x: p.x, z: p.z, r: 2 });
    world.places.table = { x: p.x, z: p.z, rx: 1.4, rz: 1.1 };
  }

  // ---- Trees: every grid cell whose tree stands inside this chunk -------------------------
  for (let iz = Math.floor(c.z0 / CELL); iz * CELL < z1; iz++)
    for (let ix = Math.floor(c.x0 / CELL); ix * CELL < x1; ix++) {
      const t = treeAt(env, ix, iz);
      if (!t || t.x < c.x0 || t.x >= x1 || t.z < c.z0 || t.z >= z1) continue;
      if (!clear(t.x, t.z, t.kind === 'bush' ? t.r : 0.8)) continue;
      // At 58 degrees a crown of height h hides the ground about 0.62 h behind it.
      const hides = (q: { x: number; z: number; r: number }) =>
        Math.hypot(t.x - q.x, t.z - q.z) < q.r + t.r * 0.8 || (t.z > q.z && t.z - q.z < t.h * 0.62 + q.r && Math.abs(t.x - q.x) < t.r + q.r);
      if (t.kind !== 'bush' && clearings.some(hides)) continue;
      const tr = new RNG(t.seed);
      let geo: THREE.BufferGeometry;
      if (t.kind === 'leafy') {
        geo = leafyTreeGeometry(tr, noise, {
          height: t.h,
          shape: t.shape,
          palette: t.palette,
          accent: PALETTES[tr.pick(RAMP)],
          fullness: lerp(0.95, 0.6, env.season) * tr.range(0.85, 1.05),
          bark: t.birch ? 0xe6e0d2 : tr.pick([0x4a3428, 0x5a4032, 0x3e3030, 0x5a4a3e]),
          birch: t.birch,
        });
        plot.trees.push({ x: t.x, z: t.z, h: t.h, r: t.r, colors: t.palette });
      } else if (t.kind === 'bare') geo = bareTreeGeometry(tr, tr.range(6, 9.5));
      else if (t.kind === 'pine') geo = pineGeometry(tr, t.h);
      else geo = bushGeometry(tr, noise, t.h, t.palette);
      const m = mesh(geo, t.kind === 'bare' ? tr.pick([0x4b3a36, 0x5a4636, 0x3e3436]) : vcol, t.x, 0, t.z, group);
      m.rotation.y = tr.range(0, 6.28);
      world.block(t.x, t.z, t.kind === 'bush' ? t.r : t.kind === 'pine' ? 1.2 : 0.6);
    }
  if (lakeRes?.island) {
    // One tree on the island.
    const isl = lakeRes.island;
    const tr = new RNG(hash3(env.seed ^ 0x15, Math.floor(isl.x), Math.floor(isl.z)));
    const h = tr.range(6, 8.5);
    const geo = leafyTreeGeometry(tr, noise, {
      height: h,
      shape: 'round',
      palette: regionPalette(env, isl.x, isl.z, 0),
      accent: PALETTES[tr.pick(RAMP)],
      fullness: lerp(0.95, 0.6, env.season),
      bark: 0x4a3428,
      birch: false,
    });
    mesh(geo, vcol, isl.x, 0, isl.z, group);
    plot.trees.push({ x: isl.x, z: isl.z, h, r: h * 0.34, colors: regionPalette(env, isl.x, isl.z, 0) });
  }
  b.build(group);

  // ---- Paint: the grass function first, then path, spurs and pond on top -------------------
  const { color, grass } = groundColor(env, c);
  paintBase(c, color);
  if (lake) paintLake(c, lake, noise);
  paintPaths(env, c, plot, lanes, waters);
  if (lake && park.water) {
    // Where the path crosses water it becomes a footbridge.
    const runs = bridgeRuns(c, park, park.water, lanes);
    paintBridges(c, park, runs);
    const rb = new Batch();
    bridgeRails(rb, c, park, runs);
    rb.build(group);
  }
  ground.freeze();

  // ---- Life ----------------------------------------------------------------------------------
  // The swing seats are a fixture (they hang there whether or not anyone swings).
  if (world.places.swings) c.acts.push(swingSeats(world, rng.fork()));
  // Characters: the engine's director decides how many (the viewer's
  // "people" slider) and picks them from the scene's pool.
  c.populate();
  return { grass };
}

function paintPaths(env: Env, c: Chunk, plot: Plot, lanes: number[], waters: Water[]) {
  const { park } = env;
  const { ground, rng } = c;
  const ctx = ground.ctx;
  const T = ground.tpu;
  const stroke = (pts: { x: number; z: number }[], w: number, col: string, cap: CanvasLineCap = 'round') => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(ground.tx(p.x), ground.ty(p.z)) : ctx.moveTo(ground.tx(p.x), ground.ty(p.z))));
    ctx.lineWidth = w * T;
    ctx.lineCap = cap;
    ctx.strokeStyle = col;
    ctx.stroke();
  };
  // A ribbon polygon around a polyline, for marking the gravel's surface kind.
  const ribbon = (pts: { x: number; z: number }[], w: number) => [
    ...pts.map((p) => ({ x: p.x, z: p.z - w })),
    ...pts.slice().reverse().map((p) => ({ x: p.x, z: p.z + w })),
  ];
  // Spurs first, so the lane's gravel covers the joint.
  for (const [ax, az, bx, bz] of plot.spurs) {
    const pts = [{ x: ax, z: az }, { x: bx, z: bz }];
    stroke(pts, PATH_W - 0.2, 'rgb(112,94,64)', 'butt');
    stroke(pts, PATH_W - 0.7, '#bba680', 'butt');
    const w = PATH_W / 2;
    ground.markSurface(1, [{ x: ax - w, z: az }, { x: ax + w, z: az }, { x: bx + w, z: bz }, { x: bx - w, z: bz }]);
  }
  for (const k of lanes) {
    const line = [];
    for (let x = c.x0 - 2; x <= c.x0 + c.size + 2; x += 1) line.push({ x, z: park.laneZ(k, x) });
    stroke(line, PATH_W + 0.5, 'rgb(112,94,64)');
    stroke(line, PATH_W, '#bba680');
    // Kind 1 = gravel: its own track style.
    ground.markSurface(1, ribbon(line, PATH_W / 2 + 0.4));
  }
  // Gravel speckle, and a few leaves that blew onto the path.
  for (let i = 0; i < 3000; i++) {
    const x = rng.range(c.x0, c.x0 + c.size);
    const z = rng.range(c.z0, c.z0 + c.size);
    if (!plot.onPath(x, z)) continue;
    ctx.fillStyle = i % 9 === 0 ? rng.pick(['#c8582e', '#e0a040', '#b8442a', '#d88a30']) : rng.chance(0.5) ? '#d6c6a0' : '#8e7c5c';
    ctx.fillRect(Math.floor(ground.tx(x)), Math.floor(ground.ty(z)), 1, 1);
  }
  for (const wt of waters) paintWater(c, wt);
}

/** One patch of water: muddy bank, water darkening toward the middle, glints, leaves; lily pads on lily ponds; puddles are pale and bankless. */
function paintWater(c: Chunk, wt: Water) {
  const { ground, rng } = c;
  const ctx = ground.ctx;
  const T = ground.tpu;
  const puddle = wt.kind === 'puddle';
  if (!puddle) {
    ground.outline(wt.pts);
    ctx.strokeStyle = '#6a5636';
    ctx.lineWidth = wt.kind === 'lily' ? 4 : 6;
    ctx.stroke();
    ground.markSurface(3, wt.pts.map((p) => ({ x: wt.x + (p.x - wt.x) * 1.12, z: wt.z + (p.z - wt.z) * 1.15 })));
  }
  const px = ground.tx(wt.x);
  const py = ground.ty(wt.z);
  const grad = ctx.createRadialGradient(px, py, 2, px, py, wt.rx * T);
  const [c0, c1] = puddle ? ['#8ea6b6', '#a8bfcc'] : wt.kind === 'lily' ? ['#35625a', '#4f8478'] : ['#2e566a', '#4c7e92'];
  grad.addColorStop(0, c0);
  grad.addColorStop(1, c1);
  ctx.save();
  ground.outline(wt.pts);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = puddle ? 'rgba(235,240,245,0.35)' : 'rgba(200,225,235,0.3)';
  const area = (wt.rx * wt.rz) / 40;
  for (let i = 0; i < Math.max(3, 16 * area); i++) ctx.fillRect(px + rng.range(-1, 1) * wt.rx * T, py + rng.range(-1, 1) * wt.rz * T, rng.range(3, 14), 1);
  if (!puddle)
    for (let i = 0; i < Math.max(4, 40 * area); i++) {
      ctx.fillStyle = rng.pick(['#c8582e', '#e0a040', '#b8442a']);
      ctx.fillRect(px + rng.range(-1, 1) * wt.rx * T, py + rng.range(-1, 1) * wt.rz * T, 1, 1);
    }
  if (wt.kind === 'lily')
    for (let i = 0; i < 6 + Math.round(wt.rx * 3); i++) {
      const lx = px + rng.range(-0.8, 0.8) * wt.rx * T;
      const ly = py + rng.range(-0.8, 0.8) * wt.rz * T;
      ctx.fillStyle = rng.pick(['#3e7a3a', '#4a8a40', '#356a34']);
      ctx.fillRect(lx - 2, ly - 1, 5, 3);
      ctx.fillRect(lx - 1, ly - 2, 3, 5);
      if (rng.chance(0.3)) {
        ctx.fillStyle = rng.pick(['#f0a0b8', '#f6eee0']);
        ctx.fillRect(lx, ly, 1, 1);
      }
    }
  ctx.restore();
  ground.markSurface(2, wt.pts);
}
