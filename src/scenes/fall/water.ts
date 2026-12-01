// Lakes for Autumn Park. A lake is a FUNCTION of world position (low-frequency
// noise), so its shore continues across chunk edges and one lake can span
// several chunks. Each chunk samples the field into a small grid (a quarter
// unit per cell), paints water, lily pads and a muddy bank from it, blocks the
// water for walkers, and adds the chunk's share of lake furniture: reedy
// shore, a jetty and sometimes a boathouse, an island tree, stepping stones
// over a narrow part, and bridges where the path crosses.
//
// The path always stays on land (a causeway); where water lies on both sides
// of it, the path is painted as boards and gets railings: a footbridge.
import { RNG, Noise2D, fbm, smoothstep, lerp } from '../../engine/rng';
import type { Chunk } from '../../engine/chunks';
import type { Park, Plot } from './park';
import { PATH_W } from './park';
import { Batch, jetty, reeds } from './props';

/** Where the lake field becomes water. Lower = more and bigger lakes. */
const LEVEL = 0.72;
/** Grid cell (world units) and the margin of extra cells round a chunk. */
const CELL = 0.25;
const MARGIN = 8;

export interface Lake {
  /** The raw field; above LEVEL is lake. */
  base(x: number, z: number): number;
  wet(x: number, z: number): boolean;
  /** Water within `m` units (shore and the water itself): keep trees and tables off. */
  near(x: number, z: number, m: number): boolean;
  island(x: number, z: number): boolean;
}

export function makeLake(noise: Noise2D, park: Park): Lake {
  const base = (x: number, z: number) => fbm(noise, x / 70 + 300, z / 70 - 170, 3) + 0.5 * (fbm(noise, x / 260 + 80, z / 260 + 40, 2) - 0.5);
  const isle = (b: number, x: number, z: number) => b > LEVEL + 0.1 && noise(x / 9 + 55, z / 9 - 31) > 0.76;
  const wet = (x: number, z: number) => {
    const b = base(x, z);
    // The path keeps to land: a causeway through the lake.
    return b > LEVEL && !isle(b, x, z) && park.laneDist(x, z) > 2.0;
  };
  return {
    base,
    wet,
    island: (x, z) => isle(base(x, z), x, z),
    near: (x, z, m) => wet(x, z) || wet(x + m, z) || wet(x - m, z) || wet(x, z + m) || wet(x, z - m),
  };
}

/** A chunk's sampled share of a lake. dist > 0: water, cells from the shore; dist <= 0: land, minus cells from the water. */
export interface LakeGrid {
  n: number;
  ox: number;
  oz: number;
  dist: Int16Array;
  /** Water cells inside the chunk. */
  count: number;
}

/** The index of the cell holding (x, z), or -1 outside the grid. */
export function cellOf(g: LakeGrid, x: number, z: number): number {
  const i = Math.floor((x - g.ox) / CELL);
  const j = Math.floor((z - g.oz) / CELL);
  return i < 0 || j < 0 || i >= g.n || j >= g.n ? -1 : j * g.n + i;
}
export const wetAt = (g: LakeGrid, lake: Lake, x: number, z: number) => {
  const k = cellOf(g, x, z);
  return k < 0 ? lake.wet(x, z) : g.dist[k] > 0;
};

