// Close-up detail for the bays: things on the walls (pegboards of tools,
// pictures, a cuckoo clock, a chalkboard), Mrs. Claus's kitchen corner and
// rocking chair, the cat asleep by the fire, candles that flicker, potted
// poinsettias, sacks of letters, frost on the panes, and the little job that
// makes elves visibly put a station together when they arrive.
//
// Everything static goes through the bay's Put (one merged mesh per bay); the
// few moving things (pendulum, cuckoo, cat, chair, steam, oven glow) are live.
import * as THREE from 'three';
import { RNG, lerp } from '../../engine/rng';
import { boxGeo, mesh } from '../../engine/kit';
import { bend, arms, Figure } from '../../engine/actors';
import type { Activity } from '../../engine/world';
import { Bay, Put, solid, reveal, toy, TOY_KINDS, TOY_COLS, WOODS, Rocker, Kitchen } from './shop';

const LEAF = 0x2f6a3a;

// ---- Candles: one flickering flame material per bay (all its flames merge into one mesh) ----

export interface Candles {
  /** A candle with its flame, base at (x, y, z). */
  put(p: Put, x: number, y: number, z: number, h?: number, col?: number): void;
}

export function candles(bay: Bay): Candles {
  const mat = new THREE.MeshBasicMaterial({ color: 0xffc860 });
  const base = new THREE.Color(0xffc860);
  const { c } = bay;
  c.acts.push({
    update(_dt, t) {
      // A soft, uneven flicker; brighter at night like the other glows.
      const f = 0.86 + 0.08 * Math.sin(t * 11.3) + 0.06 * Math.sin(t * 17.9 + 1.3);
      mat.color.copy(base).multiplyScalar(lerp(0.75, 1, c.world.shared.night) * f);
    },
  });
  return {
    put(p, x, y, z, h = 0.5, col = 0xf4f0e6) {
      p(0.22, h, 0.22, col, x, y, z);
      p(0.04, 0.06, 0.04, 0x2a2420, x, y + h, z);
      mesh(boxGeo(0.14, 0.22, 0.14), mat, x, y + h + 0.13, z, c.group);
    },
  };
}

// ---- Wall pieces ------------------------------------------------------------------------

/** A pegboard full of hanging tools (outlines painted behind them, like a tidy shop). */
export function pegboard(p: Put, rng: RNG, cx: number, y: number, z: number, w: number, h: number): void {
  const board = rng.pick([0xc8a878, 0xb89a6a, 0x9fb0a0, 0xd8c8a8]);
  p(w, h, 0.08, board, cx, y, z + 0.04);
  p(w + 0.2, 0.12, 0.14, 0x5a3a24, cx, y - 0.06, z + 0.06), p(w + 0.2, 0.12, 0.14, 0x5a3a24, cx, y + h - 0.06, z + 0.06);
  const zf = z + 0.12;
  const metal = 0xa8acb4;
  let x = cx - w / 2 + 0.35;
  while (x < cx + w / 2 - 0.3) {
    const kind = rng.int(0, 6);
    const ty = y + rng.range(0.25, h - 1.0);
    const handle = rng.pick([0xc83a3a, 0x2f6a44, 0x7a4a2c, 0x2c3f78, 0xe8c040]);
    p(0.06, 0.06, 0.08, 0x3a3434, x, ty + 0.75, zf - 0.04); // the peg
    if (kind === 0) p(0.1, 0.6, 0.06, 0x7a4a2c, x, ty, zf), p(0.36, 0.14, 0.08, metal, x, ty + 0.6, zf); // hammer
    else if (kind === 1) p(0.5, 0.5, 0.03, metal, x + 0.15, ty + 0.1, zf), p(0.18, 0.22, 0.06, 0x7a4a2c, x - 0.12, ty + 0.5, zf); // saw
    else if (kind === 2) p(0.08, 0.5, 0.05, metal, x, ty + 0.2, zf), p(0.12, 0.26, 0.07, handle, x, ty - 0.06, zf); // screwdriver
    else if (kind === 3) p(0.08, 0.6, 0.04, metal, x, ty, zf), p(0.22, 0.12, 0.05, metal, x, ty + 0.6, zf); // spanner
    else if (kind === 4) for (const s of [-0.05, 0.05]) p(0.05, 0.5, 0.05, s < 0 ? handle : metal, x + s, ty + 0.1, zf); // pliers
    else if (kind === 5) p(0.4, 0.4, 0.06, 0xc8a870, x + 0.1, ty + 0.25, zf), p(0.2, 0.2, 0.07, board, x + 0.1, ty + 0.35, zf); // a coil of twine
    else p(0.3, 0.2, 0.12, 0x9a6a3e, x, ty + 0.55, zf), p(0.08, 0.45, 0.06, 0x7a4a2c, x, ty + 0.1, zf); // mallet
    x += rng.range(0.5, 0.75);
  }
}

