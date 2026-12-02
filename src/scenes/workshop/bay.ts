// The workshop: ONE room, laid out fresh from the seed. Seen from above with
// the near side cut away: a snowy courtyard behind the back wall, the back wall
// (five slots between posts: the fireplace, Mrs. Claus's kitchen, the Big List,
// windows, shelves...), low side walls, and the floor with rows of workbenches
// and an open play area at the front for the floor stations (the train, races,
// the doll house). Which slot holds what, the woods, colours, rugs, lamps,
// props and stations all come from the seed, so every seed is a different room.
//
//   z 0 ........ courtyard (snow, open sky; seen through the windows)
//   z 5 ........ back wall
//   z 5.8 ...... floor: two bench rows, then the open front
//   ROOM.near .. the cut-away near edge (the camera side)
import * as THREE from 'three';
import { RNG, Noise2D, fbm } from '../../engine/rng';
import { box, boxGeo, mesh, vcol } from '../../engine/kit';
import type { Activity } from '../../engine/world';
import { Stock, Hop } from '../../engine/stock';
import { coniferGeometry } from '../../engine/flora';
import type { Chunk } from '../../engine/chunks';
import type { Ground } from '../../engine/ground';
import { reveal, Shop, Bay, Batch, Put, Dept, DEPTS, makeBay, extras, BENCH_H, frame, toy, toyGroup, present, crate, solid, BeltInfo, TOY_KINDS, TOY_COLS, PAPERS, RIBBONS, WOODS } from './shop';
import { firGeometry, paintBoard } from './decor';
import { candles, Candles, pegboard, picture, cuckooClock, chalkboard, poinsettia, letterSack, frost, cubby, kitchen, fireside, setupHands } from './fixtures';

export const COURT = 5;
export const WALL_T = 0.8;
export const WALL_H = 10.5;
export const ROOF_Y = 11;
/** Back-wall slots: five of them, SLOT_W wide, between posts. */
const SLOT_W = 9.6;
const SLOTS = 5;
/** The room in world units (inside faces of the walls), and the chunk that holds it. */
export const ROOM = { x0: 5, x1: 5 + SLOT_W * SLOTS, wall: COURT + WALL_T, near: COURT + WALL_T + 28 };
export const CHUNK = 56;
const SIDE_H = 2.4; // the side walls are low, so we can see in

// Floor woods as RGB: honey, pine, walnut, cherry, oak, weathered.
const FLOORS: [number, number, number][] = [
  [178, 122, 72], [200, 152, 98], [128, 84, 52], [158, 88, 60], [170, 128, 86], [156, 134, 108], [186, 140, 92],
];
const RUGS = ['#a8302c', '#2f6a44', '#2c3f78', '#c89a2c', '#7a3a6a', '#2f7a7a', '#b8562c'];
const FRAMES = [0xf0ece0, 0xe8dcc0, 0x5a3a24, 0x3a2a20, 0x4a5a4a];
const STONE = [0x8a8480, 0x9a948c, 0x7a7470, 0xa8a098, 0x847a76];
export const BLINKS: [number, number][] = [[1.3, 0], [1.9, 2], [2.4, 4]];

type Slot = 'window' | 'fire' | 'shelf' | 'board' | 'door' | 'kitchen' | 'tools';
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
  /** A plain coloured work mat (a department's zone) instead of a patterned rug. */
  mat?: string;
}

/** Each department's colour (its mat and its sign). */
const DEPT_COL: Record<Dept, [number, string]> = {
  wood: [0x3f7a4a, '#4a6a3e'],
  paint: [0x2f6fb0, '#3a5a86'],
  sew: [0xc8507a, '#8a4a62'],
  wrap: [0xc8343a, '#8a3a34'],
  mail: [0xd8a030, '#8a6a34'],
  toy: [0x7a4ab0, '#5a4a7a'],
};

