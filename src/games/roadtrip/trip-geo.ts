// Building a special trip's world out of a few big meshes (trip-mat.ts paints them). `Solid` gathers
// everything that can be touched: rock, walls, houses, crystals, posts. `Glow` gathers everything that
// shines out: halos, sparks, shafts, pools of light. A lamp is not a light in the renderer's sense: `bake`
// works out what each corner of the solid gets from the lamps round it, once, as the piece is built.
import * as THREE from 'three';

export type V3 = readonly [number, number, number];
/** A lamp's light: where (in the piece's own coordinates), its colour (linear), and how far it reaches. */
export interface Lamp {
  x: number;
  y: number;
  z: number;
  c: THREE.Color;
  r: number;
}

/** A growing typed array (a plain array of numbers costs several times its size, and a hall is a lot of them). */
class Grow<T extends Float32Array | Uint8Array | Int8Array | Uint32Array> {
  n = 0;
  constructor(public a: T, private make: (n: number) => T) {}
  room(k: number): number {
    const at = this.n;
    if (at + k > this.a.length) {
      const b = this.make(Math.max(this.a.length * 2, at + k));
      b.set(this.a);
      this.a = b;
    }
    this.n = at + k;
    return at;
  }
  done(): T {
    return this.a.slice(0, this.n) as T;
  }
}
const f32 = (n: number) => new Float32Array(n);
const u8 = (n: number) => new Uint8Array(n);
const i8 = (n: number) => new Int8Array(n);
const u32 = (n: number) => new Uint32Array(n);
const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

export class Solid {
  private pos = new Grow(f32(6000), f32);
  private nor = new Grow(i8(8000), i8);
  private col = new Grow(u8(8000), u8);
  private lit = new Grow(u8(8000), u8);
  private face = new Grow(f32(8000), f32);
  private idx = new Grow(u32(9000), u32);
  /** How many vertices so far. */
  get count(): number {
    return this.pos.n / 3;
  }