/** A framed picture: a snowy landscape, a portrait of Santa, a reindeer, or a toy sketch. */
export function picture(p: Put, rng: RNG, x: number, y: number, z: number, w = 1.2, h = 0.9): void {
  const fr = rng.pick([0xc8a040, 0x5a3a24, 0x3a2a20, 0xf0ece0]);
  p(w + 0.16, h + 0.16, 0.08, fr, x, y - 0.08, z + 0.04);
  const zf = z + 0.09;
  const kind = rng.int(0, 3);
  if (kind === 0) {
    p(w, h * 0.55, 0.02, 0x9ac0e0, x, y + h * 0.45, zf); // sky
    p(w, h * 0.45, 0.02, 0xf4f6ff, x, y, zf); // snow
    p(0.2, 0.36, 0.03, 0x2f6a3a, x - w * 0.25, y + h * 0.3, zf), p(0.3, 0.24, 0.03, 0xa8302c, x + w * 0.2, y + h * 0.3, zf); // a fir and a cottage
  } else if (kind === 1) {
    p(w, h, 0.02, 0x3a2a3a, x, y, zf);
    p(w * 0.5, h * 0.45, 0.03, 0xc0302e, x, y, zf), p(w * 0.3, h * 0.3, 0.03, 0xf0c8a0, x, y + h * 0.42, zf);
    p(w * 0.3, h * 0.2, 0.04, 0xf4f4f8, x, y + h * 0.3, zf), p(w * 0.34, h * 0.16, 0.03, 0xc0302e, x, y + h * 0.72, zf);
  } else if (kind === 2) {
    p(w, h, 0.02, 0x2c3f58, x, y, zf);
    p(w * 0.45, h * 0.25, 0.03, 0x8a5a3a, x, y + h * 0.35, zf), p(w * 0.12, h * 0.3, 0.03, 0x8a5a3a, x + w * 0.24, y + h * 0.55, zf);
    p(0.08, 0.08, 0.04, 0xd83a3a, x + w * 0.3, y + h * 0.72, zf); // a red nose
    for (let i = 0; i < 5; i++) p(0.05, 0.05, 0.03, 0xfff0c0, x + rng.range(-w / 2 + 0.1, w / 2 - 0.1), y + rng.range(h * 0.7, h - 0.08), zf);
  } else {
    p(w, h, 0.02, 0xefe2c0, x, y, zf);
    for (let i = 0; i < 3; i++) p(rng.range(0.2, 0.5), 0.03, 0.03, 0x3a5a8a, x + rng.range(-0.2, 0.2), y + 0.15 + i * 0.22, zf);
    p(0.3, 0.3, 0.03, rng.pick(TOY_COLS), x + w * 0.22, y + h * 0.4, zf);
  }
}

/**
 * The cuckoo clock: a carved little house with a dial, pine-cone weights on
 * chains, a swinging pendulum, and a bird that pops out every so often.
 */
