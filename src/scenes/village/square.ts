// The town square: the heart of the village, laid out around the first view.
// A cobbled plaza (painted into the ground canvas, with its own track style),
// the big tree in the middle, a frozen fountain, a bandstand, benches, a ring
// of lamp posts with bunting strung between them, market stalls, the North
// Pole, and around it the town hall with its clock tower, Santa's house and
// shopfronts. Activities find all of it through world.places.
import * as THREE from 'three';
import type { Chunk } from '../../engine/chunks';
import type { Place } from '../../engine/world';
import type { Builder, Palette } from './props';
import { buildHouse, houseSize, SNOW, ICE, type House, type Kind } from './houses';
import { buildSpecial, specialSize } from './specials';
import { lantern, bigTree, marker, stall } from './landmarks';

/** The plaza rectangle around the heart crossing (cx, cz): x ±HALF, z from cz - 1.3 to cz + DEEP. */
export const HALF = 12;
export const DEEP = 11;

/** Cobbles: rows of small stones with dark joints, dusted with snow. Surface kind 3. */
export function paintPlaza(c: Chunk, cx: number, cz: number) {
  const g = c.ground;
  const r = c.rng;
  const x0 = cx - HALF;
  const x1 = cx + HALF;
  const z0 = cz - 1.3;
  const z1 = cz + DEEP;
  const pts = [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }];
  g.markSurface(3, pts);
  const cv = g.ctx;
  cv.save();
  g.outline(pts);
  cv.clip();
  cv.fillStyle = 'rgb(150,146,160)'; // the joints
  cv.fillRect(g.tx(x0), g.ty(z0), (x1 - x0) * g.tpu, (z1 - z0) * g.tpu);
  // Stones: offset rows, each stone a slightly different warm grey.
  const row = 0.5 * g.tpu;
  for (let y = g.ty(z0), k = 0; y < g.ty(z1); y += row, k++) {
    for (let x = g.tx(x0) - (k % 2) * 3; x < g.tx(x1); ) {
      const len = r.int(4, 7);
      const v = r.range(0.85, 1.08);
      cv.fillStyle = `rgb(${200 * v},${194 * v},${204 * v})`;
      cv.fillRect(Math.round(x), Math.round(y), len - 1, row - 1);
      x += len;
    }
  }
  // Snow dusting: drifts of white sitting in the joints and along the edges.
  for (let i = 0; i < 260; i++) {
    const x = g.tx(r.range(x0, x1));
    const y = g.ty(r.range(z0, z1));
    cv.fillStyle = `rgba(240,244,255,${r.range(0.3, 0.8)})`;
    cv.fillRect(Math.round(x), Math.round(y), r.int(2, 9), r.int(1, 4));
  }
  cv.restore();
  // A pale kerb round the edge.
  g.outline(pts);
  cv.strokeStyle = 'rgb(226,224,230)';
  cv.lineWidth = 3;
  cv.stroke();
  g.styles[3] = { mul: [0.9, 0.9, 0.96], decay: 0.06 }; // faint prints on stone that soon fade
}

/** A frozen fountain: an eight-sided stone basin of ice, a column and bowl, icicle jets. */
function fountain(b: Builder, P: Palette, x: number, z: number) {
  const stone = 0xa8a4b0;
  b.geo(new THREE.CylinderGeometry(2.2, 2.3, 0.6, 8).translate(x, 0.3, z), stone);
  b.geo(new THREE.CylinderGeometry(1.95, 1.95, 0.08, 8).translate(x, 0.6, z), ICE);
  b.geo(new THREE.CylinderGeometry(0.3, 0.4, 1.4, 8).translate(x, 1.3, z), stone);
  b.geo(new THREE.CylinderGeometry(0.9, 0.5, 0.3, 8).translate(x, 2.1, z), stone).geo(new THREE.CylinderGeometry(0.85, 0.85, 0.08, 8).translate(x, 2.28, z), SNOW);
  b.geo(new THREE.CylinderGeometry(0.12, 0.2, 0.7, 6).translate(x, 2.6, z), ICE);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.box(0.08, 0.5 + (i % 3) * 0.15, 0.08, ICE, x + Math.cos(a) * 0.8, 1.6 + (i % 2) * 0.1, z + Math.sin(a) * 0.8);
  }
  b.glow(0.2, 0.2, 0.2, P.win[2], x, 2.95, z);
}

