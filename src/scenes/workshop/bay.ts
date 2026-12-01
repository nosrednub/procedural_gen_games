// One bay of the endless workshop: a 48 x 48 chunk of the hall. Every bay row
// has the same skeleton, laid out from world coordinates so it lines up with
// its neighbours: a strip of snowy courtyard, a timber far wall (posts every
// 12 units, a beam, windows), then the hall floor running toward us. What
// fills each wall slot, the floor wood, rugs, lamps, decorations and stations
// all come from the bay's own seed, so no two bays look alike.
//
//   z0 ........ courtyard (snow, open sky)
//   z0+5 ...... far wall, windows in it
//   z0+5.8 .... hall floor (stations live here)
//   z1-12..z1 . roof ends: sun through this gap shines through the NEXT row's windows
import * as THREE from 'three';
import { RNG, Noise2D, fbm } from '../../engine/rng';
import { box, boxGeo, mesh, vcol } from '../../engine/kit';
import type { Activity } from '../../engine/world';
import { coniferGeometry } from '../../engine/flora';
import type { Chunk } from '../../engine/chunks';
import type { Ground } from '../../engine/ground';
import { Shop, Bay, Batch, Put, makeBay, extras, BENCH_H, frame, toy, toyGroup, present, crate, TOY_KINDS, TOY_COLS, PAPERS, RIBBONS, WOODS } from './shop';
import { firGeometry, paintBoard } from './decor';

export const COURT = 5;
export const WALL_T = 0.8;
export const WALL_H = 10.5;
export const ROOF_Y = 11;
const GAP = 12;

// Floor woods as RGB: honey, pine, walnut, cherry, oak, weathered.
const FLOORS: [number, number, number][] = [
  [178, 122, 72], [200, 152, 98], [128, 84, 52], [158, 88, 60], [170, 128, 86], [156, 134, 108], [186, 140, 92],
];
const RUGS = ['#a8302c', '#2f6a44', '#2c3f78', '#c89a2c', '#7a3a6a', '#2f7a7a', '#b8562c'];
const FRAMES = [0xf0ece0, 0xe8dcc0, 0x5a3a24, 0x3a2a20, 0x4a5a4a];
const STONE = [0x8a8480, 0x9a948c, 0x7a7470, 0xa8a098, 0x847a76];
export const BLINKS: [number, number][] = [[1.3, 0], [1.9, 2], [2.4, 4]];

type Slot = 'window' | 'fire' | 'shelf' | 'board' | 'door';
interface Hole {
  x0: number;
  x1: number;
  lo: (x: number) => number;
  hi: (x: number) => number;
}
interface Rug {
  x: number;
  z: number;
  w: number;
  d: number;
  round: boolean;
}