export function cuckooClock(bay: Bay, p: Put, rng: RNG, x: number, y: number, z: number): void {
  const { c } = bay;
  const wood = rng.pick([0x6a4228, 0x5a3a24, 0x7a4e30]);
  p(1.1, 1.2, 0.4, wood, x, y, z + 0.2);
  p(1.4, 0.2, 0.6, 0x4a2e1e, x, y + 1.2, z + 0.25), p(1.0, 0.2, 0.5, 0x4a2e1e, x, y + 1.4, z + 0.25), p(0.5, 0.18, 0.4, 0x4a2e1e, x, y + 1.6, z + 0.25);
  p(0.7, 0.7, 0.05, 0xf0ece0, x, y + 0.2, z + 0.42); // dial
  p(0.05, 0.3, 0.03, 0x2a2420, x, y + 0.55, z + 0.45), p(0.24, 0.05, 0.03, 0x2a2420, x + 0.1, y + 0.55, z + 0.45); // hands
  p(0.3, 0.26, 0.04, 0x3a2418, x, y + 0.94, z + 0.42); // the little door
  for (const s of [-0.25, 0.25]) p(0.18, 0.18, 0.1, 0x2f6a3a, x + s * 2.2, y + 1.2, z + 0.4); // carved leaves
  // Chains and pine-cone weights hanging below.
  for (const s of [-0.22, 0.22]) {
    const dy = s < 0 ? 1.4 : 1.0;
    p(0.03, dy, 0.03, 0xb8a050, x + s, y - dy, z + 0.3);
    p(0.16, 0.36, 0.16, 0x5a3a24, x + s, y - dy - 0.36, z + 0.3);
  }
  const pend = new THREE.Group();
  pend.position.set(x, y, z + 0.32);
  const bob = solid((q) => {
    q(0.03, 0.9, 0.03, 0xb8a050, 0, -0.9, 0);
    q(0.22, 0.22, 0.05, 0xd8b040, 0, -1.06, 0);
  });
  pend.add(bob);
  c.world.scene.add(pend);
  const bird = solid((q) => {
    q(0.2, 0.16, 0.24, 0xd8c070, 0, 0, 0);
    q(0.08, 0.04, 0.1, 0xf08a2a, 0, 0.06, 0.15);
    q(0.04, 0.04, 0.02, 0x2a2420, 0.06, 0.1, 0.1);
  });
  bird.position.set(x, y + 0.98, z + 0.2);
  c.world.scene.add(bird);
  let next = rng.range(10, 40);
  let out = -1;
  c.acts.push({
    update(dt, t) {
      pend.rotation.z = Math.sin(t * Math.PI) * 0.3;
      next -= dt;
      if (next <= 0 && out < 0) {
        out = 0;
        next = rng.range(50, 80);
        c.world.sound('chime', x, z);
      }
      if (out >= 0) {
        // Out it comes, bobs twice ("cuckoo, cuckoo"), and back in.
        out += dt;
        const k = Math.min(1, out * 3) * Math.min(1, Math.max(0, (2.4 - out) * 3));
        bird.position.z = z + 0.2 + k * 0.3;
        bird.rotation.x = k * Math.max(0, Math.sin(out * 6)) * 0.4;
        if (Math.floor(out / 1.0) !== Math.floor((out - dt) / 1.0) && out < 2) c.world.sound('chime', x, z);
        if (out > 2.4) out = -1;
      }
    },
  });
}