/** Sample the lake over a chunk. Null when no water comes near it. */
export function chunkLake(c: Chunk, lake: Lake): LakeGrid | null {
  let any = false;
  for (let j = -1; j <= 12 && !any; j++) for (let i = -1; i <= 12 && !any; i++) any = lake.wet(c.x0 + (i * c.size) / 11, c.z0 + (j * c.size) / 11);
  if (!any) return null;
  const n = Math.round(c.size / CELL) + MARGIN * 2;
  const ox = c.x0 - MARGIN * CELL;
  const oz = c.z0 - MARGIN * CELL;
  const wet = new Uint8Array(n * n);
  let count = 0;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      if (lake.wet(ox + (i + 0.5) * CELL, oz + (j + 0.5) * CELL)) {
        wet[j * n + i] = 1;
        if (i >= MARGIN && j >= MARGIN && i < n - MARGIN && j < n - MARGIN) count++;
      }
    }
  if (!count) return null;
  // Distance to the other kind of cell (4-neighbour chamfer, two passes).
  const dist = new Int16Array(n * n);
  const INF = 999;
  const chamfer = (isTarget: (w: number) => boolean) => {
    const d = new Int16Array(n * n);
    for (let k = 0; k < n * n; k++) d[k] = isTarget(wet[k]) ? 0 : INF;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        if (i > 0) d[k] = Math.min(d[k], d[k - 1] + 1);
        if (j > 0) d[k] = Math.min(d[k], d[k - n] + 1);
      }
    for (let j = n - 1; j >= 0; j--)
      for (let i = n - 1; i >= 0; i--) {
        const k = j * n + i;
        if (i < n - 1) d[k] = Math.min(d[k], d[k + 1] + 1);
        if (j < n - 1) d[k] = Math.min(d[k], d[k + n] + 1);
      }
    return d;
  };
  const toLand = chamfer((w) => w === 0);
  const toWater = chamfer((w) => w === 1);
  for (let k = 0; k < n * n; k++) dist[k] = wet[k] ? toLand[k] : -toWater[k];
  return { n, ox, oz, dist, count };
}