export function buildBay(c: Chunk, shop: Shop, noise: Noise2D): void {
  const { rng, group, world: w } = c;
  const x0 = c.x0;
  const x1 = c.x0 + c.size;
  const z1 = c.z0 + c.size;
  const wz = c.z0 + COURT + WALL_T; // inside face of the far wall
  const bay = makeBay(c, shop, wz);
  const b = new Batch();
  const p = b.put;
  const rugs: Rug[] = [];
  // Keep stations off the courtyard and the wall strip.
  // Many small circles rather than a few big ones: walkers are pushed away from
  // well beyond an obstacle's edge, and a big one would push them far into the hall.
  for (let x = x0 + 2; x < x1; x += 4) w.block(x, c.z0 + 3.8, 2.6, 2.6);

  // ---- The far wall: four 12-unit slots between posts ---------------------------------
  const wallWood = rng.pick([0x8a5a36, 0x9a6a40, 0x7a4e30, 0xa07850, 0x6e4a34]);
  const postWood = rng.pick([0x5a3a24, 0x4a2e1e, 0x6a4228]);
  const frameCol = rng.pick(FRAMES);
  const winStyle = rng.pick(['grid', 'arch', 'tall', 'round', 'wide'] as const);
  const slots: Slot[] = ['window', 'window', 'window', 'window'];
  if (rng.chance(0.55)) slots[rng.int(0, 3)] = 'fire';
  for (const kind of ['shelf', 'board', 'door'] as const) {
    const free = slots.map((k, j) => (k === 'window' ? j : -1)).filter((j) => j >= 0);
    if (free.length > 1 && rng.chance(kind === 'door' ? 0.2 : 0.4)) slots[rng.pick(free)] = kind;
  }
  const holes: Hole[] = [];
  slots.forEach((kind, j) => {
    const cx = x0 + 6 + j * 12;
    if (kind === 'window') holes.push(...windowHoles(winStyle, cx, rng));
    if (kind === 'fire') fireplace(bay, p, rng, cx);
    if (kind === 'shelf') {
      bay.spot('shelf', cx, wz + 2.4).n = shelfUnit(p, rng, cx, wz, 0, rng.int(8, 10));
      w.block(cx, wz + 0.8, 5, 1.2);
    }
    if (kind === 'board') board(bay, p, cx);
    if (kind === 'door') {
      // Big double doors (closed) with iron straps and a wreath above.
      for (const dx of [-1.3, 1.3]) {
        p(2.5, 6.5, 0.3, postWood, cx + dx, 0, wz + 0.1);
        for (const y of [1.2, 5.0]) p(2.2, 0.2, 0.36, 0x3a3434, cx + dx, y, wz + 0.1);
      }
      wreath(p, cx, 7.6, wz + 0.3);
      rugs.push({ x: cx, z: wz + 1.6, w: 4, d: 2, round: false });
    }
  });
  // Wall boards, one unit wide, split around the window holes.
  for (let x = x0; x < x1 - 0.01; x++) {
    const cx = x + 0.5;
    const col = shade(wallWood, rng.range(0.88, 1.08));
    const h = holes.find((o) => cx > o.x0 && cx < o.x1);
    const zc = wz - WALL_T / 2;
    if (!h) p(1, WALL_H, WALL_T, col, cx, 0, zc);
    else p(1, h.lo(cx), WALL_T, col, cx, 0, zc), p(1, WALL_H - h.hi(cx), WALL_T, col, cx, h.hi(cx), zc);
  }
  for (const h of holes) windowTrim(bay, p, h, frameCol, rng);
  for (let j = 0; j < 4; j++) p(1, WALL_H + 0.3, 1.4, postWood, x0 + j * 12, 0, wz - 0.1);
  p(c.size, 0.7, 1.0, postWood, x0 + c.size / 2, 8.6, wz + 0.1);
  p(c.size, 0.4, 0.2, postWood, x0 + c.size / 2, 0, wz + 0.1);
  garland(bay, p, rng, x0, x1);

  // ---- Roof: shadow-only, with an optional skylight crossed by rafters -------------
  // It ends GAP short of the next wall: sun through that gap falls on the next
  // row's courtyard and in through its windows, so every window has light.
  const roofB = new Batch();
  // Pieces overlap a little: box sizes are rounded to 1/32, and a hairline gap
  // in a roof shows up as a bright line of sun across the floor.
  const roof = { put: (w2: number, h: number, d: number, c: number, x: number, y: number, z: number) => roofB.put(w2 + 0.25, h, d + 0.25, c, x, y, z) };
  const r0 = c.z0 + COURT;
  const r1 = z1 - GAP;
  const sky = rng.chance(0.6) ? { z: rng.range(r0 + 8, r1 - 8), d: rng.range(2.5, 4) } : null;
  const slab = (za: number, zb: number) => roof.put(c.size, 0.4, zb - za, 0, c.x, ROOF_Y, (za + zb) / 2);
  if (!sky) slab(r0, r1);
  else {
    slab(r0, sky.z);
    slab(sky.z + sky.d, r1);
    // Roof lights: one pane per slot (or every other slot); the roof fills in between.
    const pw = rng.pick([3, 4, 5]);
    const every = rng.chance(0.6) ? 1 : 2;
    for (let j = 0; j < 4; j++) {
      const cx = x0 + 6 + j * 12;
      const open = j % every === 0;
      const zc = sky.z + sky.d / 2;
      if (!open) roof.put(12, 0.4, sky.d, 0, cx, ROOF_Y, zc);
      else {
        roof.put(6 - pw / 2, 0.4, sky.d, 0, cx - 3 - pw / 4, ROOF_Y, zc);
        roof.put(6 - pw / 2, 0.4, sky.d, 0, cx + 3 + pw / 4, ROOF_Y, zc);
        // Glazing bars across the pane: thin shadow stripes in the patch of light.
        for (let k = 1; k < pw; k++) roof.put(0.05, 0.3, sky.d, 0, cx - pw / 2 + k, ROOF_Y - 0.3, zc);
        roof.put(pw, 0.3, 0.05, 0, cx, ROOF_Y - 0.3, zc);
      }
    }
  }
  // Invisible to the camera, still casts: the shadow pass ignores colorWrite.
  roofB.build(group)!.material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

  // ---- A tree with its present pile, then sacks and crates along the wall ----------
  if (rng.chance(0.5)) {
    const edges = [1, 2, 3].filter((j) => slots[j - 1] !== 'fire' && slots[j] !== 'fire');
    const tx = x0 + 12 * (edges.length ? rng.pick(edges) : rng.pick([1, 3]));
    tree(bay, p, rng, tx, wz + 3.4);
  }
  for (let k = rng.int(2, 5); k > 0; k--) {
    const j = rng.int(0, 3);
    if (slots[j] === 'fire' || slots[j] === 'door' || slots[j] === 'shelf') continue;
    const sx = x0 + 6 + j * 12 + rng.range(-4, 4);
    const sz = wz + rng.range(1.0, 1.8);
    if (!w.isFree(sx, sz, 0.2)) continue;
    if (rng.chance(0.5)) sack(p, rng, sx, sz);
    else {
      crate(p, sx, sz, rng.pick(WOODS), 1.1, rng.range(-0.3, 0.3));
      for (let n = rng.int(1, 3); n > 0; n--) toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), sx + rng.range(-0.3, 0.3), 0.3, sz + rng.range(-0.2, 0.2));
    }
    w.block(sx, sz, 0.9);
  }
  // ---- The floor plan: rows of workbench islands, racks, stacks and open yards ----
  const islands = hallFloor(bay, p, rng);

  // ---- Hanging lamps --------------------------------------------------------------------
  const lampStyle = rng.pick(['shade', 'lantern', 'star'] as const);
  const shadeCol = rng.pick([0x3f7a4a, 0xc8503a, 0xe8dcc0, 0xc8a050]);
  // Over the workbenches, where the light is needed (a pool of light per island).
  const over = islands.length ? islands : [{ x: c.x, z: wz + 12 }];
  for (let k = 0, n = Math.min(over.length, rng.int(2, 4)); k < n; k++) {
    const { x: lx, z: lz } = over.splice(rng.int(0, over.length - 1), 1)[0];
    const ly = rng.range(6.2, 7.2);
    p(0.08, ROOF_Y - ly - 0.6, 0.08, 0x2a2420, lx, ly + 0.6, lz);
    const bulb = bay.glow(0xffd890, 0.9);
    if (lampStyle === 'shade') {
      // Seen from above a shade hides its bulb, so its lower rim glows instead.
      p(1.0, 0.4, 1.0, shadeCol, lx, ly + 0.3, lz);
      p(0.5, 0.2, 0.5, shadeCol, lx, ly + 0.7, lz);
      mesh(boxGeo(1.2, 0.1, 1.2), bulb, lx, ly + 0.3, lz, group);
      mesh(boxGeo(0.5, 0.3, 0.5), bulb, lx, ly + 0.1, lz, group);
    } else if (lampStyle === 'lantern') {
      p(0.9, 0.12, 0.9, 0x3a3030, lx, ly + 1.0, lz);
      p(0.9, 0.12, 0.9, 0x3a3030, lx, ly, lz);
      mesh(boxGeo(0.6, 0.8, 0.6), bulb, lx, ly + 0.55, lz, group);
    } else {
      // A paper star lamp: two crossed glowing boxes.
      mesh(boxGeo(1.0, 1.0, 0.3), bulb, lx, ly + 0.2, lz, group).rotation.z = Math.PI / 4;
      mesh(boxGeo(0.3, 1.0, 1.0), bulb, lx, ly + 0.2, lz, group).rotation.x = Math.PI / 4;
    }
    c.lamp(lx, ly - 0.3, lz, 14, 17, 0xffc27a, true);
  }

  // ---- Stations --------------------------------------------------------------------------
  const hearth = w.places.hearth;
  if (hearth && rng.chance(0.8)) rugs.push({ x: hearth.x, z: hearth.z + 2.5, w: rng.range(7, 10), d: rng.range(4, 5.5), round: rng.chance(0.4) });
  c.populate(); // how many: the engine's director decides, from the viewer's "people" setting
  sweeper(c, bay);
  if (rng.chance(0.6)) {
    const sp = w.spot(3, rng);
    if (sp) rugs.push({ x: sp.x, z: sp.z, w: rng.range(5, 8), d: rng.range(3.5, 5), round: rng.chance(0.5) });
  }
  b.build(group);

  // ---- Floor: painted last, so it shows the sawdust stations asked for ---------------
  paintFloor(c.ground, rng, noise, c, rugs, bay.dust);
  c.ground.freeze();
  outside(c, rng);
}