/** A chalkboard with the day's schedule: chalk scribbles, a tick list, little drawings. */
export function chalkboard(bay: Bay, p: Put, rng: RNG, x: number, y: number, z: number): void {
  const cv = document.createElement('canvas');
  cv.width = 32;
  cv.height = 22;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#25332c';
  g.fillRect(0, 0, 32, 22);
  g.fillStyle = '#3a4a42';
  for (let i = 0; i < 10; i++) g.fillRect(rng.int(0, 30), rng.int(0, 20), rng.int(2, 6), 1); // smudges
  g.fillStyle = '#e8e8e0';
  g.fillRect(9, 2, 14, 1); // heading
  for (let r = 0; r < 5; r++) {
    const yy = 6 + r * 3;
    g.fillStyle = '#e8e8e0';
    g.fillRect(3, yy, 2, 1);
    let l = 0;
    while (l < rng.int(8, 14)) {
      const wd = rng.int(1, 4);
      g.fillRect(7 + l, yy, wd, 1);
      l += wd + 1;
    }
    g.fillStyle = rng.pick(['#f0a0a0', '#a0e0a0', '#f0e090']);
    if (rng.chance(0.6)) g.fillRect(24, yy - 1, 2, 2);
  }
  g.fillStyle = '#a0d0a0';
  g.fillRect(27, 14, 1, 1), g.fillRect(26, 15, 3, 1), g.fillRect(25, 16, 5, 1), g.fillRect(27, 17, 1, 2); // a tiny tree
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = mesh(new THREE.PlaneGeometry(2.4, 1.65), new THREE.MeshLambertMaterial({ map: tex }), x, y + 0.82, z + 0.1, bay.c.group);
  m.userData.dynamic = true; // keep its uvs: static merging drops them
  p(2.6, 0.12, 0.14, 0x6a4228, x, y - 0.1, z + 0.07), p(2.6, 0.12, 0.14, 0x6a4228, x, y + 1.66, z + 0.07);
  p(0.12, 1.9, 0.14, 0x6a4228, x - 1.25, y - 0.1, z + 0.07), p(0.12, 1.9, 0.14, 0x6a4228, x + 1.25, y - 0.1, z + 0.07);
  p(2.4, 0.06, 0.2, 0x6a4228, x, y - 0.12, z + 0.16); // chalk ledge
  p(0.2, 0.06, 0.06, 0xf4f4f0, x - 0.6, y - 0.06, z + 0.18), p(0.3, 0.1, 0.12, 0x5a4a3a, x + 0.7, y - 0.06, z + 0.18);
}

// ---- Floor-standing bits ---------------------------------------------------------------

/** A potted poinsettia: red bracts in a cross, gold centres, a wrapped pot. */
export function poinsettia(p: Put, rng: RNG, x: number, y: number, z: number, s = 1): void {
  const pot = rng.pick([0xa8302c, 0xc8a040, 0x8a5a34, 0x2f6a44, 0xf0ece0]);
  p(0.5 * s, 0.45 * s, 0.5 * s, pot, x, y, z);
  p(0.56 * s, 0.08 * s, 0.56 * s, 0xc8a040, x, y + 0.36 * s, z);
  p(0.7 * s, 0.14 * s, 0.7 * s, LEAF, x, y + 0.45 * s, z);
  const red = rng.pick([0xd8303a, 0xc82838, 0xe84a5a]);
  p(0.9 * s, 0.12 * s, 0.3 * s, red, x, y + 0.56 * s, z), p(0.3 * s, 0.12 * s, 0.9 * s, red, x, y + 0.56 * s, z);
  p(0.6 * s, 0.12 * s, 0.6 * s, red, x, y + 0.62 * s, z, Math.PI / 4);
  p(0.14 * s, 0.08 * s, 0.14 * s, 0xf2d04a, x, y + 0.74 * s, z);
}

/** A sack of children's letters, spilling over. */
export function letterSack(p: Put, rng: RNG, x: number, z: number): void {
  const col = rng.pick([0xb89a6a, 0xa8865a, 0x9a3a32]);
  p(1.0, 0.9, 0.9, col, x, 0, z);
  p(0.7, 0.3, 0.6, col, x, 0.9, z);
  p(0.8, 0.08, 0.7, 0xf4f0e6, x, 1.12, z); // the open mouth, full of envelopes
  const env = [0xf4f0e6, 0xe8e0c8, 0xd8e4f0, 0xf0d8d8];
  for (let i = 0; i < 6; i++) p(0.44, 0.04, 0.3, rng.pick(env), x + rng.range(-0.9, 0.9), i < 3 ? 1.16 + i * 0.03 : 0, z + rng.range(-0.2, 0.9), rng.range(-0.8, 0.8));
  p(0.16, 0.04, 0.12, 0xc83a3a, x + 0.3, 1.2, z + 0.1); // a red wax seal on top
}