/** A bandstand: an eight-sided platform, slim posts, a pointed roof hung with lights. */
function bandstand(b: Builder, P: Palette, x: number, z: number, roofC: number) {
  b.geo(new THREE.CylinderGeometry(2.4, 2.5, 0.5, 8).translate(x, 0.25, z), 0xd8d0c4);
  b.box(1.0, 0.25, 0.6, 0xa0a0aa, x, 0, z + 2.6);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    b.box(0.12, 2.4, 0.12, 0xf6f2ee, x + Math.cos(a) * 2.2, 0.5, z + Math.sin(a) * 2.2);
    if (i % 2) b.box(1.6, 0.06, 0.06, 0xf6f2ee, x + Math.cos(a + 0.4) * 2.05, 1.2, z + Math.sin(a + 0.4) * 2.05, -a - 0.4 + Math.PI / 2);
  }
  b.geo(new THREE.ConeGeometry(2.9, 1.7, 8).rotateY(Math.PI / 8).translate(x, 3.75, z), roofC);
  b.geo(new THREE.ConeGeometry(2.0, 1.2, 8).rotateY(Math.PI / 8).translate(x, 4.05, z), SNOW);
  b.glow(0.3, 0.4, 0.3, P.gold, x, 4.6, z);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    b.glow(0.16, 0.16, 0.16, P.bulbs[(i % 5) * 3 + (i % 3)], x + Math.cos(a) * 2.75, 2.85, z + Math.sin(a) * 2.75);
  }
}

/** Bunting: little coloured flags hanging along a sagging line between two posts. */
function bunting(b: Builder, ax: number, az: number, bx: number, bz: number, y: number, k: number) {
  const n = Math.round(Math.hypot(bx - ax, bz - az) / 0.45);
  const cols = [[0xd8303a, 0x2f7a4a, 0xf0c040], [0xd8303a, 0xf6f2ee], [0x2a5a9a, 0xf0c040, 0xd8303a]][k % 3];
  for (let i = 1; i < n; i++) {
    const u = i / n;
    const yy = y - Math.sin(u * Math.PI) * 0.8;
    b.box(0.26, 0.3, 0.04, cols[i % cols.length], ax + (bx - ax) * u, yy - 0.3, az + (bz - az) * u, Math.atan2(bz - az, bx - ax) * -1);
    b.box(0.3, 0.04, 0.04, 0x3a2a2a, ax + (bx - ax) * u, yy, az + (bz - az) * u, Math.atan2(bz - az, bx - ax) * -1);
  }
}

export interface PlazaOut {
  /** The buildings round the square, each with the z its front path runs to. */
  houses: { house: House; zl: number }[];
}

/**
 * Lay out the heart. `lane` gives the long lane's z at x; `side` (+1/-1) picks
 * which side of the town hall Santa's house stands.
 */