/**
 * After a station is retired: Santa and carriers stop visiting it at once. The
 * engine later hides its things and frees its circle; any extra obstacles a
 * station claimed (a conveyor's ends) are freed here at the same moment.
 */
function sweeper(c: Chunk, bay: Bay): void {
  const gone = new Set<Activity>();
  let clock = 0;
  c.acts.push({
    update(dt) {
      if ((clock += dt) < 1) return;
      clock = 0;
      for (const a of c.acts) {
        if (!a.retired || a.x === undefined) continue;
        if (!gone.has(a)) {
          gone.add(a);
          const k = bay.stations.findIndex((s) => s.x === a.x && s.z === a.z);
          if (k >= 0) bay.stations.splice(k, 1);
        }
        const more = extras.get(a);
        if (a.cleared && more) {
          for (const o of more) c.world.obstacles.splice(c.world.obstacles.indexOf(o) >>> 0, 1);
          extras.delete(a);
        }
      }
    },
  });
}

// ---- Floor painting -----------------------------------------------------------------

function paintFloor(g: Ground, rng: RNG, noise: Noise2D, c: Chunk, rugs: Rug[], dust: { x: number; z: number; r: number }[]): void {
  const ctx = g.ctx;
  const img = ctx.getImageData(0, 0, g.tw, g.th);
  const d = img.data;
  const wood = rng.pick(FLOORS);
  const along = rng.chance(0.7); // planks across the screen, or running away from us
  const pw = rng.int(7, 11); // plank width in texels
  const len = rng.int(30, 70); // plank length in texels
  const salt = rng.range(0, 100);
  const hash = (a: number, b: number) => {
    const h = Math.sin(a * 127.1 + b * 311.7 + salt) * 43758.5453;
    return h - Math.floor(h);
  };
  const wallT = Math.round(g.ty(c.z0 + COURT));
  for (let y = 0; y < g.th; y++) {
    for (let x = 0; x < g.tw; x++) {
      const j = (y * g.tw + x) * 4;
      // World texel coordinates, so snow drifts and boards line up between bays.
      const gx = x + c.x0 * g.tpu;
      const gy = y + c.z0 * g.tpu;
      d[j + 3] = 255;
      if (y < wallT) {
        const sn = 0.9 + 0.1 * fbm(noise, gx / 40, gy / 40, 3) + (hash(gx, gy) - 0.5) * 0.03;
        d[j] = 232 * sn;
        d[j + 1] = 238 * sn;
        d[j + 2] = 252 * sn;
        continue;
      }
      // Plank coordinates: u along the board, v across it.
      const u = along ? gx : gy;
      const v = along ? gy : gx;
      const row = Math.floor(v / pw);
      const off = hash(row, 1) * len;
      const seg = Math.floor((u + off) / len);
      const tone = 0.86 + hash(row, seg) * 0.22;
      // Grain: noise stretched along the board.
      const grain = 0.94 + 0.12 * noise((u + seg * 31) / 22, v / 1.7 + row * 7);
      const edge = v % pw === 0 || Math.floor((u + off) % len) === 0 ? 0.74 : 1;
      const wear = 0.94 + 0.1 * fbm(noise, gx / 90, gy / 90, 3);
      const k = tone * grain * edge * wear;
      d[j] = wood[0] * k;
      d[j + 1] = wood[1] * k;
      d[j + 2] = wood[2] * k;
    }
  }
  ctx.putImageData(img, 0, 0);
  // A dark threshold beam at the bay's left edge: a change of wood reads as a new room.
  ctx.fillStyle = 'rgba(60,36,22,0.9)';
  ctx.fillRect(0, wallT, 3, g.th - wallT);

  for (const r of rugs) {
    const col = rng.pick(RUGS);
    const trim = rng.pick(RUGS.filter((q) => q !== col));
    const [rx, rz, rw, rd] = [g.tx(r.x), g.ty(r.z), r.w * g.tpu, r.d * g.tpu];
    const shape = (inset: number) => {
      ctx.beginPath();
      if (r.round) ctx.ellipse(rx, rz, rw / 2 - inset, rd / 2 - inset, 0, 0, Math.PI * 2);
      else ctx.rect(rx - rw / 2 + inset, rz - rd / 2 + inset, rw - inset * 2, rd - inset * 2);
    };
    shape(0);
    ctx.fillStyle = trim;
    ctx.fill();
    shape(3);
    ctx.fillStyle = col;
    ctx.fill();
    shape(6);
    ctx.strokeStyle = 'rgba(240,226,190,0.8)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // A pattern in the middle: stripes, a diamond row or dots.
    ctx.save();
    shape(8);
    ctx.clip();
    ctx.fillStyle = trim;
    const pat = rng.int(0, 2);
    for (let k = -14; k <= 14; k++) {
      const px = Math.round(rx + k * 6);
      if (pat === 0) ctx.fillRect(px, rz - rd / 2, 2, rd);
      else if (pat === 1) {
        ctx.beginPath();
        ctx.moveTo(px, rz - 4), ctx.lineTo(px + 3, rz), ctx.lineTo(px, rz + 4), ctx.lineTo(px - 3, rz);
        ctx.fill();
      } else for (let q = -3; q <= 3; q++) ctx.fillRect(px, Math.round(rz + q * 6), 2, 2);
    }
    ctx.restore();
    if (!r.round) {
      // Fringe on the short ends.
      ctx.fillStyle = 'rgba(236,224,196,0.9)';
      for (let q = rz - rd / 2 + 1; q < rz + rd / 2; q += 2) ctx.fillRect(rx - rw / 2 - 2, q, 2, 1), ctx.fillRect(rx + rw / 2, q, 2, 1);
    }
  }

  // Sawdust: pale speckle around carpentry; footprints show in it (surface 1).
  for (const s of dust) {
    const pts: { x: number; z: number }[] = [];
    for (let a = 0; a < 20; a++) {
      const th = (a / 20) * Math.PI * 2;
      const rr = s.r * (0.8 + 0.25 * noise(Math.cos(th) * 2 + s.x, Math.sin(th) * 2));
      pts.push({ x: s.x + Math.cos(th) * rr, z: s.z + Math.sin(th) * rr * 0.8 });
    }
    g.markSurface(1, pts);
    for (let n = 0; n < s.r * s.r * 110; n++) {
      const a = rng.range(0, Math.PI * 2);
      const rr = Math.sqrt(rng.next()) * s.r;
      ctx.fillStyle = rng.pick(['#e8cf98', '#f0dcae', '#d8b880']);
      ctx.fillRect(Math.round(g.tx(s.x + Math.cos(a) * rr)), Math.round(g.ty(s.z + Math.sin(a) * rr * 0.8)), 1, 1);
    }
  }
  // Footprints: invisible on bare boards (they heal at once), dark dents in sawdust.
  g.styles[0] = { mul: [1, 1, 1], decay: 5 };
  g.styles[1] = { mul: [0.8, 0.72, 0.62], decay: 0.04 };
}