/** Frost in the bottom corners of a pane, and snow on the outer sill. */
export function frost(p: Put, x0: number, x1: number, lo: number, z: number): void {
  for (const [x, s] of [[x0 + 0.05, 1], [x1 - 0.05, -1]] as const) {
    p(0.5, 0.12, 0.04, 0xeef4ff, x + s * 0.25, lo, z);
    p(0.3, 0.12, 0.04, 0xe4eefa, x + s * 0.15, lo + 0.12, z);
    p(0.14, 0.12, 0.04, 0xdce8f8, x + s * 0.07, lo + 0.24, z);
  }
}

/** A low cubby shelf under a window, crowded with toys. */
export function cubby(p: Put, rng: RNG, cx: number, z: number, w: number, h: number): void {
  const wood = rng.pick(WOODS);
  p(w, 0.12, 0.8, wood, cx, h - 0.12, z + 0.4);
  p(w, 0.1, 0.8, wood, cx, 0, z + 0.4);
  for (let x = cx - w / 2; x <= cx + w / 2 + 0.01; x += w / Math.max(1, Math.round(w / 1.4))) p(0.1, h, 0.8, wood, x, 0, z + 0.4);
  for (let x = cx - w / 2 + 0.4; x < cx + w / 2 - 0.3; x += rng.range(0.55, 0.8)) {
    toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), x, h, z + 0.4 + rng.range(-0.1, 0.1), 0.7);
    if (h > 0.9 && rng.chance(0.7)) toy(p, rng.pick(TOY_KINDS), rng.pick(TOY_COLS), rng.pick(TOY_COLS), x, 0.1, z + 0.45, 0.6);
  }
}

// ---- Mrs. Claus's corner: a kitchen in one wall slot ----------------------------------