export function buildPlaza(c: Chunk, b: Builder, P: Palette, cx: number, cz: number, side: number, lane: (x: number) => number): PlazaOut {
  const r = c.rng;
  const w = c.world;
  const houses: { house: House; zl: number }[] = [];
  // ---- Around the square: the town hall at its head, Santa's house beside it ----------
  const th = specialSize('townhall');
  const hall = buildSpecial(b, r, P, 'townhall', cx, lane(cx) - 2.2 - th.d / 2);
  houses.push({ house: hall, zl: lane(cx) });
  w.places.townhall = { x: hall.door.x, z: hall.door.z, rx: 0.6, rz: 0.6, dx: 0, dz: 2.2 } as Place;
  const ss = houseSize(r, 'santa');
  const sx = cx + side * (th.w / 2 + 0.8 + ss.w / 2);
  const santa = buildHouse(b, r, P, sx, lane(sx) - 2.4 - ss.d / 2, 0, { kind: 'santa', ...ss });
  houses.push({ house: santa, zl: lane(sx) });
  w.places.santa = { ...santa.door, rx: 0.6, rz: 0.6 } as Place;
  // Flanking shops on both sides of the plaza, fronts level with its south edge.
  const flank: Kind[] = r.pick([['cocoa', 'toys'], ['sweets', 'cocoa'], ['cocoa', 'candles'], ['toys', 'cocoa']]);
  [-1, 1].forEach((s, i) => {
    const kind = flank[i];
    const sz = houseSize(r, kind);
    const fx = cx + s * (HALF + 0.6 + sz.w / 2);
    houses.push({ house: buildHouse(b, r, P, fx, cz + DEEP - sz.d / 2 - 0.2, 0, { kind, ...sz }), zl: cz + DEEP + 1.2 });
  });

  // ---- On the plaza ----------------------------------------------------------------------
  const tz = cz + 4.6;
  const tr = bigTree(c, b, P, cx, tz, r.range(10, 11.5));
  w.places.tree = { x: cx, z: tz, rx: tr + 0.7, rz: tr + 0.7 };
  w.places.square = { x: cx, z: cz + 5, rx: HALF, rz: 6 };
  const fs = r.pick([-1, 1]);
  fountain(b, P, cx + fs * 8, cz + 5.2);
  w.places.fountain = w.block(cx + fs * 8, cz + 5.2, 2.4);
  bandstand(b, P, cx - fs * 8, cz + 5.2, r.pick([0xb8282e, 0x2f6a3e, 0x2a4a8a]));
  w.places.bandstand = w.block(cx - fs * 8, cz + 5.2, 2.6);
  marker(b, P, cx - 4.6, cz + 10.2);
  w.block(cx - 4.6, cz + 10.2, 0.8);
  for (const s of [-1, 1]) {
    // Benches facing the tree.
    const bx = cx + s * 4.2;
    const bz = cz + 9.8;
    b.frame(bx, bz, Math.PI);
    b.box(2.0, 0.14, 0.6, 0x6a4428, 0, 0.5, 0).box(2.0, 0.5, 0.1, 0x6a4428, 0, 0.65, -0.3).box(0.12, 0.5, 0.5, 0x2a2a3a, -0.85, 0, 0).box(0.12, 0.5, 0.5, 0x2a2a3a, 0.85, 0, 0);
    b.box(1.9, 0.08, 0.45, SNOW, 0, 0.64, 0.04).frame();
    w.block(bx, bz, 1.1, 0.5);
    w.places[s < 0 ? 'benchW' : 'benchE'] = { x: bx, z: bz - 0.8, rx: 0.8, rz: 0.4 };
  }
  // Market stalls down both sides.
  let k = 0;
  for (const s of [-1, 1]) for (const dz of [1.6, 7.4]) stall(c, b, P, cx + s * (HALF - 1.6), cz + dz, k++);
  // Lamp posts in a ring, with bunting strung between neighbours.
  const ring: [number, number][] = [];
  for (const s of [-1, 1]) for (const dz of [-0.6, 4.5, DEEP - 0.6]) ring.push([cx + s * (HALF - 0.4), cz + dz]);
  for (const dx of [-5, 5]) ring.push([cx + dx, cz + DEEP - 0.6]);
  ring.forEach(([x, z], i) => lantern(c, b, P, x, z, i % 3 === 0, 0));
  bunting(b, cx - HALF + 0.4, cz - 0.6, cx - 5, cz + DEEP - 0.6, 3.1, 0);
  bunting(b, cx + HALF - 0.4, cz - 0.6, cx + 5, cz + DEEP - 0.6, 3.1, 1);
  bunting(b, cx - HALF + 0.4, cz + 4.5, cx + HALF - 0.4, cz + 4.5, 3.4, 2);
  // Spots activities use: an open patch for the toy train and one for the ice sculptor.
  w.places.train = { x: cx, z: cz + 9.2, rx: 2.6, rz: 1.4 };
  w.places.sculpt = { x: cx + fs * 4.6, z: cz + 1.4, rx: 1, rz: 1 };
  return { houses };
}