// ---- Wall pieces --------------------------------------------------------------------

function windowHoles(style: 'grid' | 'arch' | 'tall' | 'round' | 'wide', cx: number, rng: RNG): Hole[] {
  const flat = (v: number) => () => v;
  switch (style) {
    case 'grid': {
      const hw = rng.pick([3, 4]);
      return [{ x0: cx - hw, x1: cx + hw, lo: flat(2), hi: flat(7.4) }];
    }
    case 'arch':
      // Each board ends at the height of a half circle: a stepped arch.
      return [{ x0: cx - 3, x1: cx + 3, lo: flat(1.6), hi: (x) => 5.6 + 2.2 * Math.sqrt(Math.max(0, 1 - ((x - cx) / 3) ** 2)) }];
    case 'tall':
      return [-3, 3].map((dx) => ({ x0: cx + dx - 1, x1: cx + dx + 1, lo: flat(1.4), hi: flat(7.8) }));
    case 'round': {
      const disc = (x: number) => Math.sqrt(Math.max(0, 2.8 ** 2 - (x - cx) ** 2)) + 0.3;
      return [{ x0: cx - 3, x1: cx + 3, lo: (x) => 4.8 - disc(x), hi: (x) => 4.8 + disc(x) }];
    }
    case 'wide':
      return [{ x0: cx - 5, x1: cx + 5, lo: flat(3), hi: flat(6.6) }];
  }
}

/** Glazing bars and a sill. The bars are what draws the cross shadows on the floor. */
function windowTrim(bay: Bay, p: Put, h: Hole, col: number, rng: RNG): void {
  const cx = (h.x0 + h.x1) / 2;
  const w = h.x1 - h.x0;
  const lo = h.lo(cx);
  const hi = h.hi(cx);
  const z = bay.wallZ - WALL_T / 2;
  p(0.16, hi - lo, 0.3, col, cx, lo, z);
  if (w >= 6) p(0.16, hi - lo, 0.3, col, cx - w / 4, lo, z), p(0.16, hi - lo, 0.3, col, cx + w / 4, lo, z);
  for (let y = lo + 1.8; y < hi - 0.6; y += 1.8) p(w, 0.16, 0.3, col, cx, y, z);
  const sy = h.lo(cx + w / 2 - 0.5);
  p(w + 0.5, 0.2, 0.9, col, cx, sy - 0.2, bay.wallZ + 0.1);
  // Something on the sill: candles, a toy, or nothing.
  const what = rng.int(0, 2);
  if (what === 0)
    for (const dx of [-w / 3, w / 3]) {
      p(0.22, 0.5, 0.22, 0xf4f0e6, cx + dx, sy, bay.wallZ + 0.2);
      mesh(boxGeo(0.14, 0.2, 0.14), bay.glow(0xffc860, 0.7), cx + dx, sy + 0.6, bay.wallZ + 0.2, bay.c.group);
    }
  if (what === 1) toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), cx + rng.range(-1, 1), sy, bay.wallZ + 0.2, 0.8);
}

function wreath(p: Put, x: number, y: number, z: number): void {
  for (let a = 0; a < 10; a++) {
    const th = (a / 10) * Math.PI * 2;
    p(0.5, 0.5, 0.3, a % 2 ? 0x2f6a3a : 0x3f7f46, x + Math.cos(th) * 0.8, y + Math.sin(th) * 0.8, z);
  }
  p(0.5, 0.4, 0.35, 0xc8343a, x, y - 1.0, z);
}

/** Garland swags with twinkling bulbs, bunting, or paper chains along the beam. */
function garland(bay: Bay, p: Put, rng: RNG, x0: number, x1: number): void {
  const kind = rng.int(0, 2);
  const hues = rng.pick([[0xff5a4a, 0xffd24a, 0x5ad07a, 0x58a8ff, 0xff8ad0], [0xc8343a, 0xf0ece0, 0x2f8a4a], [0xffd24a, 0xf0ece0]]);
  const z = bay.wallZ + 0.7;
  for (let x = x0 + 0.5; x < x1; x += 0.75) {
    const u = ((x - x0) % 6) / 6; // one swag per 6 units
    const y = 8.4 - Math.sin(u * Math.PI) * 1.0;
    const n = Math.round((x - x0) / 0.75);
    if (kind === 0) {
      p(0.7, 0.45, 0.4, n % 3 ? 0x2f6a3a : 0x3a7a42, x, y - 0.2, z);
      if (n % 2 === 0) mesh(boxGeo(0.2, 0.2, 0.2), bay.glow(hues[n % hues.length], 0.75, BLINKS[n % 3]), x, y - 0.35, z + 0.25, bay.c.group);
    } else if (kind === 1) {
      p(0.12, 0.12, 0.12, 0xe8dcc0, x, y, z);
      if (n % 2 === 0) p(0.5, 0.6, 0.06, hues[(n / 2) % hues.length], x, y - 0.6, z);
    } else p(0.55, 0.3, 0.3, hues[n % hues.length], x, y - 0.15, z);
  }
}