export function kitchen(bay: Bay, p: Put, rng: RNG, cx: number, cd: Candles): void {
  const { c, wallZ: z0 } = bay;
  const w = c.world;
  const wood = rng.pick([0xe8dcc0, 0xb8d0c0, 0xd8c0a0]);
  const top = 0x8a5a34;
  // Back wall: a tiled splashback, shelves of jars and plates, pans on hooks.
  for (let x = cx - 4.8; x < cx + 4.8; x += 0.6) for (let y = 1.0; y < 2.8; y += 0.6) p(0.56, 0.56, 0.05, (Math.round(x / 0.6) + Math.round(y / 0.6)) % 2 ? 0xf0ece0 : 0x8ab0c8, x + 0.3, y, z0 + 0.03);
  p(9.6, 0.12, 0.7, top, cx, 4.0, z0 + 0.35);
  for (let i = 0; i < 8; i++) {
    const x = cx - 4.2 + i * 1.15;
    if (i % 3 === 2) p(0.6, 0.5, 0.06, rng.pick([0xf4f0e6, 0x8ab0c8, 0xd8a0a8]), x, 4.12, z0 + 0.2); // a plate on its edge
    else p(0.4, 0.5, 0.4, 0xd8e4ec, x, 4.12, z0 + 0.4), p(0.42, 0.1, 0.42, rng.pick([0xc83a3a, 0x2f6a44, 0xc8a040]), x, 4.62, z0 + 0.4);
  }
  for (const x of [cx + 1.5, cx + 2.3, cx + 3.0]) p(0.05, 0.4, 0.05, 0x3a3434, x, 5.2, z0 + 0.1), p(0.6, 0.06, 0.6, 0x5a5a62, x, 4.9, z0 + 0.3);
  // Counter with cupboard doors and knobs.
  p(5.6, 0.9, 1.2, wood, cx + 1.4, 0, z0 + 0.6);
  p(5.8, 0.12, 1.3, top, cx + 1.4, 0.9, z0 + 0.65);
  for (let i = 0; i < 4; i++) p(1.2, 0.7, 0.04, shadeOf(wood, 0.9), cx - 0.7 + i * 1.4, 0.1, z0 + 1.22), p(0.08, 0.08, 0.05, 0xc8a040, cx - 0.3 + i * 1.4, 0.5, z0 + 1.25);
  // On the counter: a rolling pin, flour, a cookie jar, a bowl, cookie cutters.
  p(0.8, 0.14, 0.14, 0xd8b07a, cx - 0.4, 1.02, z0 + 0.9), p(0.5, 0.5, 0.4, 0xf4f0e6, cx - 1.0, 1.02, z0 + 0.4);
  p(0.44, 0.5, 0.44, 0xd8e4ec, cx + 0.4, 1.02, z0 + 0.5), p(0.3, 0.1, 0.3, 0xc83a3a, cx + 0.4, 1.52, z0 + 0.5);
  p(0.6, 0.24, 0.6, 0x8ab0c8, cx + 3.6, 1.02, z0 + 0.7), p(0.5, 0.04, 0.5, 0xf0e4c8, cx + 3.6, 1.2, z0 + 0.7);
  p(0.14, 0.06, 0.2, 0xc8ccd4, cx + 2.6, 1.02, z0 + 1.0), p(0.2, 0.06, 0.14, 0xc8ccd4, cx + 2.9, 1.02, z0 + 1.0);
  cd.put(p, cx + 4.1, 1.02, z0 + 0.3, 0.4, 0xc8343a);
  // The cooling rack on the counter: cookies (live) sit on it.
  const rackX = cx + 1.6;
  p(1.4, 0.06, 0.8, 0xa8acb4, rackX, 1.14, z0 + 0.7);
  for (const s of [-0.65, 0.65]) p(0.06, 0.12, 0.8, 0xa8acb4, rackX + s, 1.02, z0 + 0.7);
  const rack = new THREE.Group();
  for (let i = 0; i < 12; i++) {
    const ck = solid((q) => {
      q(0.18, 0.05, 0.18, 0xc8904a, 0, 0, 0);
      q(0.06, 0.02, 0.06, rng.pick([0x5a3424, 0xc83a3a, 0xf4f0e6]), 0.03, 0.05, 0.02);
    });
    ck.position.set(-0.55 + (i % 6) * 0.22, 0, -0.18 + Math.floor(i / 6) * 0.36);
    rack.add(ck);
  }
  w.cam.place(rack, rackX, z0 + 0.7, 1.2);
  w.scene.add(rack);
  // The oven: a brick dome with a glowing mouth (brighter when the door is open).
  const ox = cx - 3.2;
  for (let y = 0, r = 0; y < 2.4; y += 0.4, r++) for (let x = -1.2 + (r % 2) * 0.2; x < 1.2; x += 0.6) p(0.56, 0.36, 1.6, rng.pick([0xa84a32, 0x9a3f2c, 0xb85a3a]), ox + x + 0.28, y, z0 + 0.8);
  p(2.0, 0.3, 1.4, 0x8a3a28, ox, 2.4, z0 + 0.7), p(0.5, 2.0, 0.5, 0x7a3a2a, ox, 2.6, z0 + 0.3); // top and flue
  p(1.2, 0.08, 0.12, 0x2a2420, ox, 1.6, z0 + 1.62); // door rail
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xff8a30 });
  mesh(boxGeo(1.0, 0.8, 0.06), glowMat, ox, 1.0, z0 + 1.62, c.group);
  cd.put(p, ox + 0.9, 2.7, z0 + 0.9, 0.3);
  // The stove and the cocoa pot.
  p(1.4, 0.06, 1.0, 0x2a2626, cx + 3.6, 0.96, z0 + 0.7);
  const steam = [0, 1, 2].map(() => {
    const m = mesh(boxGeo(0.22, 0.22, 0.22), 0xece8e4, 0, 0, 0, w.scene);
    m.castShadow = false;
    return m;
  });
  // A little rug to stand on, a flour sack and a broom against the counter.
  p(1.0, 1.1, 0.8, 0xe8e0d0, cx - 1.9, 0, z0 + 1.5), p(0.7, 0.3, 0.6, 0xe8e0d0, cx - 1.9, 1.1, z0 + 1.5);
  p(0.1, 2.2, 0.1, 0x9a6a3e, cx + 4.6, 0, z0 + 1.35), p(0.6, 0.5, 0.25, 0xd8b860, cx + 4.6, 0, z0 + 1.45);
  w.block(cx, z0 + 1.0, 4.6, 0.8);
  w.block(cx - 1.9, z0 + 1.5, 0.7);
  const stand = 2.8;
  const kit: Kitchen = { rack, oven: { x: ox, z: z0 + stand }, cool: { x: rackX, z: z0 + stand }, stove: { x: cx + 3.6, z: z0 + stand }, open: 0, steam: 0.4 };
  const s = bay.spot('kitchen', rackX, z0 + stand);
  s.n = rng.int(4, 9);
  s.data = kit;
  reveal(rack, s.n);
  const base = new THREE.Color(0xff8a30);
  c.lamp(ox, 1.2, z0 + 2.2, 4, 7, 0xff9a50, true, 0.15);
  c.acts.push({
    update(dt, t) {
      kit.steam = Math.max(0.15, kit.steam - dt * 0.04);
      kit.open = Math.max(0, kit.open - dt * 0.8); // the oven door swings shut unless held open
      glowMat.color.copy(base).multiplyScalar((0.55 + 0.45 * kit.open) * (0.9 + 0.1 * Math.sin(t * 7)));
      steam.forEach((m, i) => {
        const u = (t * 0.35 + i / 3) % 1;
        w.cam.place(m, cx + 3.6 + Math.sin(u * 6 + i) * 0.12, z0 + 0.7, 1.3 + u * 1.4);
        m.scale.setScalar((1.1 - u) * kit.steam);
      });
    },
  });
  // A copper pot on the stove (static), its lid.
  p(0.6, 0.4, 0.6, 0xc87a4a, cx + 3.6, 1.0, z0 + 0.7), p(0.64, 0.06, 0.64, 0xb06a3a, cx + 3.6, 1.4, z0 + 0.7);
}