  /** One corner. `em` 0..1: how much it shines by itself; `u v w h`: where on a built face it is, metres (w 0: rock). */
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: THREE.Color, em = 0, u = 0, v = 0, w = 0, h = 0): number {
    const k = this.pos.n / 3;
    let o = this.pos.room(3);
    this.pos.a[o] = x;
    this.pos.a[o + 1] = y;
    this.pos.a[o + 2] = z;
    o = this.nor.room(4);
    const l = 127 / (Math.hypot(nx, ny, nz) || 1);
    this.nor.a[o] = nx * l;
    this.nor.a[o + 1] = ny * l;
    this.nor.a[o + 2] = nz * l;
    o = this.col.room(4);
    this.col.a[o] = byte(Math.sqrt(c.r));
    this.col.a[o + 1] = byte(Math.sqrt(c.g));
    this.col.a[o + 2] = byte(Math.sqrt(c.b));
    this.col.a[o + 3] = byte(em);
    this.lit.room(4);
    o = this.face.room(4);
    this.face.a[o] = u;
    this.face.a[o + 1] = v;
    this.face.a[o + 2] = w;
    this.face.a[o + 3] = h;
    return k;
  }
  tri(a: number, b: number, c: number): void {
    const o = this.idx.room(3);
    this.idx.a[o] = a;
    this.idx.a[o + 1] = b;
    this.idx.a[o + 2] = c;
  }
  /** A flat four-cornered face (a, b, c, d in order round it), inked round its edge unless `plain`. */
  quad(a: V3, b: V3, c: V3, d: V3, col: THREE.Color, em = 0, plain = false): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const w = plain ? 0 : Math.hypot(ux, uy, uz) || 1e-3;
    const h = plain ? 0 : Math.hypot(vx, vy, vz) || 1e-3;
    const i = this.vert(a[0], a[1], a[2], nx, ny, nz, col, em, 0, 0, w, h);
    this.vert(b[0], b[1], b[2], nx, ny, nz, col, em, w, 0, w, h);
    this.vert(c[0], c[1], c[2], nx, ny, nz, col, em, w, h, w, h);
    this.vert(d[0], d[1], d[2], nx, ny, nz, col, em, 0, h, w, h);
    this.tri(i, i + 1, i + 2);
    this.tri(i, i + 2, i + 3);
  }
  /** A flat three-cornered face of something built (a gable's end), without an ink line round it. */
  face3(a: V3, b: V3, c: V3, col: THREE.Color): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const i = this.count;
    for (const p of [a, b, c]) this.vert(p[0], p[1], p[2], nx, ny, nz, col, 0, 500, 500, 1000, 1000);
    this.tri(i, i + 1, i + 2);
  }
  /**
   * A box standing on (x, y, z): `w` along its own x, `h` up, `l` along its own z, turned `yaw` (its x axis
   * is (cos yaw, sin yaw) in x, z). No bottom. `top` may be another colour; `taper` draws the top in.
   */
  box(x: number, y: number, z: number, w: number, h: number, l: number, yaw: number, col: THREE.Color, top = col, taper = 1, em = 0): void {
    const cx = Math.cos(yaw), sx = Math.sin(yaw);
    const at = (a: number, b: number, up: number): V3 => {
      const k = up ? taper : 1;
      const p = a * w * 0.5 * k, q = b * l * 0.5 * k;
      return [x + p * cx - q * sx, y + up * h, z + p * sx + q * cx];
    };
    const c: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) {
      const [a0, b0] = c[(i + 1) % 4];
      const [a1, b1] = c[i];
      this.quad(at(a0, b0, 0), at(a1, b1, 0), at(a1, b1, 1), at(a0, b0, 1), col, em);
    }
    this.quad(at(-1, 1, 1), at(1, 1, 1), at(1, -1, 1), at(-1, -1, 1), top, em);
  }
  /** A straight round bar from a to b (a rope, a pole, a beam), `n` sides. */
  bar(a: V3, b: V3, r: number, col: THREE.Color, n = 4, r1 = r, em = 0): void {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const L = Math.hypot(dx, dy, dz) || 1;
    const up = Math.abs(dy) / L > 0.9;
    // Two directions across it.
    let px = up ? 1 : -dz, py = 0, pz = up ? 0 : dx;
    const pl = Math.hypot(px, pz) || 1;
    px /= pl; pz /= pl;
    const qx = (dy * pz - dz * py) / L, qy = (dz * px - dx * pz) / L, qz = (dx * py - dy * px) / L;
    const base = this.count;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      const c = Math.cos(t), s = Math.sin(t);
      const nx = px * c + qx * s, ny = py * c + qy * s, nz = pz * c + qz * s;
      this.vert(a[0] + nx * r, a[1] + ny * r, a[2] + nz * r, nx, ny, nz, col, em);
      this.vert(b[0] + nx * r1, b[1] + ny * r1, b[2] + nz * r1, nx, ny, nz, col, em);
    }
    for (let i = 0; i < n; i++) {
      const p = base + i * 2, q = base + ((i + 1) % n) * 2;
      this.tri(p, q, q + 1);
      this.tri(p, q + 1, p + 1);
    }
  }
  /**
   * A turned shape standing (or hanging) at (x, z): `prof` is [radius, height] from one end to the other.
   * `wob(i, a)` pushes ring i out at angle a (times its radius), `lean` shifts the far end.
   */
  lathe(x: number, y: number, z: number, prof: readonly (readonly [number, number])[], sides: number, col: THREE.Color | ((t: number) => THREE.Color), em: number | ((t: number) => number) = 0, wob?: (i: number, a: number) => number, leanX = 0, leanZ = 0): void {
    const n = prof.length;
    const base = this.count;
    const y0 = prof[0][1], H = prof[n - 1][1] - y0 || 1;
    for (let i = 0; i < n; i++) {
      const [r, h] = prof[i];
      const p = prof[Math.max(0, i - 1)], q = prof[Math.min(n - 1, i + 1)];
      const dr = q[0] - p[0], dh = q[1] - p[1];
      const t = (h - y0) / H;
      const c = typeof col === 'function' ? col(i / (n - 1)) : col;
      const e = typeof em === 'function' ? em(i / (n - 1)) : em;
      const up = Math.sign(dh || 1);
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const rr = r * (wob ? wob(i, a) : 1);
        this.vert(x + ca * rr + leanX * t, y + h, z + sa * rr + leanZ * t, ca * Math.abs(dh) , -dr * up, sa * Math.abs(dh), c, e);
      }
    }
    for (let i = 0; i + 1 < n; i++)
      for (let k = 0; k < sides; k++) {
        const a = base + i * sides + k, b = base + i * sides + ((k + 1) % sides);
        this.tri(a, a + sides, b + sides);
        this.tri(a, b + sides, b);
      }
  }

  /** The lamps' light on every corner from `from` on: brighter nearer, and on what faces them (`wrap` 0..1: how much reaches what doesn't). */
  bake(lamps: readonly Lamp[], from = 0, wrap = 0.35): void {
    if (!lamps.length) return;
    const P = this.pos.a, N = this.nor.a, L = this.lit.a;
    const n = this.count;
    for (let i = from; i < n; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      let r = 0, g = 0, b = 0;
      for (const m of lamps) {
        const dx = m.x - x;
        if (dx > m.r || dx < -m.r) continue;
        const dz = m.z - z;
        if (dz > m.r || dz < -m.r) continue;
        const dy = m.y - y;
        const d2 = dx * dx + dy * dy + dz * dz;
        const R2 = m.r * m.r;
        if (d2 >= R2) continue;
        const q = 1 - d2 / R2;
        const dl = Math.sqrt(d2) + 0.02;
        const f = (dx * N[i * 4] + dy * N[i * 4 + 1] + dz * N[i * 4 + 2]) / (127 * dl);
        const k = q * q * (wrap + (1 - wrap) * Math.max(0, f));
        r += m.c.r * k;
        g += m.c.g * k;
        b += m.c.b * k;
      }
      if (r + g + b < 0.002) continue;
      L[i * 4] = byte(Math.sqrt(r / 2));
      L[i * 4 + 1] = byte(Math.sqrt(g / 2));
      L[i * 4 + 2] = byte(Math.sqrt(b / 2));
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.done(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.done(), 4, true));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col.done(), 4, true));
    g.setAttribute('aLit', new THREE.BufferAttribute(this.lit.done(), 4, true));
    g.setAttribute('aFace', new THREE.BufferAttribute(this.face.done(), 4));
    const ix = this.idx.done();
    g.setIndex(new THREE.BufferAttribute(this.count < 65536 ? Uint16Array.from(ix) : ix, 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** Kinds of glow (trip-mat.ts GLOW): a halo, a spark, a shaft of light, a pool of it lying on something. */
export const HALO = 0;
export const SPARK = 1;
export const SHAFT = 2;
export const POOL = 3;
/** A pale fish seen from above, going round (its wander is the circle's size), lying on the water. */
export const FISH = 4;

export class Glow {
  private pos = new Grow(f32(1200), f32);
  private col = new Grow(u8(1600), u8);
  private tag = new Grow(f32(1600), f32);
  private move = new Grow(f32(1600), f32);
  private idx = new Grow(u32(1200), u32);
  get count(): number {
    return this.pos.n / 3;
  }
  private corner(x: number, y: number, z: number, c: THREE.Color, a: number, u: number, v: number, size: number, kind: number, ph: number, sp: number, amp: number, fl: number): void {
    let o = this.pos.room(3);
    this.pos.a[o] = x;
    this.pos.a[o + 1] = y;
    this.pos.a[o + 2] = z;
    o = this.col.room(4);
    this.col.a[o] = byte(Math.sqrt(c.r));
    this.col.a[o + 1] = byte(Math.sqrt(c.g));
    this.col.a[o + 2] = byte(Math.sqrt(c.b));
    this.col.a[o + 3] = byte(a);
    o = this.tag.room(4);
    this.tag.a[o] = u;
    this.tag.a[o + 1] = v;
    this.tag.a[o + 2] = size;
    this.tag.a[o + 3] = kind;
    o = this.move.room(4);
    this.move.a[o] = ph;
    this.move.a[o + 1] = sp;
    this.move.a[o + 2] = amp;
    this.move.a[o + 3] = fl;
  }
  private two(): void {
    const k = this.count - 4;
    const o = this.idx.room(6);
    this.idx.a.set([k, k + 1, k + 2, k, k + 2, k + 3], o);
  }
  /** A round light facing us: a halo of radius `r` (m), or a spark. It may wander `amp` metres and flicker. */
  dot(x: number, y: number, z: number, r: number, c: THREE.Color, a: number, kind = HALO, ph = 0, sp = 0, amp = 0, fl = 0): void {
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.corner(x, y, z, c, a, u, v, r, kind, ph, sp, amp, fl);
    this.two();
  }
  /** A pool of light lying at (x, y, z), `rx` by `rz`, its long way along `yaw`. */
  pool(x: number, y: number, z: number, rx: number, rz: number, yaw: number, c: THREE.Color, a: number): void {
    const cx = Math.cos(yaw), sx = Math.sin(yaw);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.corner(x + u * rx * cx - v * rz * sx, y, z + u * rx * sx + v * rz * cx, c, a, u, v, 0, POOL, 0, 0, 0, 0);
    this.two();
  }
  /** A shaft of light from a hole at `a` (half-width `ra`) down to `b` (half-width `rb`): two sheets crossed. */
  shaft(a: V3, b: V3, ra: number, rb: number, c: THREE.Color, s: number): void {
    for (const [px, pz] of [[1, 0], [0, 1], [0.7, 0.7]]) {
      this.corner(b[0] - px * rb, b[1], b[2] - pz * rb, c, s, -1, -1, 0, SHAFT, 0, 0, 0, 0);
      this.corner(b[0] + px * rb, b[1], b[2] + pz * rb, c, s, 1, -1, 0, SHAFT, 0, 0, 0, 0);
      this.corner(a[0] + px * ra, a[1], a[2] + pz * ra, c, s, 1, 1, 0, SHAFT, 0, 0, 0, 0);
      this.corner(a[0] - px * ra, a[1], a[2] - pz * ra, c, s, -1, 1, 0, SHAFT, 0, 0, 0, 0);
      this.two();
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.done(), 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col.done(), 4, true));
    g.setAttribute('aTag', new THREE.BufferAttribute(this.tag.done(), 4));
    g.setAttribute('aMove', new THREE.BufferAttribute(this.move.done(), 4));
    const ix = this.idx.done();
    g.setIndex(new THREE.BufferAttribute(this.count < 65536 ? Uint16Array.from(ix) : ix, 1));
    g.computeBoundingSphere();
    if (g.boundingSphere) g.boundingSphere.radius += 12;
    return g;
  }
}