function fireplace(bay: Bay, p: Put, rng: RNG, cx: number): void {
  const { c, wallZ: z0 } = bay;
  const bw = 7;
  const dep = 2;
  const ow = 3.2;
  const oh = 2.4;
  // Stone chimney breast from rows of jittered blocks (front faces and tops both show).
  const stone = (x: number, y: number, wd: number, h: number, zf: number) => {
    for (let yy = y, r = 0; yy < y + h - 0.01; yy += 0.6, r++) {
      for (let xx = x - wd / 2 + (r % 2 ? 0.45 : 0); xx < x + wd / 2 - 0.01; xx += 0.9) {
        const w2 = Math.min(0.9, x + wd / 2 - xx);
        p(w2 - 0.04, Math.min(0.6, y + h - yy) - 0.04, zf - z0 + rng.range(-0.04, 0.04), rng.pick(STONE), xx + w2 / 2, yy, (z0 + zf) / 2);
      }
    }
  };
  const side = (bw - ow) / 2;
  stone(cx - ow / 2 - side / 2, 0, side, oh, z0 + dep);
  stone(cx + ow / 2 + side / 2, 0, side, oh, z0 + dep);
  stone(cx, oh, bw, 1, z0 + dep);
  stone(cx, oh + 1, bw - 1.6, WALL_H - oh - 1, z0 + dep - 0.4);
  p(ow, oh, 0.4, 0x241a18, cx, 0, z0 + 0.3); // soot-black back
  p(bw + 1, 0.3, 2.8, 0x6a4228, cx, oh + 0.6, z0 + 1.2); // mantel
  p(bw + 2, 0.14, 2.4, 0x8a8480, cx, 0, z0 + dep + 1.1); // hearth stone
  for (let k = 0, n = rng.int(3, 5); k < n; k++) {
    // Stockings hanging off the mantel.
    const sx = cx - (n - 1) * 0.7 + k * 1.4;
    const col = rng.pick([0xc8343a, 0x2f6a44, 0xf0ece0, 0x2c3f78]);
    p(0.45, 0.8, 0.2, col, sx, oh - 0.4, z0 + 2.6);
    p(0.5, 0.22, 0.22, 0xf4f4f0, sx, oh + 0.3, z0 + 2.6);
    p(0.35, 0.25, 0.4, col, sx + 0.15, oh - 0.45, z0 + 2.75);
  }
  for (const dx of [-3, 3]) {
    p(0.22, 0.6, 0.22, 0xf4f0e6, cx + dx, oh + 0.9, z0 + 1.2);
    mesh(boxGeo(0.14, 0.2, 0.14), bay.glow(0xffc860, 0.7), cx + dx, oh + 1.6, z0 + 1.2, c.group);
  }
  p(1.8, 0.3, 0.4, 0x4a2e1e, cx, 0.1, z0 + 1.0, 0.2);
  p(1.8, 0.3, 0.4, 0x5a3624, cx, 0.1, z0 + 1.4, -0.2);
  // Flames: unlit glowing boxes we squash and stretch. They move, so they live in
  // the chunk's live group (the static group gets merged into one mesh).
  const flames: THREE.Mesh[] = [];
  const flameGeo = new THREE.BoxGeometry(0.4, 1, 0.3).translate(0, 0.5, 0); // own copy: translate would change the cached one
  const cols = [0xffd25a, 0xff9a2a, 0xe0521a, 0xffb040];
  for (let k = 0; k < 6; k++) {
    const m = mesh(flameGeo, bay.glow(cols[k % 4], 1), cx - 0.9 + k * 0.36, 0.35, z0 + 1.1 + (k % 2) * 0.3, c.world.scene);
    m.castShadow = false;
    flames.push(m);
  }
  mesh(boxGeo(2.2, 0.1, 1.0), bay.glow(0xff6a20, 1), cx, 0.06, z0 + 1.2, c.group);
  // A log basket beside the fire; the fire-tending elf fetches from it.
  const lx = cx + bw / 2 + 1.1;
  p(1.2, 0.5, 0.9, 0x7a5a34, lx, 0, z0 + 1.0);
  for (let k = 0; k < 4; k++) p(0.3, 0.3, 1.0, 0x5a3624, lx - 0.35 + (k % 2) * 0.5, 0.5 + Math.floor(k / 2) * 0.28, z0 + 1.0);
  c.world.block(cx, z0 + 1.6, bw / 2 + 0.6, 2.2);
  c.world.block(lx, z0 + 1.0, 0.8);
  const hearth = bay.spot('hearth', cx, z0 + dep + 2.8, 3);
  bay.spot('logs', lx, z0 + 2.4);
  const light = c.lamp(cx, 1.6, z0 + 3.2, 16, 22, 0xff9440, true, 0.22);
  c.acts.push({
    update(dt, t) {
      // `n` is a 0..1 boost a tending elf gives the fire when adding a log.
      hearth.n = Math.max(0, hearth.n - dt * 0.06);
      light.power = 16 * (1 + hearth.n * 0.5);
      for (let k = 0; k < flames.length; k++) {
        const f = flames[k];
        f.scale.y = (0.8 + 0.45 * Math.sin(t * 8.3 + k * 1.9) * Math.sin(t * 5.1 + k)) * (1 + hearth.n * 0.7) * (k % 2 ? 1.1 : 0.8);
        f.scale.x = 0.9 + 0.2 * Math.sin(t * 6.7 + k * 2.3);
      }
    },
  });
}

/** A shelf unit packed with finished toys, drawn into a Put (merged with the bay). */
export function shelfUnit(p: Put, rng: RNG, cx: number, z0: number, ry: number, width: number): number {
  const wood = rng.pick(WOODS);
  const f = frame(p, cx, z0 + 0.8, ry);
  const tiers = rng.int(3, 5);
  const top = 1 + tiers * 1.3;
  f(0.2, top, 1.4, wood, -width / 2, 0, 0), f(0.2, top, 1.4, wood, width / 2, 0, 0);
  f(width, top, 0.1, shade(wood, 0.7), 0, 0, -0.65);
  for (let k = 0; k <= tiers; k++) {
    const y = 0.3 + k * 1.3;
    f(width + 0.2, 0.14, 1.4, wood, 0, y, 0);
    if (k === tiers) break;
    for (let x = -width / 2 + 0.7; x < width / 2 - 0.5; x += rng.range(0.9, 1.3))
      if (rng.chance(0.85)) toy(f, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), x, y + 0.14, rng.range(-0.15, 0.15), 0.85);
  }
  return top;
}