// ---- The fireside: rocking chair, yarn basket, the sleeping cat -------------------------

export function fireside(bay: Bay, p: Put, rng: RNG, hx: number, hz: number): void {
  const { c } = bay;
  const w = c.world;
  // The rocking chair, angled toward the fire.
  const rx = hx + rng.pick([-1, 1]) * 3.6;
  const rz = hz + 0.6;
  const face = Math.atan2(hx - rx, hz - 1.6 - rz);
  if (w.isFree(rx, rz, 0.6)) {
    const wood = rng.pick([0x6a4228, 0x8a5a34, 0x5a3a24]);
    const cushion = rng.pick([0xa8302c, 0x2f6a44, 0xc89a2c]);
    const outer = new THREE.Group();
    const chair = solid((q) => {
      for (const sx of [-0.4, 0.4]) {
        q(0.1, 0.1, 1.5, wood, sx, 0, -0.05); // rockers
        q(0.08, 0.4, 0.08, wood, sx, 0.05, 0.3), q(0.08, 1.4, 0.08, wood, sx, 0.05, -0.38);
        q(0.08, 0.06, 0.6, wood, sx, 0.75, 0); // arm rests
      }
      q(0.9, 0.1, 0.8, wood, 0, 0.42, 0);
      q(0.8, 0.08, 0.7, cushion, 0, 0.52, 0);
      for (let i = 0; i < 4; i++) q(0.08, 0.9, 0.06, wood, -0.3 + i * 0.2, 0.55, -0.4);
      q(0.9, 0.1, 0.08, wood, 0, 1.4, -0.4);
      q(0.7, 0.5, 0.08, 0xf0e4c8, 0, 0.7, -0.36); // an antimacassar
    });
    outer.add(chair);
    w.cam.place(outer, rx, rz);
    outer.rotation.y = face;
    w.scene.add(outer);
    const r: Rocker = { chair, x: rx, z: rz, face, rock: 0 };
    let amp = 0;
    c.acts.push({
      update(dt, t) {
        // It rocks while someone sits in it, and settles slowly after.
        amp += ((r.rock > 0 ? 1 : 0) - amp) * Math.min(1, dt * (r.rock > 0 ? 1.5 : 0.6));
        chair.rotation.x = Math.sin(t * 1.4) * 0.09 * amp;
        r.rock = 0; // a sitter sets it again every frame; empty, the chair settles
      },
    });
    // (No obstacle: the knitting activity claims the chair's spot when she sits.)
    bay.spot('rocker', rx, rz).data = r;
    // A basket of yarn beside it, a ball rolled out with its thread.
    const bx = rx + (rx > hx ? 0.9 : -0.9);
    p(0.6, 0.4, 0.6, 0x9a7a4a, bx, 0, rz + 0.5);
    for (let i = 0; i < 3; i++) p(0.24, 0.24, 0.24, rng.pick([0xc8343a, 0x2f6a44, 0xe8dcc0, 0x5a8ac8]), bx - 0.15 + i * 0.15, 0.36, rz + 0.45 + (i % 2) * 0.1);
    p(0.24, 0.24, 0.24, 0xc8343a, bx + 0.3, 0, rz + 1.3), p(0.04, 0.02, 0.7, 0xc8343a, bx + 0.15, 0, rz + 0.95, 0.3);
  }
  // The cat, curled up asleep on the hearth stone, breathing slowly.
  const fur = rng.pick([0x3a3434, 0xd88a3a, 0xe8e0d0, 0x8a8a90, 0x6a4a34]);
  const cx = hx + rng.pick([-1.8, 1.8]);
  const cz = hz - 1.2;
  const cat = solid((q) => {
    q(0.8, 0.32, 0.6, fur, 0, 0, 0);
    q(0.36, 0.28, 0.34, fur, 0.36, 0.04, 0.22); // head tucked in
    q(0.08, 0.1, 0.08, fur, 0.28, 0.32, 0.22), q(0.08, 0.1, 0.08, fur, 0.44, 0.32, 0.22); // ears
    q(0.18, 0.03, 0.02, 0x2a2420, 0.38, 0.18, 0.4); // closed eyes
    q(0.7, 0.12, 0.14, fur, -0.05, 0, 0.36); // tail wrapped round
    q(0.14, 0.12, 0.14, 0xf4f0e6, 0.32, 0, 0.42); // white paw
  });
  w.cam.place(cat, cx, cz, 0.14);
  cat.rotation.y = rng.range(-0.4, 0.4);
  w.scene.add(cat);
  const ph = rng.range(0, 6);
  c.acts.push({
    update(_dt, t) {
      cat.scale.y = 1 + Math.sin(t * 1.7 + ph) * 0.06;
      cat.scale.x = 1 + Math.sin(t * 1.7 + ph) * 0.02;
    },
  });
}