export function buildRoom(c: Chunk, shop: Shop, noise: Noise2D): void {
  const { rng, group, world: w } = c;
  const { x0, x1, near } = ROOM;
  const wz = ROOM.wall; // inside face of the back wall
  const bay = makeBay(c, shop, wz);
  const b = new Batch();
  const p = b.put;
  const cd = candles(bay);
  const rugs: Rug[] = [];
  // Keep stations and walkers inside the room: off the courtyard, the back wall,
  // the side walls and the open near edge. Many small circles rather than a few
  // big ones: walkers are pushed away from well beyond an obstacle's edge.
  for (let x = 2; x < CHUNK; x += 4) {
    w.block(x, 3.8, 2.6, 2.6);
    for (let z = near + 2.4; z < CHUNK + 2; z += 4) w.block(x, z, 2.6, 2.6); // the snow beyond the near edge
  }
  for (let z = wz; z < near + 1; z += 3.5) w.block(x0 - 2, z, 2.2, 2.2), w.block(x1 + 2, z, 2.2, 2.2);

  // ---- The back wall: six slots between posts ---------------------------------------
  const wallWood = rng.pick([0x8a5a36, 0x9a6a40, 0x7a4e30, 0xa07850, 0x6e4a34]);
  const postWood = rng.pick([0x5a3a24, 0x4a2e1e, 0x6a4228]);
  const frameCol = rng.pick(FRAMES);
  const winStyle = rng.pick(['grid', 'arch', 'tall', 'round', 'wide'] as const);
  // Always a fireplace, Mrs. Claus's kitchen and the Big List; the rest windows
  // (at least two), with now and then the toy shelves, a tool wall or the big doors.
  const slots: Slot[] = Array<Slot>(SLOTS).fill('window');
  for (const kind of ['fire', 'kitchen', 'board', 'shelf', 'tools', 'door'] as const) {
    const free = slots.map((k, j) => (k === 'window' ? j : -1)).filter((j) => j >= 0);
    const odds = { fire: 1, kitchen: 1, board: 1, shelf: 0.75, tools: 0.5, door: 0.25 }[kind];
    if (free.length > 2 && rng.chance(odds)) slots[rng.pick(free)] = kind;
  }
  const holes: Hole[] = [];
  slots.forEach((kind, j) => {
    const cx = x0 + SLOT_W / 2 + j * SLOT_W;
    if (kind === 'window') {
      const hs = windowHoles(winStyle, cx, rng);
      holes.push(...hs);
      wallBits(bay, p, rng, cx, hs, cd);
    }
    if (kind === 'fire') fireplace(bay, p, rng, cx, cd);
    if (kind === 'kitchen') kitchen(bay, p, rng, cx, cd);
    if (kind === 'tools') {
      // A tool wall: a big pegboard over a narrow bench with a vise, a chalkboard beside it.
      pegboard(p, rng, cx - 1.5, 2.0, wz, 5.4, 3.6);
      chalkboard(bay, p, rng, cx + 2.9, 3.0, wz);
      p(5.6, 0.12, 0.9, rng.pick(WOODS), cx - 1.5, 1.0, wz + 0.5), p(5.4, 1.0, 0.1, shade(rng.pick(WOODS), 0.7), cx - 1.5, 0, wz + 0.1);
      p(0.4, 0.34, 0.4, 0x5a5a66, cx - 3.6, 1.12, wz + 0.6), p(0.1, 0.1, 0.5, 0x8a8a94, cx - 3.6, 1.36, wz + 0.8);
      for (let i = 0; i < 4; i++) p(0.3, 0.3, 0.3, rng.pick([0x5a5a66, 0xc8a070, 0xa8302c]), cx - 2.2 + i * 0.7, 1.12, wz + 0.5);
      w.block(cx - 1.5, wz + 0.6, 2.9, 0.6);
      poinsettia(p, rng, cx + 2.9, 0, wz + 0.6);
    }
    if (kind === 'shelf') {
      bay.spot('shelf', cx, wz + 2.4).n = shelfUnit(p, rng, cx, wz, 0, rng.int(6, 8));
      w.block(cx, wz + 0.8, 4.0, 1.2);
    }
    if (kind === 'board') {
      board(bay, p, cx);
      // Sacks of letters waiting to be read, either side of the List.
      for (const dx of [-3.3, 3.3]) if (rng.chance(0.75)) letterSack(p, rng, cx + dx, wz + 1.2);
      w.block(cx - 3.3, wz + 1.4, 0.9), w.block(cx + 3.3, wz + 1.4, 0.9);
    }
    if (kind === 'door') {
      // Big double doors (closed) with iron straps and a wreath above.
      for (const dx of [-1.3, 1.3]) {
        p(2.5, 6.5, 0.3, postWood, cx + dx, 0, wz + 0.1);
        for (const y of [1.2, 5.0]) p(2.2, 0.2, 0.36, 0x3a3434, cx + dx, y, wz + 0.1);
      }
      wreath(p, cx, 7.6, wz + 0.3);
      rugs.push({ x: cx, z: wz + 1.6, w: 4, d: 2, round: false });
      for (const dx of [-3.2, 3.2]) poinsettia(p, rng, cx + dx, 0, wz + 0.6, 1.1);
      letterSack(p, rng, cx + 3.2, wz + 1.8);
      w.block(cx + 3.2, wz + 2.0, 0.9);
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
  for (const h of holes) windowTrim(bay, p, h, frameCol, rng, cd);
  for (let j = 0; j <= SLOTS; j++) p(1, WALL_H + 0.3, 1.4, postWood, x0 + j * SLOT_W, 0, wz - 0.1);
  cuckooClock(bay, p, rng, x0 + SLOT_W * rng.int(1, SLOTS - 1), 5.4, wz + 0.6);
  p(x1 - x0 + 1, 0.7, 1.0, postWood, (x0 + x1) / 2, 8.6, wz + 0.1);
  p(x1 - x0, 0.4, 0.2, postWood, (x0 + x1) / 2, 0, wz + 0.1);
  garland(bay, p, rng, x0, x1);
  // Every room has a way in and out: a door at the end of the middle aisle, in
  // one of the side walls (chosen from the rng's state without drawing from it,
  // so the rest of the room is laid out exactly as before).
  const door = { side: ((rng.state >>> 7) & 1) as 0 | 1, z: wz + 11.3 };
  sideWalls(bay, p, rng, wallWood, postWood, door);
  sideDoor(bay, p, door, postWood);

  // ---- Roof: shadow-only, with an optional skylight crossed by rafters -------------
  // Daylight only gets in through the back windows (the sun is always behind the
  // back wall) and the skylight; shadow-only walls above the low side walls keep
  // slanting sun from pouring in at the sides.
  const roofB = new Batch();
  // Pieces overlap a little: box sizes are rounded to 1/32, and a hairline gap
  // in a roof shows up as a bright line of sun across the floor.
  const roof = { put: (w2: number, h: number, d: number, c: number, x: number, y: number, z: number) => roofB.put(w2 + 0.25, h, d + 0.25, c, x, y, z) };
  const rw = x1 - x0 + 1.4;
  const rx = (x0 + x1) / 2;
  const r0 = COURT;
  const r1 = near;
  for (const sx of [x0 - 0.3, x1 + 0.3]) roof.put(0.6, ROOF_Y - SIDE_H, r1 - r0, 0, sx, SIDE_H, (r0 + r1) / 2);
  const sky = rng.chance(0.6) ? { z: rng.range(r0 + 5, Math.max(r0 + 5.5, r1 - 20)), d: rng.range(2.5, 3.5) } : null; // its light lands ~14 further on
  const slab = (za: number, zb: number) => roof.put(rw, 0.4, zb - za, 0, rx, ROOF_Y, (za + zb) / 2);
  if (!sky) slab(r0, r1);
  else {
    slab(r0, sky.z);
    slab(sky.z + sky.d, r1);
    // Roof lights: one pane per slot (or every other slot); the roof fills in between.
    const pw = rng.pick([3, 4, 5]);
    const every = rng.chance(0.6) ? 1 : 2;
    const half = SLOT_W / 2;
    for (let j = 0; j < SLOTS; j++) {
      const cx = x0 + half + j * SLOT_W;
      const open = j % every === 0;
      const zc = sky.z + sky.d / 2;
      if (!open) roof.put(SLOT_W, 0.4, sky.d, 0, cx, ROOF_Y, zc);
      else {
        roof.put(half - pw / 2, 0.4, sky.d, 0, cx - half / 2 - pw / 4, ROOF_Y, zc);
        roof.put(half - pw / 2, 0.4, sky.d, 0, cx + half / 2 + pw / 4, ROOF_Y, zc);
        // Glazing bars across the pane: thin shadow stripes in the patch of light.
        for (let k = 1; k < pw; k++) roof.put(0.05, 0.3, sky.d, 0, cx - pw / 2 + k, ROOF_Y - 0.3, zc);
        roof.put(pw, 0.3, 0.05, 0, cx, ROOF_Y - 0.3, zc);
      }
    }
    // The room's ends beyond the outer slots.
    roof.put(0.7, 0.4, sky.d, 0, x0 - 0.35, ROOF_Y, sky.z + sky.d / 2), roof.put(0.7, 0.4, sky.d, 0, x1 + 0.35, ROOF_Y, sky.z + sky.d / 2);
  }
  // Invisible to the camera, still casts: the shadow pass ignores colorWrite.
  roofB.build(group)!.material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

  // ---- A tree with its present pile, then sacks and crates along the wall ----------
  // The tree stands against the back wall between two quiet slots (or in a corner).
  {
    const roomy = (k: Slot) => k !== 'fire' && k !== 'kitchen' && k !== 'tools';
    const edges = [1, 2, 3, 4, 5].filter((j) => roomy(slots[j - 1]) && roomy(slots[j]));
    if (edges.length) tree(bay, p, rng, x0 + SLOT_W * rng.pick(edges), wz + 3.4);
    else tree(bay, p, rng, rng.chance(0.5) ? x0 + 3 : x1 - 3, wz + 3.6);
  }
  for (let k = rng.int(3, 6); k > 0; k--) {
    const j = rng.int(0, SLOTS - 1);
    if (slots[j] === 'fire' || slots[j] === 'door' || slots[j] === 'shelf' || slots[j] === 'kitchen') continue;
    const sx = x0 + SLOT_W / 2 + j * SLOT_W + rng.range(-3, 3);
    const sz = wz + rng.range(1.0, 1.8);
    if (!w.isFree(sx, sz, 0.2)) continue;
    bay.stores.push({ x: sx, z: sz + 1.3 });
    if (rng.chance(0.5)) sack(p, rng, sx, sz);
    else {
      crate(p, sx, sz, rng.pick(WOODS), 1.1, rng.range(-0.3, 0.3));
      for (let n = rng.int(1, 3); n > 0; n--) toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), sx + rng.range(-0.3, 0.3), 0.3, sz + rng.range(-0.2, 0.2));
    }
    w.block(sx, sz, 0.9);
  }
  // ---- The floor plan: rows of workbench islands, racks, stacks and open yards ----
  const islands = hallFloor(bay, p, rng, cd, rugs);
  const benchesAt = islands.slice();
  floorProps(bay, p, rng);

  // ---- Hanging lamps --------------------------------------------------------------------
  const lampStyle = rng.pick(['shade', 'lantern', 'star'] as const);
  const shadeCol = rng.pick([0x3f7a4a, 0xc8503a, 0xe8dcc0, 0xc8a050]);
  // Over the workbenches, where the light is needed (a pool of light per island).
  const over = [...islands, { x: rng.range(x0 + 10, x1 - 10), z: wz + 22 }];
  for (let k = 0, n = Math.min(over.length, rng.int(3, 5)); k < n; k++) {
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
  dustBin(c, bay);
  setupHands(bay);
  if (rng.chance(0.6)) {
    const sp = w.spot(3, rng);
    if (sp) rugs.push({ x: sp.x, z: sp.z, w: rng.range(5, 8), d: rng.range(3.5, 5), round: rng.chance(0.5) });
  }
  b.build(group);

  // ---- Floor: painted last, so it shows the sawdust stations asked for ---------------
  paintFloor(c.ground, rng, noise, rugs, bay.dust);
  scatter(c.ground, rng, benchesAt);
  c.ground.freeze();
  outside(c, rng);
}

/**
 * The dust bin: a counted Stock ('dust') the sweeping elf tips her dustpan into.
 * It stands on open floor a few steps in from the door (chosen from a stream of
 * its own, so the room's layout is untouched), shows a heap that grows with the
 * count, and when it is full an elf carries it out of the door (flow.ts).
 */
function dustBin(c: Chunk, bay: Bay): void {
  const w = c.world;
  const door = w.entrances.find((e) => e.kind === 'door');
  const d = new RNG((c.rng.state ^ 0x2c1b3c6d) >>> 0);
  let at: { x: number; z: number } | null = null;
  for (let i = 0; i < 80 && !at; i++) {
    const a = d.range(0, Math.PI * 2);
    const r = d.range(3.5, 9);
    const x = door ? door.x + Math.cos(a) * r : d.range(ROOM.x0 + 3, ROOM.x1 - 3);
    const z = door ? door.z + Math.sin(a) * r : d.range(ROOM.wall + 4, ROOM.near - 4);
    if (x > ROOM.x0 + 2 && x < ROOM.x1 - 2 && z > ROOM.wall + 3 && z < ROOM.near - 3 && w.isFree(x, z, 1.4)) at = { x, z };
  }
  at ??= w.spot(1.4, d);
  if (!at) return;
  const bin = new THREE.Group();
  box(1.0, 0.9, 1.0, 0x4a5560, 0, 0, 0, bin);
  box(1.14, 0.1, 1.14, 0x6a7580, 0, 0.9, 0, bin);
  const heap = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const k = 1 - i * 0.12;
    box(0.86 * k, 0.12, 0.86 * k, i % 2 ? 0xe0c27c : 0xcfae6a, (i % 3 - 1) * 0.04, 0.82 + i * 0.1, (i % 2) * 0.05, heap);
  }
  bin.add(heap);
  w.cam.place(bin, at.x, at.z, 0);
  w.scene.add(bin);
  w.block(at.x, at.z, 0.9);
  w.addStock(new Stock({
    name: 'dust', x: at.x, z: at.z, y: 1.0, n: 1, cap: 6, high: 4,
    stand: { x: at.x, z: at.z + 1.5 },
    show: (n) => reveal(heap, n),
  }));
  void bay;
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

function paintFloor(g: Ground, rng: RNG, noise: Noise2D, rugs: Rug[], dust: { x: number; z: number; r: number }[]): void {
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
  const wallT = Math.round(g.ty(COURT));
  const left = Math.round(g.tx(ROOM.x0 - 0.6));
  const right = Math.round(g.tx(ROOM.x1 + 0.6));
  const front = Math.round(g.ty(ROOM.near));
  for (let y = 0; y < g.th; y++) {
    for (let x = 0; x < g.tw; x++) {
      const j = (y * g.tw + x) * 4;
      const gx = x;
      const gy = y;
      d[j + 3] = 255;
      // Outside the room: snow.
      if (y < wallT || x < left || x >= right || y >= front) {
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
      const end = Math.floor((u + off) % len);
      const edge = v % pw === 0 || end === 0 ? 0.74 : 1;
      const wear = 0.94 + 0.1 * fbm(noise, gx / 90, gy / 90, 3);
      // Nail heads near the board ends, and now and then a knot in the grain.
      const vv = v % pw;
      const nail = (end === 2 || end === len - 3) && (vv === 2 || vv === pw - 2) ? 0.5 : 1;
      const kh = hash(row, seg * 3 + 1);
      const ku = (u + off) % len - (0.2 + 0.6 * hash(row, seg * 7 + 2)) * len;
      const kv = vv - pw / 2;
      const knot = kh < 0.22 && ku * ku * 0.25 + kv * kv < 2.2 ? (ku * ku * 0.25 + kv * kv < 0.8 ? 0.62 : 0.8) : 1;
      const k = tone * grain * edge * wear * nail * knot;
      d[j] = wood[0] * k;
      d[j + 1] = wood[1] * k;
      d[j + 2] = wood[2] * k;
    }
  }
  ctx.putImageData(img, 0, 0);
  // The cut-away near edge: the end of the floorboards and a dark sill beam.
  ctx.fillStyle = 'rgba(60,36,22,0.95)';
  ctx.fillRect(left, front - 3, right - left, 3);
  ctx.fillStyle = 'rgba(40,26,18,0.5)';
  ctx.fillRect(left, front, right - left, 3);

  for (const r of rugs) {
    if (r.mat) {
      // A plain work mat with a darker border: the department's zone.
      ctx.fillStyle = 'rgba(30,20,14,0.55)';
      ctx.fillRect(Math.round(g.tx(r.x - r.w / 2)) - 1, Math.round(g.ty(r.z - r.d / 2)) - 1, Math.round(r.w * g.tpu) + 2, Math.round(r.d * g.tpu) + 2);
      ctx.fillStyle = r.mat;
      ctx.fillRect(Math.round(g.tx(r.x - r.w / 2)), Math.round(g.ty(r.z - r.d / 2)), Math.round(r.w * g.tpu), Math.round(r.d * g.tpu));
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      for (let q = 3; q < r.d * g.tpu - 2; q += 4) ctx.fillRect(Math.round(g.tx(r.x - r.w / 2)) + 2, Math.round(g.ty(r.z - r.d / 2)) + q, Math.round(r.w * g.tpu) - 4, 1);
      continue;
    }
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
    const pat = rng.int(0, 4);
    for (let k = -14; k <= 14; k++) {
      const px = Math.round(rx + k * 6);
      if (pat === 3) {
        // Checks.
        for (let q = -6; q <= 6; q++) if ((k + q) % 2 === 0) ctx.fillRect(px, Math.round(rz + q * 6), 6, 6);
      } else if (pat === 4) {
        // Little snowflakes (a plus and an x).
        for (let q = -3; q <= 3; q += 2) {
          const py = Math.round(rz + q * 7 + (k % 2) * 7);
          ctx.fillRect(px - 2, py, 5, 1), ctx.fillRect(px, py - 2, 1, 5);
          ctx.fillRect(px - 1, py - 1, 1, 1), ctx.fillRect(px + 1, py + 1, 1, 1), ctx.fillRect(px + 1, py - 1, 1, 1), ctx.fillRect(px - 1, py + 1, 1, 1);
        }
      } else if (pat === 0) ctx.fillRect(px, rz - rd / 2, 2, rd);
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
      const hw = rng.pick([3, 3.6]);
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
      return [{ x0: cx - 3.8, x1: cx + 3.8, lo: flat(3), hi: flat(6.6) }];
  }
}

/** Glazing bars and a sill. The bars are what draws the cross shadows on the floor. */
function windowTrim(bay: Bay, p: Put, h: Hole, col: number, rng: RNG, cd: Candles): void {
  const cx = (h.x0 + h.x1) / 2;
  const w = h.x1 - h.x0;
  const lo = h.lo(cx);
  const hi = h.hi(cx);
  const z = bay.wallZ - WALL_T / 2;
  p(0.16, hi - lo, 0.3, col, cx, lo, z);
  if (w >= 6) p(0.16, hi - lo, 0.3, col, cx - w / 4, lo, z), p(0.16, hi - lo, 0.3, col, cx + w / 4, lo, z);
  for (let y = lo + 1.8; y < hi - 0.6; y += 1.8) p(w, 0.16, 0.3, col, cx, y, z);
  // Frost creeping in from the corners of the bottom panes.
  const cols = w >= 6 ? [h.x0, cx - w / 4, cx, cx + w / 4, h.x1] : [h.x0, cx, h.x1];
  for (let k = 0; k < cols.length - 1; k++) frost(p, cols[k] + 0.08, cols[k + 1] - 0.08, h.lo(cols[k] + 0.5), z + 0.12);
  const sy = h.lo(cx + w / 2 - 0.5);
  p(w + 0.5, 0.2, 0.9, col, cx, sy - 0.2, bay.wallZ + 0.1);
  // Something on the sill: candles, a toy, or nothing.
  const what = rng.int(0, 2);
  if (what === 0)
    for (const dx of [-w / 3, w / 3]) cd.put(p, cx + dx, sy, bay.wallZ + 0.2);
  if (what === 1) toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), cx + rng.range(-1, 1), sy, bay.wallZ + 0.2, 0.8);
  if (what === 2 && w >= 4) poinsettia(p, rng, cx, sy, bay.wallZ + 0.25, 0.7);
  // Snow banked on the outside sill.
  p(w + 0.3, 0.14, 0.5, 0xf4f6ff, cx, sy, bay.wallZ - WALL_T - 0.2);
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
  const kind = rng.int(0, 3);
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
    } else if (kind === 2) p(0.55, 0.3, 0.3, hues[n % hues.length], x, y - 0.15, z);
    else {
      // Paper chains: links alternately face-on and edge-on.
      const chain = [0xc8343a, 0x2f8a4a, 0xf2d04a, 0xf0f0f4, 0x2f5fb0];
      p(n % 2 ? 0.5 : 0.12, 0.3, n % 2 ? 0.1 : 0.4, chain[n % chain.length], x, y - 0.2, z);
      if (n % 8 === 4) mesh(boxGeo(0.2, 0.2, 0.2), bay.glow(hues[n % hues.length], 0.75, BLINKS[n % 3]), x, y - 0.5, z + 0.1, bay.c.group);
    }
  }
}