function board(bay: Bay, p: Put, cx: number): void {
  // The Big List: parchment on the wall in a wooden frame.
  const { c, wallZ: z } = bay;
  const tex = new THREE.CanvasTexture(paintBoard(c.rng));
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = mesh(new THREE.PlaneGeometry(7, 5), new THREE.MeshLambertMaterial({ map: tex }), cx, 4.2, z + 0.08, c.group);
  m.userData.dynamic = true; // keep its uvs: static merging drops them
  p(7.6, 0.3, 0.3, 0x5a3a24, cx, 6.7, z + 0.1), p(7.6, 0.3, 0.3, 0x5a3a24, cx, 1.4, z + 0.1);
  p(0.3, 5.6, 0.3, 0x5a3a24, cx - 3.65, 1.4, z + 0.1), p(0.3, 5.6, 0.3, 0x5a3a24, cx + 3.65, 1.4, z + 0.1);
  bay.spot('board', cx, z + 2.6);
  c.world.block(cx, z + 0.6, 3.6, 0.6);
}

function tree(bay: Bay, p: Put, rng: RNG, x: number, z: number): void {
  const { c } = bay;
  const h = rng.range(6.5, 8.5);
  const { geometry, radius } = firGeometry(rng, h);
  mesh(geometry, vcol, x, 0, z, c.group);
  const hues = rng.pick([[0xff4a3a, 0xffd23a, 0x4ad07a, 0x4aa8ff, 0xff7ad0], [0xfff0c0], [0xff4a3a, 0xfff0c0], [0x7ad0ff, 0xffffff]]);
  for (let k = 0; k < 24; k++) {
    const f = rng.range(0.1, 0.85);
    const r = radius * (1 - f * 0.8) * 0.95 + 0.1;
    const a = rng.range(-0.3, Math.PI + 0.3); // mostly on the side facing us
    mesh(boxGeo(0.22, 0.22, 0.22), bay.glow(rng.pick(hues), 0.85, rng.pick(BLINKS)), x + Math.cos(a) * r, 1.2 + f * (h - 1.6), z + Math.sin(a) * r, c.group);
  }
  mesh(boxGeo(0.6, 0.6, 0.2), bay.glow(0xfff0a0, 1), x, h + 0.2, z, c.group).rotation.z = Math.PI / 4;
  // A pile of presents at its foot; more appear as wrapping elves bring theirs.
  const pile = new THREE.Group();
  for (let k = 0; k < 14; k++) {
    const a = rng.range(-0.1, Math.PI + 0.1);
    const r = rng.range(radius * 0.8, radius + 1.4);
    const s = rng.range(0.6, 1.0);
    const g = new THREE.Group();
    const put = (w2: number, h2: number, d2: number, col: number, x2: number, y2: number, z2: number, r2 = 0) => {
      box(w2, h2, d2, col, x2, y2, z2, g).rotation.y = r2;
    };
    present(put, s, s * rng.range(0.6, 1), s, rng.pick(PAPERS), rng.pick(RIBBONS), 0, 0, 0, rng.range(-0.4, 0.4));
    c.world.cam.place(g, x + Math.cos(a) * r, z + Math.sin(a) * r * 0.8);
    g.visible = k < 6;
    pile.add(g);
  }
  c.world.scene.add(pile); // live: presents appear one by one
  c.world.block(x, z, radius + 0.6);
  const s = bay.spot('pile', x, z + radius + 1.8);
  s.n = 6;
  s.data = pile;
  c.lamp(x, 3, z + 2.5, 5, 10, 0xffd0a0, true);
  void p;
}

// ---- The floor plan --------------------------------------------------------------------
// Five rows across the hall, 7 units apart. Each row is cut into segments with
// aisles between: workbench islands (stations come and work AT these), toy
// racks, stacks of crates and presents, the odd sleigh, and open yards that
// floor stations (the train, the rocking horse, wind-up races) need. Some bays
// give one row to a long conveyor belt. Everything here is static: it is the
// room, and stays whether or not anyone is working.

const SLOT = 3.2; // one elf's share of a workbench
const CLUTTER = ['vise', 'pots', 'tray', 'offcuts', 'toy', 'spools', 'jar'] as const;

function hallFloor(bay: Bay, p: Put, rng: RNG): { x: number; z: number }[] {
  const { c, wallZ: wz } = bay;
  const w = c.world;
  const islands: { x: number; z: number }[] = [];
  const wood = rng.pick(WOODS);
  const beltRow = rng.chance(0.35) ? rng.int(1, 3) : -1;
  const fire = w.places.hearth;
  let sleigh = rng.chance(0.4);
  for (let r = 0; r < 5; r++) {
    const z = wz + 8.5 + r * 7;
    let opened = false; // at most one open yard per row
    if (r === beltRow) {
      belt(bay, p, rng, z);
      continue;
    }
    let x = c.x0 + rng.range(1.5, 4);
    for (;;) {
      let kind = sleigh && rng.chance(0.2) ? 'sleigh' : rng.pick(['bench', 'bench', 'bench', 'bench', 'open', 'racks', 'stack'] as const);
      if (kind === 'open' && opened) kind = 'bench';
      if (kind === 'open') opened = true;
      const slots = rng.int(2, 4);
      const len = kind === 'bench' ? slots * SLOT : kind === 'sleigh' ? 6 : rng.range(5, 9);
      if (x + len > c.x0 + c.size - 1.5) break;
      const cx = x + len / 2;
      x += len + rng.range(2.4, 3.6); // the aisle after it
      // Keep clear of what is already there, and leave the hearth side cosy and open.
      if (kind === 'open' || (fire && r === 0 && Math.abs(cx - fire.x) < len / 2 + 5)) continue;
      let free = true;
      for (let u = -len / 2; u <= len / 2 + 0.01; u += 1.5) if (!w.isFree(cx + u, z, 1.2)) free = false;
      if (!free) continue;
      if (kind === 'bench') {
        workbench(bay, p, rng, cx, z, slots, wood);
        islands.push({ x: cx, z });
        // Often a row of storage in front: crates, sacks, wrapped presents.
        if (rng.chance(0.35)) {
          rack(p, rng, cx, z + 2.4, len - 1);
          for (let u = -len / 2 + 1.2; u <= len / 2 - 1.2; u += 1.6) w.block(cx + u, z + 2.4, 0.9, 0.7);
        } else if (rng.chance(0.75)) {
          for (let u = -len / 2 + 0.7; u < len / 2 - 0.5; u += rng.range(1.2, 1.7)) {
            const k = rng.int(0, 2);
            if (k === 0) crate(p, cx + u, z + 2.3, rng.pick(WOODS), 0.9);
            else if (k === 1) sack(p, rng, cx + u, z + 2.3);
            else present(p, 0.8, 0.6, 0.8, rng.pick(PAPERS), rng.pick(RIBBONS), cx + u, 0, z + 2.3, rng.range(-0.3, 0.3));
            w.block(cx + u, z + 2.3, 0.7);
          }
        }
      } else if (kind === 'racks') {
        rack(p, rng, cx, z, len);
        for (let u = -len / 2 + 0.8; u <= len / 2 - 0.8; u += 1.6) w.block(cx + u, z, 0.9, 0.7);
      } else if (kind === 'stack') {
        dressing(p, rng, rng.pick(['heap', 'toys', 'shelf'] as const), cx, z);
        for (let u = -len / 2 + 1; u <= len / 2 - 1; u += 2) crate(p, cx + u, z + 1.6, rng.pick(WOODS), rng.range(0.8, 1.1), rng.range(-0.3, 0.3));
        w.block(cx, z + 0.6, len / 2, 1.8);
      } else {
        dressing(p, rng, 'sleigh', cx, z);
        w.block(cx, z, 3.2, 1.8);
        sleigh = false;
      }
    }
  }
  return islands;
}