// ---- Setting up and packing up: elves visibly at work while the director builds --------

/**
 * While the director puts a station's props together (piece by piece) or takes
 * them apart, its elves crouch and hammer instead of standing idle. When it is
 * done, they straighten up and the station takes over their poses again.
 */
export function setupHands(bay: Bay): void {
  const busy = new Set<Activity>();
  bay.c.acts.push({
    update(_dt, t) {
      for (const a of bay.c.acts) {
        const building = !!a.arriving && a.buildPieces === undefined && !!a.def;
        const packing = !!a.retired && !!a.def?.packUp && !a.cleared;
        const figs: Figure[] = [];
        for (const o of a.owned ?? []) {
          const f = (o.userData.leave as { fig?: Figure } | undefined)?.fig;
          if (f && o.visible && !o.userData.leaving) figs.push(f);
        }
        if ((building || packing) && figs.length) {
          busy.add(a);
          figs.forEach((f, i) => {
            const s = Math.max(0, Math.sin(t * 7 + i * 2.1));
            bend(f, 0.45, 0.35);
            arms(f, -1.0, -0.9 - s * 1.0);
          });
        } else if (busy.has(a)) {
          busy.delete(a);
          figs.forEach((f) => (bend(f, 0), arms(f, 0)));
        }
      }
    },
  });
}

function shadeOf(hex: number, k: number): number {
  return new THREE.Color(hex).multiplyScalar(k).getHex();
}