function fireplace(bay: Bay, p: Put, rng: RNG, cx: number, cd: Candles): void {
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
  for (const dx of [-3, 3]) cd.put(p, cx + dx, oh + 0.9, z0 + 1.2, 0.6);
  // Greenery along the mantel with red berries, a mantel clock, a framed picture above.
  for (let x = cx - 3.8; x <= cx + 3.8; x += 0.5) p(0.5, 0.22, 0.4, (Math.round(x * 2) % 2) ? 0x2f6a3a : 0x3a7a42, x, oh + 0.85, z0 + 2.4);
  for (let x = cx - 3.6; x <= cx + 3.6; x += 1.2) p(0.12, 0.12, 0.12, 0xd8303a, x, oh + 1.05, z0 + 2.5);
  p(0.9, 0.8, 0.4, 0x5a3a24, cx, oh + 0.9, z0 + 1.0), p(0.5, 0.5, 0.04, 0xf0ece0, cx, oh + 1.05, z0 + 1.21);
  picture(p, rng, cx, oh + 2.6, z0 + dep - 0.4, 2.0, 1.4);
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
  const lx = cx + bw / 2 + 0.5;
  p(1.2, 0.5, 0.9, 0x7a5a34, lx, 0, z0 + 1.0);
  c.world.block(cx, z0 + 1.6, bw / 2 + 0.6, 2.2);
  c.world.block(lx, z0 + 1.0, 0.8);
  const hearth = bay.spot('hearth', cx, z0 + dep + 2.8, 3);
  fireside(bay, p, rng, hearth.x, hearth.z);
  bay.spot('logs', lx, z0 + 2.4);
  // The logs in the basket are counted: the fire-tender takes them one at a
  // time, and a hauler brings an armful in through the door when it runs low.
  const logs = new THREE.Group();
  for (let k = 0; k < 6; k++) {
    const m = mesh(boxGeo(0.3, 0.3, 1.0), k % 3 === 1 ? 0x6a4228 : 0x5a3624, lx - 0.4 + (k % 3) * 0.4, 0.5 + Math.floor(k / 3) * 0.28 + 0.15, z0 + 1.0, logs);
    m.rotation.y = (k % 2 ? 0.08 : -0.06);
  }
  c.world.scene.add(logs);
  c.world.addStock(new Stock({
    name: 'logs', x: lx, z: z0 + 1.0, y: 0.8, n: 4, cap: 6, low: 1,
    stand: { x: lx, z: z0 + 2.6 },
    show: (n) => reveal(logs, n),
    slot: (i, out) => out.set(lx - 0.4 + (i % 3) * 0.4, 0.6 + Math.floor(i / 3) * 0.28, z0 + 1.0),
  }));
  chimney(bay, cx, z0);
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

/**
 * Santa's way in: down the chimney. He steps out of the hearth (or back into
 * it, rising out of sight) behind a brief swirl of golden twinkles and a soft
 * chime. Anyone else uses it only very rarely.
 */
function chimney(bay: Bay, cx: number, z0: number): void {
  const { c } = bay;
  const w = c.world;
  const N = 28;
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const hues = [new THREE.Color(0xfff2a0), new THREE.Color(0xffd040), new THREE.Color(0xffffff), new THREE.Color(0xa8e0ff)];
  for (let i = 0; i < N; i++) hues[i % hues.length].toArray(col, i * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 1, sizeAttenuation: false, vertexColors: true, transparent: true }));
  pts.frustumCulled = false;
  pts.visible = false;
  w.scene.add(pts);
  const hz = z0 + 1.0;
  let life = -1;
  const twinkle = () => {
    life = 0;
    pts.visible = true;
    w.sound('chime', cx, hz);
  };
  w.entrance({
    kind: 'chimney',
    ox: cx,
    oz: hz,
    x: cx,
    z: z0 + 5.4,
    speed: 1.1,
    // Santa nearly always; Mrs. Claus now and then; an elf once in a blue moon.
    who: (o) => (o.userData.kind === 'santa' ? 8 : o.userData.kind === 'mrs' ? 0.15 : 0.01),
    begin: (_o, inward) => void (inward && twinkle()),
    end: (_o, inward) => void (!inward && twinkle()),
    pass(o, u, inward) {
      // Down the flue at the start (in), up it at the end (out): hidden by the chimney breast.
      const k = inward ? Math.max(0, 0.22 - u) / 0.22 : Math.max(0, u - 0.8) / 0.2;
      o.position.y = k * k * 5;
    },
  });
  const mat = pts.material as THREE.PointsMaterial;
  c.acts.push({
    update(dt, t) {
      if (life < 0) return;
      life += dt;
      const L = 2.2;
      if (life > L) {
        life = -1;
        pts.visible = false;
        return;
      }
      // A swirl of twinkles rising round the hearth mouth, fading out.
      for (let i = 0; i < N; i++) {
        const a = i * 2.4 + life * (2 + (i % 3));
        const r = 0.5 + 0.9 * ((i * 0.37) % 1) * (0.6 + life * 0.3);
        const y = ((i * 0.61) % 1) * 2.6 + life * 0.7;
        pos[i * 3] = cx + Math.cos(a) * r;
        pos[i * 3 + 1] = y;
        pos[i * 3 + 2] = hz + 0.6 + Math.sin(a) * r * 0.5;
      }
      g.attributes.position.needsUpdate = true;
      mat.opacity = Math.min(1, life * 4, (L - life) * 1.5) * (0.75 + 0.25 * Math.sin(t * 30));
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
    for (let x = -width / 2 + 0.6; x < width / 2 - 0.4; x += rng.range(0.7, 0.95))
      if (rng.chance(0.92)) toy(f, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), x, y + 0.14, rng.range(-0.15, 0.15), 0.85);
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
    pile.add(g);
  }
  c.world.scene.add(pile); // live: presents are put here one by one, and carried off
  c.world.block(x, z, radius + 0.6);
  const s = bay.spot('pile', x, z + radius + 1.8);
  s.data = pile;
  // The pile is counted: wrapping elves put presents on it; when it is big, a
  // hauler loads a sack and carries them out of the door (off to the sleigh).
  const stock = c.world.addStock(new Stock({
    name: 'presents', x, z, n: 6, cap: 14, high: 9,
    stand: { x: s.x, z: s.z },
    show: (n) => {
      s.n = n;
      reveal(pile, n);
    },
    slot: (i, out) => out.copy(pile.children[Math.min(i, 13)].position).setY(0.3),
  }));
  void stock;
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
/** Open yards the floor plan left (for floor stations: the train, races, the doll house). Props stay out. */
const yards: { x: number; z: number; half: number }[] = [];
const CLUTTER = ['vise', 'pots', 'tray', 'offcuts', 'toy', 'spools', 'jar', 'tools', 'candle', 'books', 'paper', 'globe'] as const;

function hallFloor(bay: Bay, p: Put, rng: RNG, cd: Candles, rugs: Rug[]): { x: number; z: number }[] {
  const { c, wallZ: wz } = bay;
  const w = c.world;
  const islands: { x: number; z: number }[] = [];
  const wood = rng.pick(WOODS);
  const beltRow = rng.chance(0.5) ? 1 : -1; // about half the rooms have the long belt (one draw either way)
  const fire = w.places.hearth;
  let sleigh = rng.chance(0.4);
  yards.length = 0;
  // Bench islands get departments in a shuffled order, so a room has a bit of everything.
  const depts = [...DEPTS].sort(() => rng.next() - 0.5);
  let di = 0;
  // A runner down the aisle between the rows, and a big play rug at the open front.
  rugs.push({ x: (ROOM.x0 + ROOM.x1) / 2, z: wz + 11.3, w: ROOM.x1 - ROOM.x0 - 4, d: 1.4, round: false });
  rugs.push({ x: (ROOM.x0 + ROOM.x1) / 2 + rng.range(-4, 4), z: wz + 22.5, w: rng.range(16, 22), d: rng.range(7, 8.5), round: rng.chance(0.4) });
  // Two rows of benches; the front of the room stays open for the floor stations.
  for (let r = 0; r < 2; r++) {
    const z = wz + 7 + r * 7;
    let opened = false; // at most one open yard per row
    if (r === beltRow) {
      belt(bay, p, rng, z);
      continue;
    }
    let x = ROOM.x0 + rng.range(2, 4);
    for (;;) {
      let kind = sleigh && rng.chance(0.2) ? 'sleigh' : rng.pick(['bench', 'bench', 'bench', 'bench', 'open', 'racks', 'stack'] as const);
      if (kind === 'open' && opened) kind = 'bench';
      if (kind === 'open') opened = true;
      const slots = rng.int(2, 4);
      const len = kind === 'bench' ? slots * SLOT : kind === 'sleigh' ? 6 : rng.range(5, 9);
      if (x + len > ROOM.x1 - 2) break;
      const cx = x + len / 2;
      x += len + rng.range(2.1, 3.2); // the aisle after it
      // Keep clear of what is already there, and leave the hearth side cosy and open.
      if (kind === 'open') yards.push({ x: cx, z, half: len / 2 });
      if (kind === 'open' || (fire && r === 0 && Math.abs(cx - fire.x) < len / 2 + 3)) continue;
      let free = true;
      for (let u = -len / 2; u <= len / 2 + 0.01; u += 1.5) if (!w.isFree(cx + u, z, 1.2)) free = false;
      if (!free) continue;
      if (kind === 'bench') {
        const dept = depts[di++ % depts.length];
        workbench(bay, p, rng, cx, z, slots, wood, cd, dept);
        rugs.push({ x: cx, z: z + 0.5, w: len + 1.6, d: 4.4, round: false, mat: DEPT_COL[dept][1] });
        islands.push({ x: cx, z });
        // Often a row of storage in front: crates, sacks, wrapped presents.
        // Storage in front only sometimes: the bench and its work should read clearly.
        if (rng.chance(0.15)) {
          rack(p, rng, cx, z + 2.4, len - 1);
          bay.stores.push({ x: cx, z: z + 3.6 });
          for (let u = -len / 2 + 1.2; u <= len / 2 - 1.2; u += 1.6) w.block(cx + u, z + 2.4, 0.9, 0.7);
        } else if (rng.chance(0.3)) {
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
        bay.stores.push({ x: cx, z: z + 1.3 });
        for (let u = -len / 2 + 0.8; u <= len / 2 - 0.8; u += 1.6) w.block(cx + u, z, 0.9, 0.7);
      } else if (kind === 'stack') {
        dressing(p, rng, rng.pick(['heap', 'toys', 'shelf', 'paper'] as const), cx, z);
        bay.stores.push({ x: cx, z: z + 2.9 });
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
function workbench(bay: Bay, p: Put, rng: RNG, cx: number, z: number, slots: number, wood: number, cd: Candles, dept: Dept): void {
  const len = slots * SLOT;
  sign(p, dept, cx - len / 2 - 0.2, z + 0.2);
  p(len, 0.14, 1.1, wood, cx, BENCH_H - 0.14, z);
  p(len - 0.2, 0.08, 0.9, shade(wood, 0.75), cx, 0.2, z); // a shelf underneath
  for (let j = 0; j <= slots; j++) {
    const jx = cx - len / 2 + Math.min(len - 0.1, Math.max(0.1, j * SLOT));
    p(0.14, BENCH_H - 0.14, 0.14, 0x4a2e1e, jx, 0, z - 0.45), p(0.14, BENCH_H - 0.14, 0.14, 0x4a2e1e, jx, 0, z + 0.45);
    bay.c.world.block(jx, z, 0.6, 0.7);
    if (rng.chance(0.45)) clutter(p, rng, rng.pick(CLUTTER), jx + (j === 0 ? 0.35 : j === slots ? -0.35 : 0), BENCH_H, z + rng.range(-0.3, -0.1), cd);
    if (j < slots) {
      const sx = cx - len / 2 + (j + 0.5) * SLOT;
      bay.benches.push({ x: sx, z, dept });
      bay.spot('bench', sx, z);
      // Boxes and offcuts on the shelf underneath (glimpsed past the top).
      if (rng.chance(0.7)) p(0.8, 0.4, 0.6, rng.pick([0xc8a070, 0xb89a6a, rng.pick(PAPERS)]), sx + rng.range(-0.8, 0.8), 0.28, z + 0.1);
    }
  }
}

/** Small things that live on benches between the work places. */
function clutter(p: Put, rng: RNG, kind: (typeof CLUTTER)[number], x: number, y: number, z: number, cd: Candles): void {
  if (kind === 'vise') p(0.34, 0.3, 0.34, 0x5a5a66, x, y, z), p(0.1, 0.1, 0.5, 0x8a8a94, x, y + 0.2, z);
  else if (kind === 'pots') for (let i = 0; i < 3; i++) p(0.24, 0.26, 0.24, rng.pick(TOY_COLS), x - 0.25 + i * 0.25, y, z + (i % 2) * 0.15);
  else if (kind === 'tray') p(0.6, 0.08, 0.4, 0x6a4a34, x, y, z), p(0.4, 0.08, 0.1, 0x8a8a94, x, y + 0.08, z), p(0.12, 0.1, 0.3, 0x7a4a2c, x + 0.15, y + 0.08, z);
  else if (kind === 'offcuts') for (let i = 0; i < 3; i++) p(0.5, 0.1, 0.18, 0xd8b07a, x, y + i * 0.1, z, rng.range(-0.6, 0.6));
  else if (kind === 'toy') toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), x, y, z, 0.8);
  else if (kind === 'spools') for (let i = 0; i < 2; i++) p(0.22, 0.3, 0.22, rng.pick(RIBBONS), x - 0.15 + i * 0.3, y, z);
  else if (kind === 'jar') p(0.26, 0.34, 0.26, 0xd8dce4, x, y, z), p(0.06, 0.3, 0.06, 0xe8d0a0, x, y + 0.3, z), p(0.06, 0.26, 0.06, 0xc83a3a, x + 0.06, y + 0.3, z);
  else if (kind === 'tools') {
    // A hammer, a screwdriver and pliers left lying about.
    p(0.08, 0.06, 0.5, 0x7a4a2c, x - 0.15, y, z, 0.3), p(0.26, 0.1, 0.1, 0x8a8a94, x - 0.08, y, z + 0.22, 0.3);
    p(0.05, 0.05, 0.36, 0xb8bcc4, x + 0.15, y, z - 0.05, -0.5), p(0.08, 0.07, 0.16, 0xd84a3a, x + 0.25, y, z - 0.2, -0.5);
    p(0.05, 0.04, 0.3, 0x2c3f78, x + 0.05, y, z + 0.15, 1.2);
  } else if (kind === 'candle') {
    p(0.3, 0.05, 0.3, 0xc8a040, x, y, z);
    cd.put(p, x, y + 0.05, z, 0.35, rng.pick([0xf4f0e6, 0xc8343a, 0x2f6a44]));
  } else if (kind === 'books') for (let i = 0; i < 3; i++) p(0.44, 0.12, 0.32, rng.pick([0xa8302c, 0x2f6a44, 0x2c3f78, 0x6a4a3a]), x, y + i * 0.12, z, i * 0.25);
  else if (kind === 'paper') for (let i = 0; i < 4; i++) p(0.4, 0.02, 0.3, rng.pick([0xf4f0e6, 0xefe2c0]), x + rng.range(-0.1, 0.1), y + i * 0.02, z, rng.range(-0.5, 0.5));
  else toy(p, 'globe', rng.pick(TOY_COLS), rng.pick(WOODS), x, y, z, 0.7);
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
 * A long belt right across the bay. Toys come out of the hopper at one end one
 * at a time, ride along and tip into the sack at the other. Both ends are
 * counted Stocks: the belt runs only while there is something to carry and
 * somewhere to put it. A full sack holds the toys at the end, the rest bunch
 * up behind and the belt stops, until a hauler swaps the sack for an empty one
 * and carries the full one out of the door; when the hopper runs low a hauler
 * brings a crate of toys in and tips it in.
 */
function belt(bay: Bay, p: Put, rng: RNG, z: number): void {
  const { c } = bay;
  const w = c.world;
  const xa = ROOM.x0 + 4;
  const xb = ROOM.x1 - 4;
  const col = rng.pick([0x5a3a24, 0x3a4a5a, 0xa8302c, 0x2f6a44]);
  p(xb - xa, 0.14, 1.1, col, (xa + xb) / 2, 0.6, z);
  p(xb - xa, 0.04, 0.9, 0x3a3434, (xa + xb) / 2, 0.74, z);
  for (let x = xa; x <= xb + 0.01; x += 6) {
    p(0.16, 0.6, 0.9, col, x, 0, z);
    w.block(x, z, 0.6, 0.7);
  }
  const hx = xa - 0.6;
  const hz = z - 0.2;
  p(1.4, 1.6, 1.4, col, hx, 0, hz); // hopper
  p(1.6, 0.3, 1.6, shade(col, 1.2), hx, 1.6, hz);
  // The sack is live (it fills and gets swapped), so only its colour comes from here;
  // the rng is drawn exactly as the old static sack drew it.
  let sackCol = 0;
  sack((_w, _h, _d, cc) => void (sackCol ||= cc), rng, xb + 1.0, z + 0.3);
  w.block(hx, z, 1.0), w.block(xb + 1, z, 1.0);
  // Places to tend the belt: between its legs (the legs carry the obstacles).
  const spots: number[] = [];
  for (let x = xa + 3; x < xb - 1; x += 6) spots.push(x);
  const info: BeltInfo = { spots, xs: [], running: false };
  bay.spot('belt', spots[0], z).data = info;
  // The toys: the same eight draws as before, then more from a stream that
  // doesn't touch the room's rng. Hidden toys are inside the hopper's depths,
  // a sack, or a crate on its way; nothing is shown that isn't somewhere.
  const kinds = [0, 1, 2, 3, 4, 5, 6, 7].map(() => [rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS)] as const);
  const r2 = new RNG((rng.state ^ 0x5bd1e995) >>> 0);
  while (kinds.length < 24) kinds.push([r2.pick(TOY_KINDS), r2.pick(TOY_COLS), r2.pick(TOY_COLS)]);
  const pool: THREE.Object3D[] = kinds.map(([k, a, b]) => {
    const g = toyGroup(k, a, b, 0.9);
    g.visible = false;
    w.scene.add(g);
    return g;
  });
  const free = pool.slice();
  const grab = () => free.pop() ?? null;
  const drop = (g: THREE.Object3D) => ((g.visible = false), free.push(g));
  // Hopper: toys heaped on top (the stock counts them; up to 6 show).
  const heap: THREE.Object3D[] = [];
  const heapAt = (i: number, out: THREE.Vector3) => out.set(hx - 0.35 + (i % 3) * 0.35, 1.9 + Math.floor(i / 3) * 0.35, hz - 0.2 + (i % 2) * 0.4);
  const hopper = w.addStock(new Stock({
    name: 'toyFeed', x: hx, z: hz, y: 1.9, n: 0, cap: 6, low: 1,
    stand: { x: hx, z: z - 2.0 },
    slot: heapAt,
    show: (n) => {
      while (heap.length < n) {
        const g = grab();
        if (!g) break;
        heapAt(heap.length, g.position);
        g.rotation.y = heap.length * 1.3;
        g.visible = true;
        heap.push(g);
      }
      while (heap.length > n) drop(heap.pop()!);
    },
  }));
  // Sack: it grows as toys tip in; at 0 it is a fresh empty sack lying flat.
  const sackG = new THREE.Group();
  const body = box(1.2, 1.0, 1.0, sackCol, 0, 0, 0, sackG);
  const neck = box(0.7, 0.35, 0.6, shade(sackCol, 0.85), 0, 1.0, 0, sackG);
  w.cam.place(sackG, xb + 1.0, z + 0.3);
  w.scene.add(sackG);
  const sackStock = w.addStock(new Stock({
    name: 'toySack', x: xb + 1.0, z: z + 0.3, y: 1.0, n: 0, cap: 10,
    stand: { x: xb + 1.0, z: z - 1.9 },
    show: (n) => {
      const k = n / 10;
      body.scale.set(0.85 + k * 0.15, 0.2 + k * 0.8, 0.85 + k * 0.15);
      neck.visible = n > 0;
      neck.position.y = body.scale.y;
    },
  }));
  // On the belt: each toy has its own distance along it; none passes another.
  const L = xb - xa - 0.4;
  const ride: { g: THREE.Object3D; u: number }[] = [];
  const toBelt = new Hop(pool[0], 0.9, 0.6);
  const toSack = new Hop(pool[0], 0.7, 0.7);
  const SPEED = 0.6;
  const GAP = 1.0; // toys bunch up this close when the end is blocked
  const SPACE = 3.2; // how far apart the hopper lets them out
  const tmp = new THREE.Vector3();
  // The opening shot: a few toys in the hopper, a few on the way, a sack part full.
  hopper.n = 4;
  hopper.show();
  sackStock.n = 4;
  sackStock.show();
  for (const u of [L * 0.78, L * 0.45, L * 0.15]) {
    const g = grab()!;
    g.visible = true;
    ride.push({ g, u });
  }
  let wait = 1;
  c.acts.push({
    update(dt) {
      let moved = false;
      // The lead toy is the last in the list (they are pushed in at the start).
      for (let i = 0; i < ride.length; i++) {
        const r = ride[i];
        const limit = i === 0 ? L : ride[i - 1].u - GAP;
        const nu = Math.min(r.u + SPEED * dt, limit);
        if (nu > r.u + 1e-5) moved = true;
        r.u = Math.max(r.u, nu);
      }
      // The lead toy reaches the end: it tips into the sack if there is room.
      const lead = ride[0];
      if (lead && lead.u >= L - 1e-3 && !toSack.busy && sackStock.live && sackStock.n < sackStock.cap) {
        ride.shift();
        toSack.obj = lead.g;
        toSack.start(lead.g.position, tmp.set(xb + 1.0, 0.25 + sackStock.n * 0.08, z + 0.3), 0.7);
      }
      if (toSack.busy && toSack.update(dt)) {
        if (sackStock.put(1)) {
          drop(toSack.obj);
          w.sound('puff', xb + 1, z);
          if (sackStock.full) w.cue('finish', xb + 1, z);
        } else {
          // Swapped or filled meanwhile: it waits on the sack's mouth until there's room.
          toSack.start(toSack.obj.position, toSack.obj.position, 0.5);
        }
      }
      // The hopper lets the next toy out when there's space behind the last one.
      const last = ride[ride.length - 1];
      wait -= dt;
      if (!toBelt.busy && wait <= 0 && heap.length && hopper.n > 0 && (!last || last.u >= SPACE)) {
        const g = heap[heap.length - 1];
        heap.pop();
        hopper.take(1); // its look already matches (the top toy left the heap)
        toBelt.obj = g;
        toBelt.start(g.position, tmp.set(xa + 0.2, 0.76, z), 0.9);
        wait = 1.5;
      }
      if (toBelt.busy && toBelt.update(dt)) {
        ride.push({ g: toBelt.obj, u: 0 });
        w.sound('wood', xa, z);
      }
      for (const r of ride) w.cam.place(r.g, xa + 0.2 + r.u, z, 0.76);
      info.running = moved || toBelt.busy;
      info.xs.length = 0;
      for (const r of ride) info.xs.push(xa + 0.2 + r.u);
    },
  });
}

/** Unattended things: a sleigh in for repairs, a heap of presents, a cluttered bench... */
function dressing(p: Put, rng: RNG, kind: 'shelf' | 'sleigh' | 'heap' | 'bench' | 'toys' | 'paper', x: number, z: number): void {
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
  if (kind === 'paper') {
    // A rack of wrapping-paper rolls standing up, ribbon reels on pegs, a stack of flat boxes.
    const wood = rng.pick(WOODS);
    p(3.2, 0.12, 0.9, wood, x, 0, z), p(3.2, 0.1, 0.1, wood, x, 1.3, z - 0.3);
    for (const sx of [-1.55, 1.55]) p(0.12, 1.4, 0.12, wood, x + sx, 0, z - 0.3);
    for (let i = 0; i < 11; i++) p(0.2, rng.range(1.1, 1.4), 0.2, rng.pick(PAPERS), x - 1.3 + i * 0.26, 0.12, z + (i % 2) * 0.22 - 0.1);
    for (let i = 0; i < 4; i++) p(0.3, 0.3, 0.12, rng.pick(RIBBONS), x - 1.0 + i * 0.66, 1.0, z - 0.4);
    for (let i = 0; i < 3; i++) p(0.8, 0.12, 0.8, 0xc8a070, x + 2.3, i * 0.12, z + 0.2, i * 0.15);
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
    mesh(geometry, vcol, rng.range(ROOM.x0 + 1, ROOM.x1 - 1), 0, rng.range(1.2, COURT - 1.8), c.group);
  }
}

export function shade(hex: number, k: number): number {
  return new THREE.Color(hex).multiplyScalar(k).getHex();
}

/**
 * Around a window slot's panes: pictures, a small pegboard or a sconce on the
 * free wall either side; maybe a cubby of toys under the sill and a poinsettia.
 */
function wallBits(bay: Bay, p: Put, rng: RNG, cx: number, hs: Hole[], cd: Candles): void {
  const wz = bay.wallZ;
  const w = bay.c.world;
  const lo = Math.min(...hs.map((h) => h.x0));
  const hi = Math.max(...hs.map((h) => h.x1));
  const e = SLOT_W / 2 - 0.8;
  const spans: [number, number][] = [[cx - e, lo - 0.25], [hi + 0.25, cx + e]];
  for (let k = 0; k < hs.length - 1; k++) spans.push([hs[k].x1 + 0.25, hs[k + 1].x0 - 0.25]);
  for (const [a, b] of spans) {
    const span = b - a;
    const mx = (a + b) / 2;
    if (span >= 2.6 && rng.chance(0.4)) pegboard(p, rng, mx, 2.4, wz, span - 0.4, 2.6);
    else if (span >= 1.4) {
      const pw = Math.min(1.6, span - 0.3);
      picture(p, rng, mx, rng.range(3.6, 5.2), wz, pw, pw * rng.range(0.7, 1.1));
      if (rng.chance(0.35)) p(0.3, 0.1, 0.3, 0x5a3a24, mx, 2.6, wz + 0.15), cd.put(p, mx, 2.7, wz + 0.15, 0.4);
    } else if (span >= 0.8 && rng.chance(0.5)) p(0.3, 0.1, 0.3, 0x5a3a24, mx, 3.4, wz + 0.15), cd.put(p, mx, 3.5, wz + 0.15, 0.4);
    if (span >= 1.0 && rng.chance(0.35) && w.isFree(mx, wz + 0.6, 0.3)) {
      poinsettia(p, rng, mx, 0, wz + 0.5);
      w.block(mx, wz + 0.6, 0.5);
    }
  }
  // A cubby shelf of toys under the window, if the sill is high enough.
  const sill = Math.min(...hs.map((h) => h.lo((h.x0 + h.x1) / 2)));
  if (sill >= 1.3 && rng.chance(0.5)) {
    cubby(p, rng, (lo + hi) / 2, wz, hi - lo, Math.min(1.2, sill - 0.2));
    for (let x = lo + 0.8; x <= hi - 0.8; x += 1.6) w.block(x, wz + 0.5, 0.9, 0.6);
  }
}

/**
 * Things left about on the floor between the rows: a barrel of candy canes, an
 * open toy chest, a sled, a stack of planks, a basket of pine cones, a
 * wheelbarrow of toys, a stepladder. Each claims a little circle, so walkers
 * step round them.
 */
function floorProps(bay: Bay, p: Put, rng: RNG): void {
  const { c, wallZ: wz } = bay;
  const w = c.world;
  let n = rng.int(6, 9);
  for (let tries = 0; n > 0 && tries < 80; tries++) {
    const x = rng.range(ROOM.x0 + 3, ROOM.x1 - 3);
    // In the aisles between the rows, or around the edges of the open front.
    const z = rng.pick([wz + 18.3, ROOM.near - 1.8]) + rng.range(-0.4, 0.4);
    if (!w.isFree(x, z, 1.5)) continue;
    if (yards.some((y) => Math.abs(x - y.x) < y.half + 2 && Math.abs(z - y.z) < 5)) continue;
    n--;
    const kind = rng.int(0, 7);
    const f = frame(p, x, z, rng.range(-0.4, 0.4));
    if (kind === 0) {
      // A barrel of candy canes.
      f(0.9, 1.0, 0.9, 0x8a5a34, 0, 0, 0), f(0.96, 0.1, 0.96, 0x3a3434, 0, 0.2, 0), f(0.96, 0.1, 0.96, 0x3a3434, 0, 0.8, 0);
      for (let i = 0; i < 6; i++) {
        const cx = rng.range(-0.25, 0.25);
        const cz = rng.range(-0.25, 0.25);
        f(0.08, 0.5, 0.08, i % 2 ? 0xf4f0f0 : 0xd8303a, cx, 0.9, cz), f(0.08, 0.08, 0.2, 0xd8303a, cx, 1.36, cz + 0.08);
      }
    } else if (kind === 1) {
      // An open toy chest, toys peeking out, the lid up.
      const col = rng.pick([0xa8302c, 0x2f6a44, 0x2c3f78, 0x8a5a34]);
      f(1.4, 0.7, 0.8, col, 0, 0, 0), f(1.44, 0.08, 0.84, 0xe8c040, 0, 0.62, 0);
      f(1.4, 0.7, 0.08, col, 0, 0.7, -0.42);
      for (let i = 0; i < 3; i++) toy(f, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), -0.4 + i * 0.4, 0.5, rng.range(-0.1, 0.1), 0.6);
    } else if (kind === 2) {
      // A little sled, freshly varnished.
      const col = rng.pick([0xa8302c, 0x8a5a34, 0x2f6a44]);
      for (const sz of [-0.35, 0.35]) f(1.8, 0.08, 0.08, 0x3a3434, 0, 0, sz), f(0.08, 0.3, 0.08, 0x3a3434, 0.9, 0, sz);
      f(1.6, 0.1, 0.9, col, -0.1, 0.3, 0);
      for (let i = 0; i < 4; i++) f(0.08, 0.1, 0.9, 0xe8c040, -0.7 + i * 0.4, 0.4, 0);
    } else if (kind === 3) {
      // A stack of planks and offcuts.
      for (let i = 0; i < 5; i++) f(2.2 - (i % 2) * 0.3, 0.12, 0.36, i % 2 ? 0xd8b07a : 0xc89a62, 0, i * 0.12, (i % 3) * 0.1 - 0.1);
    } else if (kind === 4) {
      // A basket of pine cones (for painting) and one rolled out.
      f(0.8, 0.4, 0.8, 0x9a7a4a, 0, 0, 0), f(0.84, 0.06, 0.84, 0x7a5a34, 0, 0.4, 0);
      for (let i = 0; i < 5; i++) f(0.22, 0.24, 0.22, i % 2 ? 0x6a4a2c : 0x7a5434, -0.24 + (i % 3) * 0.24, 0.36, -0.15 + Math.floor(i / 3) * 0.3);
      f(0.22, 0.22, 0.22, 0x6a4a2c, 0.7, 0, 0.5);
    } else if (kind === 5) {
      // A wheelbarrow full of toys.
      f(1.2, 0.5, 0.8, 0x4a6a8a, 0, 0.3, 0), f(0.24, 0.24, 0.12, 0x2a2a30, 0.7, 0, 0);
      for (const sz of [-0.3, 0.3]) f(0.9, 0.08, 0.08, 0x7a4a2c, -0.8, 0.6, sz), f(0.08, 0.3, 0.08, 0x5a3a24, -0.3, 0, sz);
      for (let i = 0; i < 4; i++) toy(f, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), -0.3 + (i % 2) * 0.45, 0.7, -0.15 + Math.floor(i / 2) * 0.3, 0.55);
    } else if (kind === 6) {
      // A stepladder, a paint tin beside it.
      for (const sx of [-0.35, 0.35]) f(0.08, 1.6, 0.08, 0x9a6a3e, sx, 0, -0.3), f(0.08, 1.5, 0.08, 0x9a6a3e, sx, 0, 0.3);
      for (let y = 0.3; y < 1.5; y += 0.4) f(0.7, 0.06, 0.2, 0x9a6a3e, 0, y, 0.25 - y * 0.12);
      f(0.3, 0.3, 0.3, 0xd8d8d0, 0.7, 0, 0.3), f(0.24, 0.04, 0.24, rng.pick(TOY_COLS), 0.7, 0.3, 0.3);
    } else {
      // A few finished toys set down in a row, waiting to be collected.
      for (let i = 0; i < 4; i++) toy(f, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), -0.9 + i * 0.6, 0, rng.range(-0.1, 0.1), 0.85);
    }
    w.block(x, z, kind === 3 || kind === 7 ? 1.2 : 0.8, 0.6);
  }
}

/**
 * Bits painted on the boards (cheap: it is the floor texture): pale shavings
 * round the benches, paper scraps, ribbon snippets, paint spots, a few nails.
 */
function scatter(g: Ground, rng: RNG, benches: { x: number; z: number }[]): void {
  const ctx = g.ctx;
  const img = ctx.getImageData(0, 0, g.tw, g.th);
  const dot = (x: number, z: number, w: number, h: number, col: [number, number, number], a = 1) => {
    const px = Math.round(g.tx(x));
    const py = Math.round(g.ty(z));
    for (let yy = 0; yy < h; yy++)
      for (let xx = 0; xx < w; xx++) {
        const X = px + xx;
        const Y = py + yy;
        if (X < 0 || Y < 0 || X >= g.tw || Y >= g.th) continue;
        const j = (Y * g.tw + X) * 4;
        for (let k = 0; k < 3; k++) img.data[j + k] = img.data[j + k] * (1 - a) + col[k] * a;
      }
  };
  for (const b of benches) {
    // Shavings and sawdust trodden round each bench island.
    for (let i = 0; i < 70; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = 1 + Math.sqrt(rng.next()) * 3.4;
      dot(b.x + Math.cos(a) * r * 1.6, b.z + Math.sin(a) * r * 0.6 + 0.4, rng.int(1, 2), 1, rng.pick([[232, 207, 152], [240, 220, 174], [216, 184, 128]] as [number, number, number][]), 0.8);
    }
    // Paper scraps and ribbon snippets.
    for (let i = 0; i < 6; i++) dot(b.x + rng.range(-4, 4), b.z + rng.range(1, 3), rng.int(2, 3), rng.int(1, 2), [240, 236, 226], 0.9);
    for (let i = 0; i < 4; i++) dot(b.x + rng.range(-4, 4), b.z + rng.range(0.8, 3), rng.int(1, 4), 1, rng.pick([[216, 58, 58], [242, 208, 74], [58, 154, 90], [90, 176, 232]] as [number, number, number][]), 0.9);
    if (rng.chance(0.4)) for (let i = 0; i < 4; i++) dot(b.x + rng.range(-2, 2), b.z + rng.range(0.8, 1.6), 1, 1, rng.pick([[216, 67, 58], [47, 143, 208], [242, 194, 58]] as [number, number, number][]), 0.85);
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Low side walls (so we can see in over them): boards with a top rail and
 * posts, a row of coat pegs with elves' hats and scarves, little shelves and
 * plants along the inside, a lantern on a post or two.
 */
function sideWalls(bay: Bay, p0: Put, rng: RNG, wood: number, post: number, door: { side: 0 | 1; z: number }): void {
  const { wallZ: wz } = bay;
  const len = ROOM.near - wz + 0.8;
  const zc = wz - 0.8 + len / 2;
  const z0 = wz - 0.8;
  const z1 = ROOM.near;
  for (const [sx, dir] of [[ROOM.x0, 1], [ROOM.x1, -1]] as const) {
    const xc = sx - dir * 0.3;
    // The doorway: nothing is drawn or claimed there (the rng is still drawn
    // exactly as before, so the rest of the room doesn't change).
    const has = (dir === 1 ? 0 : 1) === door.side;
    const gap = (z: number, r = 1.3) => has && Math.abs(z - door.z) < r;
    const p: Put = (w, h, d, c, x, y, z, r) => {
      if (gap(z, 1.7) && Math.abs(x - sx) < 2.6) return;
      p0(w, h, d, c, x, y, z, r);
    };
    for (let z = wz - 0.8; z < ROOM.near - 0.01; z++) {
      const col = shade(wood, rng.range(0.88, 1.08));
      if (!gap(z + 0.5, 1.2)) p0(0.6, SIDE_H, 1, col, xc, 0, z + 0.5);
    }
    // The top rail and skirting run either side of the doorway.
    const runs = has ? [[z0, door.z - 1.15], [door.z + 1.15, z1]] : [[z0, z1]];
    for (const [a, b] of runs) {
      p0(0.9, 0.16, b - a, post, xc, SIDE_H, (a + b) / 2);
      p0(0.7, 0.3, b - a, post, xc + dir * 0.05, 0, (a + b) / 2); // skirting
    }
    void zc;
    void len;
    for (let z = wz + 4; z < ROOM.near; z += 6) if (!gap(z, 1.8)) p0(0.9, SIDE_H + 0.5, 0.9, post, xc, 0, z);
    p0(1.0, SIDE_H + 0.7, 1.0, post, xc, 0, ROOM.near - 0.5); // the corner post at the cut-away edge
    const blockAt = (x: number, z: number, r: number) => void (gap(z, 2.2) || bay.c.world.block(x, z, r));
    // Things along the inside of the wall, kept clear of the corners.
    const ix = sx + dir * 0.6; // just inside
    for (let z = wz + 6; z < ROOM.near - 3; z += rng.range(4, 6.5)) {
      const k = rng.int(0, 3);
      if (k === 0) {
        // Coat pegs: hats and scarves hanging.
        p(0.1, 0.1, 2.4, post, sx + dir * 0.05, 1.7, z);
        for (let i = 0; i < 3; i++) {
          const zz = z - 0.8 + i * 0.8;
          const col = rng.pick([0x2f7a4a, 0xb83a3a, 0x35477d, 0xd9a23a]);
          if (rng.chance(0.5)) p(0.2, 0.3, 0.3, col, ix - dir * 0.3, 1.45, zz), p(0.12, 0.18, 0.12, 0xf2d04a, ix - dir * 0.3, 1.25, zz);
          else p(0.12, 0.7, 0.24, col, ix - dir * 0.35, 1.0, zz), p(0.14, 0.12, 0.26, 0xf2efe6, ix - dir * 0.35, 0.95, zz);
        }
      } else if (k === 1) {
        // A little shelf of toys on the wall.
        p(0.5, 0.08, 2.0, post, ix - dir * 0.1, 1.5, z);
        for (let i = 0; i < 3; i++) toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), ix - dir * 0.1, 1.58, z - 0.6 + i * 0.6, 0.55);
      } else if (k === 2) {
        poinsettia(p, rng, ix + dir * 0.2, 0, z, 0.9);
        blockAt(ix + dir * 0.2, z, 0.5);
      } else {
        // A stack of crates against the wall.
        crate(p, ix + dir * 0.4, z, rng.pick(WOODS), 0.9);
        for (let i = 0; i < 2; i++) toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), ix + dir * 0.4, 0.3, z - 0.2 + i * 0.4, 0.7);
        if (!gap(z, 2.2)) bay.stores.push({ x: ix + dir * 1.6, z });
        blockAt(ix + dir * 0.4, z, 0.7);
      }
    }
  }
}