/**
 * A long workbench of `slots` places. Its legs sit at the joints between places,
 * and so do its obstacles and its clutter: the middle of each place stays free
 * for a station to come and work there (its centre is registered in bay.benches).
 */
function workbench(bay: Bay, p: Put, rng: RNG, cx: number, z: number, slots: number, wood: number): void {
  const len = slots * SLOT;
  p(len, 0.14, 1.1, wood, cx, BENCH_H - 0.14, z);
  p(len - 0.2, 0.08, 0.9, shade(wood, 0.75), cx, 0.2, z); // a shelf underneath
  for (let j = 0; j <= slots; j++) {
    const jx = cx - len / 2 + Math.min(len - 0.1, Math.max(0.1, j * SLOT));
    p(0.14, BENCH_H - 0.14, 0.14, 0x4a2e1e, jx, 0, z - 0.45), p(0.14, BENCH_H - 0.14, 0.14, 0x4a2e1e, jx, 0, z + 0.45);
    bay.c.world.block(jx, z, 0.6, 0.7);
    clutter(p, rng, rng.pick(CLUTTER), jx + (j === 0 ? 0.35 : j === slots ? -0.35 : 0), BENCH_H, z + rng.range(-0.25, 0.25));
    if (j < slots) {
      const sx = cx - len / 2 + (j + 0.5) * SLOT;
      bay.benches.push({ x: sx, z });
      bay.spot('bench', sx, z);
      // Boxes and offcuts on the shelf underneath (glimpsed past the top).
      if (rng.chance(0.7)) p(0.8, 0.4, 0.6, rng.pick([0xc8a070, 0xb89a6a, rng.pick(PAPERS)]), sx + rng.range(-0.8, 0.8), 0.28, z + 0.1);
    }
  }
}

/** Small things that live on benches between the work places. */
function clutter(p: Put, rng: RNG, kind: (typeof CLUTTER)[number], x: number, y: number, z: number): void {
  if (kind === 'vise') p(0.34, 0.3, 0.34, 0x5a5a66, x, y, z), p(0.1, 0.1, 0.5, 0x8a8a94, x, y + 0.2, z);
  else if (kind === 'pots') for (let i = 0; i < 3; i++) p(0.24, 0.26, 0.24, rng.pick(TOY_COLS), x - 0.25 + i * 0.25, y, z + (i % 2) * 0.15);
  else if (kind === 'tray') p(0.6, 0.08, 0.4, 0x6a4a34, x, y, z), p(0.4, 0.08, 0.1, 0x8a8a94, x, y + 0.08, z), p(0.12, 0.1, 0.3, 0x7a4a2c, x + 0.15, y + 0.08, z);
  else if (kind === 'offcuts') for (let i = 0; i < 3; i++) p(0.5, 0.1, 0.18, 0xd8b07a, x, y + i * 0.1, z, rng.range(-0.6, 0.6));
  else if (kind === 'toy') toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), x, y, z, 0.8);
  else if (kind === 'spools') for (let i = 0; i < 2; i++) p(0.22, 0.3, 0.22, rng.pick(RIBBONS), x - 0.15 + i * 0.3, y, z);
  else p(0.26, 0.34, 0.26, 0xd8dce4, x, y, z), p(0.06, 0.3, 0.06, 0xe8d0a0, x, y + 0.3, z);
}

/** A low open rack: two shelves of finished toys you can see from above. */
function rack(p: Put, rng: RNG, cx: number, z: number, len: number): void {
  const wood = rng.pick(WOODS);
  for (const y of [0.15, 1.0]) {
    p(len, 0.1, 0.9, wood, cx, y, z);
    for (let u = -len / 2 + 0.5; u < len / 2 - 0.4; u += rng.range(0.75, 1.0))
      if (rng.chance(0.85)) toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), cx + u, y + 0.1, z + rng.range(-0.15, 0.15), y > 0.5 ? 1 : 0.75);
  }
  for (let u = -len / 2; u <= len / 2 + 0.01; u += len / Math.ceil(len / 3)) p(0.12, 1.1, 0.9, shade(wood, 0.8), cx + u, 0, z);
}

/**
 * A long belt right across the bay, always running: toys drop from a hopper at
 * one end, glide along and tip into a sack at the other. (A bay job, not a
 * station: it runs whether or not elves are tending it.)
 */