/** Integer hash of a texel to 0..1 (fixed per texel, so nothing crawls). */
function hash01(x: number, y: number, s: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(s, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

const LEAF_COLS = [[200, 88, 46], [224, 160, 64], [184, 68, 42]];

/**
 * Paint the lake onto the chunk's ground: muddy bank, water darkening with
 * depth, glints, floating leaves and lily pads (some with a pink flower), and
 * mark the surface kinds (2 water, 3 bank) so footprints and ripples behave.
 * Call after the base paint and before the paths.
 */
export function paintLake(c: Chunk, g: LakeGrid, noise: Noise2D): void {
  const gr = c.ground;
  const ctx = gr.ctx;
  const img = ctx.getImageData(0, 0, gr.tw, gr.th);
  const d = img.data;
  for (let py = 0; py < gr.th; py++) {
    const z = gr.wz(py);
    for (let px = 0; px < gr.tw; px++) {
      const x = gr.wx(px);
      const k = cellOf(g, x, z);
      if (k < 0) continue;
      const dd = g.dist[k];
      const j = (py * gr.tw + px) * 4;
      const i = py * gr.tw + px;
      if (dd > 0) {
        gr.surface[i] = 2;
        const deep = smoothstep(0, 14, dd);
        let r = lerp(110, 46, deep);
        let gg = lerp(158, 88, deep);
        let b = lerp(160, 108, deep);
        const grain = (hash01(px, py, 6) - 0.5) * 8;
        r += grain;
        gg += grain;
        b += grain;
        // Glints: little pale dashes.
        if (hash01(px >> 2, py, 7) < 0.012 && hash01(px, py >> 1, 17) < 0.6) {
          r = lerp(r, 205, 0.32);
          gg = lerp(gg, 228, 0.32);
          b = lerp(b, 238, 0.32);
        }
        // A floating leaf now and then.
        if (hash01(px, py, 8) < 0.0014) {
          const lc = LEAF_COLS[Math.floor(hash01(px, py, 9) * 3)];
          r = lc[0];
          gg = lc[1];
          b = lc[2];
        }
        // Lily pads in the shallows, in clusters.
        if (dd > 3 && dd < 22) {
          const cx = px - (px % 6);
          const cy = py - (py % 6);
          if (hash01(cx, cy, 11) < 0.55 && noise(x / 3.1 + 5, z / 3.1 - 8) > 0.5) {
            const qx = cx + 3 + (hash01(cx, cy, 12) - 0.5) * 3;
            const qy = cy + 3 + (hash01(cx, cy, 13) - 0.5) * 3;
            const dx = px + 0.5 - qx;
            const dy = py + 0.5 - qy;
            if (dx * dx + dy * dy * 1.5 < 4.6 && !(dx > 0 && Math.abs(dy) < 0.5)) {
              const s = 0.85 + 0.3 * hash01(cx, cy, 14);
              r = 62 * s;
              gg = 120 * s;
              b = 58 * s;
              if (dx * dx + dy * dy < 0.8 && hash01(cx, cy, 15) > 0.7) (r = 236), (gg = 150), (b = 176);
            }
          }
        }
        d[j] = r;
        d[j + 1] = gg;
        d[j + 2] = b;
      } else if (dd >= -3) {
        // Muddy bank, fading into the lawn.
        gr.surface[i] = 3;
        const w = 1 - (-dd - 0.5) / 4.5;
        const s = 0.9 + 0.2 * hash01(px, py, 10);
        d[j] = lerp(d[j], 106 * s, w);
        d[j + 1] = lerp(d[j + 1], 86 * s, w);
        d[j + 2] = lerp(d[j + 2], 54 * s, w);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

export interface LakeResult {
  /** Where an island stands inside this chunk, for the layout to plant a tree on. */
  island: { x: number; z: number } | null;
}

interface Clearing {
  x: number;
  z: number;
  r: number;
}

/**
 * Everything a lake adds to a chunk besides paint: obstacles over the water, the
 * lake and pond places, jetty and boathouse, reeds, stepping stones, island.
 */
export function lakeFeatures(
  c: Chunk,
  g: LakeGrid,
  lake: Lake,
  plot: Plot,
  b: Batch,
  rng: RNG,
  clearings: Clearing[],
  isFree: (x: number, z: number, r: number) => boolean,
): LakeResult {
  const { world } = c;
  const x1 = c.x0 + c.size;
  const z1 = c.z0 + c.size;
  const inChunk = (m: number) => ({ x: rng.range(c.x0 + m, x1 - m), z: rng.range(c.z0 + m, z1 - m) });
  const wet = (x: number, z: number) => wetAt(g, lake, x, z);

  // ---- The lake place: bounds of its water in this chunk ----
  let sx = 0;
  let sz = 0;
  let x0 = 1e9;
  let x1b = -1e9;
  let z0 = 1e9;
  let z1b = -1e9;
  for (let j = MARGIN; j < g.n - MARGIN; j += 2)
    for (let i = MARGIN; i < g.n - MARGIN; i += 2)
      if (g.dist[j * g.n + i] > 0) {
        const x = g.ox + (i + 0.5) * CELL;
        const z = g.oz + (j + 0.5) * CELL;
        sx += x;
        sz += z;
        x0 = Math.min(x0, x);
        x1b = Math.max(x1b, x);
        z0 = Math.min(z0, z);
        z1b = Math.max(z1b, z);
      }
  const cnt = Math.max(1, g.count / 4);
  world.places.lake = { x: sx / cnt, z: sz / cnt, rx: (x1b - x0) / 2, rz: (z1b - z0) / 2, inside: (x, z) => wet(x, z) };

  // ---- A pond-shaped patch of open water for the ducks, swans and boats, with a jetty if the shore allows ----
  const fits = (px: number, pz: number, r: number) => {
    if (!wet(px, pz)) return false;
    for (let a = 0; a < 24; a++) if (!wet(px + Math.cos((a / 24) * 6.283) * r * 1.1, pz + Math.sin((a / 24) * 6.283) * r * 0.77)) return false;
    return true;
  };
  let keep: { x: number; z: number; rx: number; rz: number } | null = null;
  let jet: { x: number; z: number; rot: number } | null = null;
  for (let tries = 0; tries < 60 && !jet; tries++) {
    const p = inChunk(5);
    if (wet(p.x, p.z) || lake.base(p.x, p.z) > LEVEL || plot.pathDist(p.x, p.z) < 4 || !isFree(p.x, p.z, 1.2)) continue;
    // Which way is open water, and how far is the shore?
    let bestA = 0;
    let bestRun = 0;
    let bestIn = 0;
    for (let a = 0; a < 16; a++) {
      const dx = Math.cos((a / 16) * 6.283);
      const dz = Math.sin((a / 16) * 6.283);
      let tin = -1;
      let run = 0;
      for (let t = 0.5; t < 16; t += 0.5) {
        const w = wet(p.x + dx * t, p.z + dz * t);
        if (w && tin < 0) tin = t;
        if (tin >= 0) {
          if (!w) break;
          run += 0.5;
        }
      }
      if (tin > 0 && tin < 5 && run > bestRun) (bestRun = run), (bestA = a), (bestIn = tin);
    }
    if (bestRun < 8) continue;
    const dx = Math.cos((bestA / 16) * 6.283);
    const dz = Math.sin((bestA / 16) * 6.283);
    const bx = p.x + dx * (bestIn - 0.35);
    const bz = p.z + dz * (bestIn - 0.35);
    for (let r = 6.5; r >= 3.2; r -= 0.5) {
      const cx = bx + dx * r * 1.06;
      const cz = bz + dz * r * 1.06;
      if (fits(cx, cz, r)) {
        keep = { x: cx, z: cz, rx: r, rz: r * 0.7 };
        jet = { x: bx, z: bz, rot: Math.atan2(-dx, -dz) };
        break;
      }
    }
  }
  if (jet && keep) {
    jetty(b, rng, jet.x, jet.z, jet.rot, rng.range(2.5, 3.5));
    world.places.jetty = { x: jet.x, z: jet.z, rx: jet.rot, rz: 0 };
    clearings.push({ x: jet.x, z: jet.z, r: 3 });
    // A boathouse on the bank beside it, door to the water, now and then.
    if (rng.chance(0.55)) {
      const side = rng.chance(0.5) ? 1 : -1;
      for (const sd of [side, -side]) {
        const lx = 3.6 * sd;
        const lz = 2.8;
        const hx = jet.x + lx * Math.cos(jet.rot) + lz * Math.sin(jet.rot);
        const hz = jet.z - lx * Math.sin(jet.rot) + lz * Math.cos(jet.rot);
        if (lake.near(hx, hz, 2.8) || plot.pathDist(hx, hz) < 3.5 || !isFree(hx, hz, 2.4)) continue;
        const wall = rng.pick([0x8a5a3a, 0x7a4a32, 0x9a7a52, 0x6a5a4a]);
        const roof = rng.pick([0x5a3a2a, 0x4a4a52, 0x7a2a2a]);
        b.frame(hx, 0, hz, jet.rot);
        b.box(3.2, 2.0, 2.6, wall, 0, 0, 0);
        b.box(0.9, 1.5, 0.08, 0x3a2a22, 0, 0, -1.33); // door toward the water
        b.box(0.5, 0.5, 0.08, 0xd8c890, 0.95, 0.9, -1.33).box(0.5, 0.5, 0.08, 0xd8c890, -0.95, 0.9, -1.33);
        b.box(1.9, 0.14, 3.0, roof, -0.82, 2.2, 0, 0, 0.52).box(1.9, 0.14, 3.0, roof, 0.82, 2.2, 0, 0, -0.52);
        b.box(0.3, 0.3, 2.7, wall, 0, 2.5, 0);
        world.block(hx, hz, 2.3);
        clearings.push({ x: hx, z: hz, r: 3 });
        world.places.boathouse = { x: hx, z: hz, rx: 1.6, rz: 1.3 };
        break;
      }
    }
  }
  if (!keep) {
    // No jetty: still a patch of open water in the deepest part, if there is one.
    let best = 0;
    for (let tries = 0; tries < 40; tries++) {
      const p = inChunk(4);
      const k = cellOf(g, p.x, p.z);
      if (k < 0 || g.dist[k] < 24 || g.dist[k] < best) continue;
      for (let r = 6; r >= 3.2; r -= 0.8)
        if (fits(p.x, p.z, r)) {
          keep = { x: p.x, z: p.z, rx: r, rz: r * 0.7 };
          best = g.dist[k];
          break;
        }
    }
  }
  if (keep) {
    world.places.pond = keep;
    plot.ponds.push(keep);
    world.block(keep.x, keep.z, keep.rx * 1.1, keep.rz * 1.1);
  }

  // ---- Block the water (a 4-unit lattice of circles), but leave the ground round the pond patch and jetty open ----
  const clearR = keep ? Math.max(keep.rx, keep.rz) * 2 + 2 : 0;
  for (let z = c.z0 + 2; z < z1; z += 4)
    for (let x = c.x0 + 2; x < x1; x += 4) {
      const k = cellOf(g, x, z);
      if (k < 0 || g.dist[k] < 4) continue;
      if (keep && Math.hypot(x - keep.x, z - keep.z) < clearR) continue;
      world.block(x, z, 2.9);
    }

  // ---- A reedy shore ----
  let reedsLeft = 18;
  for (let t = 0; t < 900 && reedsLeft > 0; t++) {
    const p = inChunk(1);
    const k = cellOf(g, p.x, p.z);
    if (k < 0 || g.dist[k] > -1 || g.dist[k] < -3 || plot.pathDist(p.x, p.z) < 3) continue;
    if (jet && Math.hypot(p.x - jet.x, p.z - jet.z) < 4.5) continue;
    reeds(b, rng, p.x, p.z);
    reedsLeft--;
  }

  // ---- Stepping stones over a narrow part ----
  for (let tries = 0; tries < 80; tries++) {
    const p = inChunk(4);
    const k = cellOf(g, p.x, p.z);
    if (k < 0 || g.dist[k] > -1 || g.dist[k] < -3 || plot.pathDist(p.x, p.z) < 5) continue;
    const a = rng.range(0, 6.283);
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let tin = -1;
    let tout = -1;
    for (let t = 0.5; t < 14; t += 0.25) {
      const w = wet(p.x + dx * t, p.z + dz * t);
      if (w && tin < 0) tin = t;
      if (!w && tin >= 0) {
        tout = t;
        break;
      }
    }
    if (tin < 0 || tout < 0 || tout - tin < 3.5 || tout - tin > 9.5) continue;
    // Both banks must be clear, and the way across short and straight.
    const ex = p.x + dx * (tout + 0.6);
    const ez = p.z + dz * (tout + 0.6);
    if (plot.pathDist(ex, ez) < 3 || ex < c.x0 + 1 || ex > x1 - 1 || ez < c.z0 + 1 || ez > z1 - 1) continue;
    for (let t = tin - 0.4; t < tout + 0.3; t += 1.15) {
      const sx2 = p.x + dx * t + rng.range(-0.2, 0.2);
      const sz2 = p.z + dz * t + rng.range(-0.2, 0.2);
      b.frame(sx2, 0, sz2, rng.range(0, 3)).box(rng.range(0.7, 0.95), 0.16, rng.range(0.6, 0.8), rng.pick([0x8a8a84, 0x9a9a92, 0x7a7a78]), 0, 0, 0);
    }
    world.places.stones = { x: p.x + dx * (tin + tout) / 2, z: p.z + dz * (tin + tout) / 2, rx: 1, rz: 1 };
    break;
  }

  // ---- An island: land with water all round it ----
  let island: { x: number; z: number } | null = null;
  let bestScore = 0;
  for (let tries = 0; tries < 60; tries++) {
    const p = inChunk(4);
    if (wet(p.x, p.z) || lake.base(p.x, p.z) < LEVEL + 0.1 || plot.pathDist(p.x, p.z) < 6) continue;
    let ring = 0;
    for (let a = 0; a < 16; a++) if (wet(p.x + Math.cos((a / 16) * 6.283) * 5, p.z + Math.sin((a / 16) * 6.283) * 5)) ring++;
    if (ring >= 13 && ring > bestScore) (bestScore = ring), (island = p);
  }
  return { island };
}

/** Stretches of path with water on both sides: [lane, x0, x1]. Same answer in every chunk. */
export function bridgeRuns(c: Chunk, park: Park, lake: Lake, lanes: number[]): { k: number; x0: number; x1: number }[] {
  const runs: { k: number; x0: number; x1: number }[] = [];
  for (const k of lanes) {
    let start = NaN;
    for (let x = c.x0 - 6; x <= c.x0 + c.size + 6; x += 0.5) {
      const z = park.laneZ(k, x);
      const s = park.laneSlope(k, x);
      const nl = Math.sqrt(1 + s * s);
      const d = PATH_W / 2 + 0.7;
      const on = lake.wet(x - (s / nl) * d, z + (1 / nl) * d) && lake.wet(x + (s / nl) * d, z - (1 / nl) * d);
      if (on && Number.isNaN(start)) start = x;
      if (!on && !Number.isNaN(start)) {
        if (x - start >= 2) runs.push({ k, x0: start - 0.5, x1: x });
        start = NaN;
      }
    }
    if (!Number.isNaN(start)) runs.push({ k, x0: start - 0.5, x1: c.x0 + c.size + 6 });
  }
  return runs;
}

/** Paint boards over the path where it bridges water (call after the paths are painted). */
export function paintBridges(c: Chunk, park: Park, runs: { k: number; x0: number; x1: number }[]): void {
  const gr = c.ground;
  const ctx = gr.ctx;
  const T = gr.tpu;
  for (const r of runs) {
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#8f6e46';
    ctx.lineWidth = PATH_W * T;
    ctx.beginPath();
    for (let x = r.x0; x <= r.x1; x += 0.5) {
      const px = gr.tx(x);
      const py = gr.ty(park.laneZ(r.k, x));
      if (x === r.x0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    // Plank seams across the way.
    ctx.strokeStyle = '#6a4e30';
    ctx.lineWidth = 1;
    for (let x = r.x0; x <= r.x1; x += 0.55) {
      const z = park.laneZ(r.k, x);
      const s = park.laneSlope(r.k, x);
      const nl = Math.sqrt(1 + s * s);
      const h = PATH_W / 2;
      ctx.beginPath();
      ctx.moveTo(gr.tx(x + (s / nl) * h), gr.ty(z - (1 / nl) * h));
      ctx.lineTo(gr.tx(x - (s / nl) * h), gr.ty(z + (1 / nl) * h));
      ctx.stroke();
    }
  }
}

/** Railings along both sides of each bridge. */
export function bridgeRails(b: Batch, c: Chunk, park: Park, runs: { k: number; x0: number; x1: number }[]): void {
  const wood = 0x6a4a32;
  for (const r of runs) {
    for (let x = Math.max(r.x0, c.x0); x < Math.min(r.x1, c.x0 + c.size); x += 1) {
      const z = park.laneZ(r.k, x);
      const s = park.laneSlope(r.k, x);
      const nl = Math.sqrt(1 + s * s);
      const ry = Math.atan2(1, s);
      for (const side of [-1, 1]) {
        const d = (PATH_W / 2 + 0.1) * side;
        const px = x - (s / nl) * d;
        const pz = z + (1 / nl) * d;
        if (pz < c.z0 || pz >= c.z0 + c.size) continue;
        b.frame(px, 0, pz, 0).box(0.14, 0.85, 0.14, wood, 0, 0, 0);
        b.frame(px + 0.5 / nl, 0, pz + (0.5 * s) / nl, ry).box(0.08, 0.08, 1.08, wood, 0, 0.7, 0);
      }
    }
  }
}