/**
 * The way in and out: a plank door in a side wall at the end of the middle
 * aisle, taller than the low wall, with a lantern and a mat. It is the room's
 * DOOR for the Director (people walk in and out through it, one at a time) and
 * for the haulers' deliveries. The leaf swings open as someone passes.
 */
function sideDoor(bay: Bay, p: Put, door: { side: 0 | 1; z: number }, post: number): void {
  const { c } = bay;
  const w = c.world;
  const sx = door.side === 0 ? ROOM.x0 : ROOM.x1;
  const dir = door.side === 0 ? 1 : -1; // toward the room
  const xc = sx - dir * 0.3;
  const dz = door.z;
  const H = 3.4;
  // Frame: two tall posts and a lintel, a step outside, a mat inside.
  for (const e of [-1.2, 1.2]) p(0.8, H + 0.3, 0.3, post, xc, 0, dz + e);
  p(0.8, 0.4, 2.7, post, xc, H, dz);
  p(0.2, 0.3, 0.2, 0x3a3434, xc + dir * 0.45, H - 0.6, dz + 1.45), p(0.3, 0.4, 0.3, 0xf2c860, xc + dir * 0.45, H - 1.0, dz + 1.45); // a lantern
  p(1.6, 0.12, 2.2, 0x9a9490, sx - dir * 1.4, 0, dz); // a stone step out in the snow
  p(1.2, 0.03, 1.8, 0x7a3a2c, sx + dir * 1.0, 0, dz); // the door mat
  p(0.3, 0.5, 0.3, 0xf4f6ff, xc - dir * 0.6, H + 0.4, dz); // snow on the lintel
  // The leaf, hinged at one jamb, swinging into the room.
  const hinge = new THREE.Group();
  const leaf = solid((q) => {
  // A painted door (it has to read from above: its top edge and, open, its face).
  const paint = [0xa8302c, 0x2f6a44, 0x2c4f78][Math.abs(Math.round(dz * 7)) % 3];
  for (let k = 0; k < 4; k++) q(0.2, H - 0.1, 0.52, k % 2 ? paint : shade(paint, 1.15), 0, 0, 0.27 + k * 0.52);
  for (const y of [0.6, H - 0.8]) q(0.22, 0.18, 2.0, 0x3a3434, 0, y, 1.05);
  q(0.3, 0.12, 0.12, 0xe8c040, dir * 0.12, 1.5, 1.85); // the handle
  // A small wreath on its inside face.
  for (let a = 0; a < 8; a++) q(0.1, 0.22, 0.22, a % 2 ? 0x2f6a3a : 0x3f7f46, dir * 0.12, 2.3 + Math.sin((a / 8) * Math.PI * 2) * 0.32, 1.05 + Math.cos((a / 8) * Math.PI * 2) * 0.32);
  });
  hinge.add(leaf);
  hinge.position.set(xc, 0, dz - 1.05);
  w.scene.add(hinge);
  const gate = w.entrance({
    kind: 'door',
    x: sx + dir * 3.0,
    z: dz,
    mx: xc,
    mz: dz,
    ox: sx - dir * 6,
    oz: dz,
    speed: 2.2,
    // Santa and Mrs. Claus use the hearth, not the door.
    who: (o) => (o.userData.kind === 'santa' || o.userData.kind === 'mrs' ? 0.02 : 1),
  });
  let open = 0;
  let was = false;
  const tmp = new THREE.Vector3();
  c.acts.push({
    update(dt) {
      // Open while someone is within a couple of steps of the doorway.
      let want = false;
      const u = gate.user;
      if (u) {
        u.getWorldPosition(tmp);
        want = Math.abs(tmp.x - xc) < 2.6 && Math.abs(tmp.z - dz) < 2;
      }
      if (want !== was) w.sound('wood', xc, dz), (was = want);
      open += ((want ? 1 : 0) - open) * Math.min(1, dt * (want ? 5 : 2.5));
      hinge.rotation.y = dir * open * 1.35;
    },
  });
}