function belt(bay: Bay, p: Put, rng: RNG, z: number): void {
  const { c } = bay;
  const xa = c.x0 + 4;
  const xb = c.x0 + c.size - 4;
  const col = rng.pick([0x5a3a24, 0x3a4a5a, 0xa8302c, 0x2f6a44]);
  p(xb - xa, 0.14, 1.1, col, (xa + xb) / 2, 0.6, z);
  p(xb - xa, 0.04, 0.9, 0x3a3434, (xa + xb) / 2, 0.74, z);
  for (let x = xa; x <= xb + 0.01; x += 6) {
    p(0.16, 0.6, 0.9, col, x, 0, z);
    c.world.block(x, z, 0.6, 0.7);
  }
  p(1.4, 1.6, 1.4, col, xa - 0.6, 0, z - 0.2); // hopper
  p(1.6, 0.3, 1.6, shade(col, 1.2), xa - 0.6, 1.6, z - 0.2);
  sack(p, rng, xb + 1.0, z + 0.3);
  c.world.block(xa - 0.6, z, 1.0), c.world.block(xb + 1, z, 1.0);
  // Places to tend the belt: between its legs (the legs carry the obstacles).
  const spots: number[] = [];
  for (let x = xa + 3; x < xb - 1; x += 6) spots.push(x);
  bay.spot('belt', spots[0], z).data = spots;
  const toys = [0, 1, 2, 3, 4, 5, 6, 7].map(() => {
    const g = toyGroup(rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), 0.9);
    c.world.scene.add(g);
    return g;
  });
  const L = xb - xa - 0.6;
  c.acts.push({
    update(_dt, t) {
      for (let i = 0; i < toys.length; i++) {
        const u = (t * 0.6 + (i * L) / toys.length) % L;
        c.world.cam.place(toys[i], xa + 0.3 + u, z, 0.76);
      }
    },
  });
}

/** Unattended things: a sleigh in for repairs, a heap of presents, a cluttered bench... */
function dressing(p: Put, rng: RNG, kind: 'shelf' | 'sleigh' | 'heap' | 'bench' | 'toys', x: number, z: number): void {
  const pick = () => rng.pick(TOY_KINDS);
  const col = () => rng.pick(TOY_COLS);
  if (kind === 'shelf') {
    // A low display table of finished toys (a tall shelf out on the floor would hide the room).
    const wd = rng.range(2.6, 3.6);
    p(wd, 0.12, 1.2, rng.pick(WOODS), x, 0.7, z);
    p(wd - 0.2, 0.7, 1.0, shade(rng.pick(WOODS), 0.8), x, 0, z);
    for (let tx = -wd / 2 + 0.45; tx < wd / 2 - 0.3; tx += 0.8) toy(p, pick(), col(), col(), x + tx, 0.82, z + rng.range(-0.2, 0.2), 1.1);
    return;
  }
  if (kind === 'sleigh') {
    // Santa's sleigh in for a polish: curled runners, a deep red body, a gold rail.
    const f = frame(p, x, z, rng.chance(0.5) ? 0 : Math.PI);
    const body = rng.pick([0xb02a2a, 0x2a6a3a, 0x8a2a4a]);
    for (const sz of [-0.9, 0.9]) {
      f(4.6, 0.16, 0.16, 0xe8c040, 0, 0, sz);
      f(0.16, 0.7, 0.16, 0xe8c040, 2.3, 0, sz), f(0.5, 0.16, 0.16, 0xe8c040, 2.1, 0.7, sz);
      for (const sx of [-1.4, 0, 1.2]) f(0.12, 0.5, 0.12, 0xe8c040, sx, 0.1, sz);
    }
    f(3.6, 0.9, 2.0, body, -0.3, 0.6, 0);
    f(1.2, 1.2, 2.0, body, -1.6, 1.5, 0); // the high back
    f(2.2, 0.3, 1.6, 0x6a1a1a, -0.2, 1.5, 0); // seat
    f(3.7, 0.14, 2.1, 0xe8c040, -0.3, 1.5, 0);
    present(f, 0.8, 0.6, 0.8, rng.pick(PAPERS), rng.pick(RIBBONS), -1.6, 2.7, 0.3, 0.3);
    return;
  }
  if (kind === 'heap') {
    // A little mountain of presents, biggest at the bottom.
    for (let layer = 0, y = 0; layer < 3; layer++) {
      const n = 5 - layer * 2;
      const s = 1.1 - layer * 0.2;
      for (let i = 0; i < n; i++) present(p, s, s * 0.8, s, rng.pick(PAPERS), rng.pick(RIBBONS), x + (i - (n - 1) / 2) * s * 0.95 + rng.range(-0.1, 0.1), y, z + rng.range(-0.5, 0.5), rng.range(-0.3, 0.3));
      y += s * 0.8;
    }
    return;
  }
  if (kind === 'bench') {
    // A bench left mid-job: tools, shavings, a half-made toy.
    const wood = rng.pick(WOODS);
    p(2.4, 0.14, 1.1, wood, x, 0.66, z);
    for (const sx of [-1.05, 1.05]) for (const sz of [-0.4, 0.4]) p(0.14, 0.66, 0.14, 0x5a3a24, x + sx, 0, z + sz);
    p(0.6, 0.12, 0.12, 0x7a4a2c, x - 0.7, 0.8, z + 0.2, 0.4), p(0.3, 0.16, 0.16, 0x5a5a66, x - 0.45, 0.8, z + 0.3);
    toy(p, pick(), 0xd8b07a, 0xc89a62, x + 0.4, 0.8, z, 1.1);
    for (let i = 0; i < 6; i++) p(0.2, 0.04, 0.1, 0xe8cf98, x + rng.range(-1.5, 1.5), 0, z + rng.range(0.6, 1.3), rng.range(0, 3));
    return;
  }
  // A heap of finished toys waiting to be sorted.
  for (let i = 0; i < 9; i++) toy(p, pick(), col(), col(), x + rng.range(-1.2, 1.2), i > 5 ? 0.5 : 0, z + rng.range(-0.8, 0.8), rng.range(0.9, 1.2));
}

function sack(p: Put, rng: RNG, x: number, z: number): void {
  const col = rng.pick([0xb89a6a, 0xa8865a, 0xc8a878, 0x9a3a32]);
  p(1.2, 0.9, 1.0, col, x, 0, z);
  p(0.9, 0.4, 0.8, col, x, 0.9, z);
  p(0.4, 0.2, 0.4, shade(col, 0.7), x, 1.3, z);
  if (rng.chance(0.6)) toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), x + 0.2, 1.1, z, 0.7);
}

/** Small snowy pines in the courtyard: seen through the windows. */
function outside(c: Chunk, rng: RNG): void {
  for (let k = rng.int(3, 6); k > 0; k--) {
    const { geometry } = coniferGeometry(rng.fork(), rng.range(3, 5.5));
    mesh(geometry, vcol, c.x0 + rng.range(2, c.size - 2), 0, c.z0 + rng.range(1.2, COURT - 1.8), c.group);
  }
}

export function shade(hex: number, k: number): number {
  return new THREE.Color(hex).multiplyScalar(k).getHex();
}