/**
 * A department sign hanging over the end of a bench island: a board laid
 * nearly flat (from above, its top face is what reads), in the department's
 * colour with a white border and a chunky icon: hammer, brush, bear, present,
 * envelope or star.
 */
function sign(p: Put, dept: Dept, x: number, z: number): void {
  const y = 3.4;
  const col = DEPT_COL[dept][0];
  p(0.05, ROOF_Y - y, 0.05, 0x2a2420, x, y, z - 0.3);
  p(1.7, 0.08, 1.3, 0xf4f0e6, x, y - 0.08, z);
  p(1.5, 0.1, 1.1, col, x, y - 0.06, z);
  const I = (w: number, d: number, c: number, dx: number, dz: number) => p(w, 0.05, d, c, x + dx, y + 0.04, z + dz);
  const W = 0xf8f4ea;
  if (dept === 'wood') I(0.16, 0.8, 0xc89a62, 0.1, 0.1), I(0.7, 0.24, W, 0.1, -0.3); // hammer
  else if (dept === 'paint') I(0.14, 0.6, 0xf2d04a, -0.15, 0.2), I(0.3, 0.3, W, -0.15, -0.25), I(0.3, 0.26, 0xf08a2a, 0.3, 0.2); // brush and a blob
  else if (dept === 'sew') {
    I(0.6, 0.5, 0xc89a5a, 0, 0.05), I(0.18, 0.18, 0xc89a5a, -0.28, -0.3), I(0.18, 0.18, 0xc89a5a, 0.28, -0.3); // teddy face
    I(0.08, 0.08, 0x2a2420, -0.12, 0), I(0.08, 0.08, 0x2a2420, 0.12, 0), I(0.12, 0.08, 0x2a2420, 0, 0.18);
  } else if (dept === 'wrap') I(0.7, 0.6, W, 0, 0.05), I(0.12, 0.6, 0xf2d04a, 0, 0.05), I(0.7, 0.12, 0xf2d04a, 0, 0.05), I(0.3, 0.14, 0xf2d04a, 0, -0.32); // present
  else if (dept === 'mail') {
    I(0.9, 0.6, W, 0, 0);
    for (let i = 0; i < 4; i++) I(0.1, 0.08, 0x8a6a34, -0.3 + i * 0.1, -0.2 + i * 0.07), I(0.1, 0.08, 0x8a6a34, 0.3 - i * 0.1, -0.2 + i * 0.07); // the flap's V
  } else {
    I(0.2, 0.7, 0xf2d04a, 0, 0), I(0.7, 0.2, 0xf2d04a, 0, 0); // a star
    I(0.36, 0.36, 0xf2d04a, 0, 0);
  }
}
