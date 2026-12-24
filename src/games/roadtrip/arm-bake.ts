// The arm's mesh (hand3d-mesh.ts buildArmGeometry) baked once at build time, so a visit
// downloads it instead of sculpting it again (about 0.4 s on a fast laptop, far more on a phone).
//
// vite.config.ts (armBake) runs buildArmGeometry in Node and packs the result with packGeometry
// below, gzipped; the page fetches it and unpacks it here. The mesh is quantized, to well under
// what the eye can see (TOLERANCE below; compareGeometry measures it):
//   position     a step of STEP metres on every axis (0.04 mm, so at most 0.02 mm off), delta-coded along the vertices;
//   normal       octahedral, NORMAL_BITS per axis, delta-coded;
//   skinWeight   8 bits, summing to exactly 1 (the fourth is what the other three leave);
//   other floats 7 to 12 bits across their own range (ATTR_BITS), exact at both ends and in the middle (0 of -1..1);
//   integers     (skin indices, triangle indices) exactly: triangle corners as differences from the first corner.
// Everything is split into byte planes (all low bytes, then all high bytes), which gzip likes.
//
// The file name is in import.meta.env.VITE_ARM_BAKE (set by the plugin). With no plugin (another
// Vite config), or when anything fails, Hand3D builds the mesh itself as before.
import * as THREE from 'three';

/** Position step (m) on every axis: at most half of it off. */
const STEP = 4e-5;
/** Skin weights are whole numbers of 1/WEIGHT_ONE (8 bits). */
const WEIGHT_ONE = 255;
/** Bits per axis of the octahedral normal. */
const NORMAL_BITS = 9;
/** Attributes whose quantized values are delta-coded along the vertices (measured: none of these gain from it). */
const ATTR_DELTA = new Set<string>([]);
/** Bits per component of the other float attributes (default 16): what the shader does with each is smooth masks and crease distances, no finer than this. */
const ATTR_BITS: Record<string, number | number[]> = { aAO: 7, aMat: [9, 7], aSkin: [12, 8, 7, 7] };
/** What the bake may differ from the sculpted mesh by (checked by tests; compareGeometry reports the actual numbers). */
export const TOLERANCE = { position: 2.5e-5, normalDeg: 0.4, attr: 0.005 };

type Head = {
  v: 2;
  nv: number;
  /** Position: lowest value per axis. */
  pmin: number[];
  attrs: { name: string; item: number; kind: string; normalized: boolean; ctor: string; nb: number[]; delta?: boolean; bits?: number[]; min?: number[]; max?: number[] }[];
  index: { ctor: string; len: number; nb: number[] } | null;
  groups: { start: number; count: number; materialIndex?: number }[];
  userData: Record<string, unknown>;
};

const MAGIC = 0x324d5241; // 'ARM2'
const CTORS = { Float32Array, Uint16Array, Uint32Array, Uint8Array } as const;
type Ctor = keyof typeof CTORS;
const zz = (d: number) => (d << 1) ^ (d >> 31);
const unzz = (z: number) => (z >>> 1) ^ -(z & 1);
const bytesFor = (max: number) => (max < 256 ? 1 : max < 65536 ? 2 : max < 16777216 ? 3 : 4);

// ---- Writing ----
class Out {
  chunks: Uint8Array[] = [];
  /** n values as nb byte planes (all first bytes, then all second bytes...); returns nb. */
  planes(v: ArrayLike<number>): number {
    let mx = 0;
    for (let i = 0; i < v.length; i++) if (v[i] > mx) mx = v[i];
    const nb = bytesFor(mx), n = v.length;
    const o = new Uint8Array(n * nb);
    for (let b = 0; b < nb; b++) for (let i = 0; i < n; i++) o[b * n + i] = (v[i] / 2 ** (8 * b)) & 255;
    this.chunks.push(o);
    return nb;
  }
}

/** The unit vector at grid point (a, b) of an octahedral map with L steps per axis. */
function fromOct(a: number, b: number, L: number): [number, number, number] {
  let x = (a / L) * 2 - 1, y = (b / L) * 2 - 1;
  const z = 1 - Math.abs(x) - Math.abs(y);
  if (z < 0) {
    const ox = x;
    x = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1);
    y = (1 - Math.abs(ox)) * (y >= 0 ? 1 : -1);
  }
  const l = 1 / (Math.hypot(x, y, z) || 1);
  return [x * l, y * l, z * l];
}
/** The grid point nearest a unit vector (the best of the four around it). */
function toOct(nx: number, ny: number, nz: number, L: number): [number, number] {
  const s = Math.abs(nx) + Math.abs(ny) + Math.abs(nz);
  let x = nx / s, y = ny / s;
  if (nz < 0) {
    const ox = x;
    x = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1);
    y = (1 - Math.abs(ox)) * (y >= 0 ? 1 : -1);
  }
  const fx = (x * 0.5 + 0.5) * L, fy = (y * 0.5 + 0.5) * L;
  let best: [number, number] = [Math.round(fx), Math.round(fy)], bd = -2;
  for (const a of [Math.floor(fx), Math.ceil(fx)])
    for (const b of [Math.floor(fy), Math.ceil(fy)]) {
      const d = fromOct(a, b, L);
      const dot = d[0] * nx + d[1] * ny + d[2] * nz;
      if (dot > bd) (bd = dot), (best = [a, b]);
    }
  return best;
}

/** The geometry as one uncompressed buffer (the plugin gzips it). */
export function packGeometry(geo: THREE.BufferGeometry): Uint8Array {
  const out = new Out();
  const nv = geo.attributes.position.count;
  const head: Head = { v: 2, nv, pmin: [0, 0, 0], attrs: [], index: null, groups: geo.groups.map((g) => ({ ...g })), userData: geo.userData };
  const delta = (q: ArrayLike<number>) => {
    const r = new Uint32Array(q.length);
    for (let i = 0, p = 0; i < q.length; i++) (r[i] = zz(q[i] - p) >>> 0), (p = q[i]);
    return r;
  };
  for (const [name, a] of Object.entries(geo.attributes) as [string, THREE.BufferAttribute][]) {
    const arr = a.array as Float32Array, it = a.itemSize, ctor = arr.constructor.name as Ctor;
    if (!(ctor in CTORS)) throw new Error('arm-bake: unsupported array type ' + ctor);
    const h: Head['attrs'][number] = { name, item: it, kind: 'q', normalized: a.normalized, ctor, nb: [] };
    const col = (c: number) => Float64Array.from({ length: nv }, (_, i) => arr[i * it + c]);
    if (ctor !== 'Float32Array') {
      h.kind = 'int';
      for (let c = 0; c < it; c++) h.nb.push(out.planes(col(c)));
    } else if (name === 'position') {
      h.kind = 'pos';
      for (let c = 0; c < 3; c++) {
        const v = col(c);
        const mn = v.reduce((m, x) => Math.min(m, x), Infinity);
        head.pmin[c] = mn;
        h.nb.push(out.planes(delta(v.map((x) => Math.round((x - mn) / STEP)))));
      }
    } else if (name === 'normal') {
      h.kind = 'oct';
      h.bits = [NORMAL_BITS];
      const L = (1 << NORMAL_BITS) - 1, A = new Int32Array(nv), B = new Int32Array(nv);
      for (let i = 0; i < nv; i++) [A[i], B[i]] = toOct(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2], L);
      h.nb.push(out.planes(delta(A)), out.planes(delta(B)));
    } else if (name === 'skinWeight' && it === 4) {
      // whole numbers of 1/WEIGHT_ONE summing to WEIGHT_ONE (largest remainders); the fourth isn't stored.
      h.kind = 'wgt';
      const Q = [0, 1, 2].map(() => new Uint16Array(nv));
      for (let i = 0; i < nv; i++) {
        const w = [0, 1, 2, 3].map((c) => arr[i * 4 + c] * WEIGHT_ONE);
        const fl = w.map(Math.floor);
        let rest = WEIGHT_ONE - fl.reduce((s, x) => s + x, 0);
        const order = [0, 1, 2, 3].sort((p, q) => w[q] - fl[q] - (w[p] - fl[p]));
        for (const c of order) if (rest > 0) (fl[c]++, rest--);
        for (let c = 0; c < 3; c++) Q[c][i] = fl[c];
      }
      for (const q of Q) h.nb.push(out.planes(q));
    } else {
      // Across its own range, 8 or 16 bits; the levels are even in number of steps so a middle value (0 of -1..1) is exact.
      const bs = ATTR_BITS[name];
      h.bits = []; h.min = []; h.max = [];
      if (ATTR_DELTA.has(name)) h.delta = true;
      for (let c = 0; c < it; c++) {
        const v = col(c);
        const mn = v.reduce((m, x) => Math.min(m, x), Infinity), mx = v.reduce((m, x) => Math.max(m, x), -Infinity);
        const bits = (Array.isArray(bs) ? bs[c] : bs) ?? 16;
        const levels = 2 ** bits - 2;
        h.bits.push(bits); h.min.push(mn); h.max.push(mx);
        const q = v.map((x) => (mx > mn ? Math.round(((x - mn) / (mx - mn)) * levels) : 0));
        h.nb.push(out.planes(ATTR_DELTA.has(name) ? delta(q) : q));
      }
    }
    head.attrs.push(h);
  }
  if (geo.index) {
    const ix = geo.index.array as Uint16Array | Uint32Array, n = ix.length;
    // Each triangle: its first corner against the last triangle's, the other two against its own first (one stream: gzip does best that way).
    const d = new Uint32Array(n);
    for (let t = 0, p = 0; t < n / 3; t++) {
      d[t * 3] = zz(ix[t * 3] - p) >>> 0;
      p = ix[t * 3];
      d[t * 3 + 1] = zz(ix[t * 3 + 1] - p) >>> 0;
      d[t * 3 + 2] = zz(ix[t * 3 + 2] - p) >>> 0;
    }
    head.index = { ctor: ix.constructor.name, len: n, nb: [out.planes(d)] };
  }
  const hb = new TextEncoder().encode(JSON.stringify(head));
  const hl = (hb.length + 3) & ~3;
  const total = 8 + hl + out.chunks.reduce((s, c) => s + c.length, 0);
  const buf = new Uint8Array(total);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, hb.length, true);
  buf.set(hb, 8);
  let o = 8 + hl;
  for (const c of out.chunks) (buf.set(c, o), (o += c.length));
  return buf;
}

// ---- Reading ----
/** Back to a geometry, or throws if the buffer isn't a whole, matching bake. */
export function unpackGeometry(buf: Uint8Array): THREE.BufferGeometry {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.length < 8 || dv.getUint32(0, true) !== MAGIC) throw new Error('arm-bake: not a bake');
  const hlen = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(buf.subarray(8, 8 + hlen))) as Head;
  if (head.v !== 2) throw new Error('arm-bake: unknown version');
  let o = 8 + ((hlen + 3) & ~3);
  const nv = head.nv;
  /** n values from nb byte planes. */
  const take = (n: number, nb: number) => {
    if (o + n * nb > buf.length) throw new Error('arm-bake: truncated');
    const r = new Uint32Array(n);
    for (let b = 0; b < nb; b++) {
      const sh = 8 * b, base = o + b * n;
      for (let i = 0; i < n; i++) r[i] += buf[base + i] * 2 ** sh;
    }
    o += n * nb;
    return r;
  };
  /** take, then undo the zigzag delta (in place). */
  const takeDelta = (n: number, nb: number) => {
    const r = take(n, nb);
    for (let i = 0, p = 0; i < n; i++) r[i] = p = (p + unzz(r[i])) | 0;
    return r;
  };
  const geo = new THREE.BufferGeometry();
  for (const h of head.attrs) {
    const it = h.item;
    const arr = new CTORS[h.ctor as Ctor](nv * it);
    if (h.kind === 'int') {
      for (let c = 0; c < it; c++) {
        const q = take(nv, h.nb[c]);
        for (let i = 0; i < nv; i++) arr[i * it + c] = q[i];
      }
    } else if (h.kind === 'pos') {
      for (let c = 0; c < 3; c++) {
        const q = takeDelta(nv, h.nb[c]);
        for (let i = 0; i < nv; i++) arr[i * 3 + c] = head.pmin[c] + q[i] * STEP;
      }
    } else if (h.kind === 'oct') {
      const L = (1 << h.bits![0]) - 1;
      const A = takeDelta(nv, h.nb[0]), B = takeDelta(nv, h.nb[1]);
      for (let i = 0; i < nv; i++) {
        const n = fromOct(A[i], B[i], L);
        arr[i * 3] = n[0];
        arr[i * 3 + 1] = n[1];
        arr[i * 3 + 2] = n[2];
      }
    } else if (h.kind === 'wgt') {
      const Q = [0, 1, 2].map((c) => take(nv, h.nb[c]));
      for (let i = 0; i < nv; i++) {
        const a = Q[0][i], b = Q[1][i], c = Q[2][i];
        arr[i * 4] = a / WEIGHT_ONE;
        arr[i * 4 + 1] = b / WEIGHT_ONE;
        arr[i * 4 + 2] = c / WEIGHT_ONE;
        arr[i * 4 + 3] = (WEIGHT_ONE - a - b - c) / WEIGHT_ONE;
      }
    } else {
      for (let c = 0; c < it; c++) {
        const q = h.delta ? takeDelta(nv, h.nb[c]) : take(nv, h.nb[c]);
        const mn = h.min![c], k = (h.max![c] - mn) / (2 ** h.bits![c] - 2);
        for (let i = 0; i < nv; i++) arr[i * it + c] = mn + q[i] * k;
      }
    }
    geo.setAttribute(h.name, new THREE.BufferAttribute(arr, it, h.normalized));
  }
  if (head.index) {
    const n = head.index.len, T = n / 3;
    const d = take(n, head.index.nb[0]);
    const ix = new CTORS[head.index.ctor as Ctor](n);
    for (let t = 0, p = 0; t < T; t++) {
      p = (p + unzz(d[t * 3])) | 0;
      ix[t * 3] = p;
      ix[t * 3 + 1] = p + unzz(d[t * 3 + 1]);
      ix[t * 3 + 2] = p + unzz(d[t * 3 + 2]);
    }
    geo.setIndex(new THREE.BufferAttribute(ix, 1));
  }
  if (o !== buf.length) throw new Error('arm-bake: wrong length');
  for (const g of head.groups) geo.addGroup(g.start, g.count, g.materialIndex);
  geo.userData = head.userData;
  return geo;
}

/** Fetch and unpack the baked arm; null when there is none or anything fails (build it instead). */
export async function loadBakedArm(long = false): Promise<THREE.BufferGeometry | null> {
  const name = (long ? import.meta.env.VITE_SLEEVE_BAKE : import.meta.env.VITE_ARM_BAKE) as string | undefined;
  if (!name || typeof DecompressionStream === 'undefined') return null;
  try {
    const res = await fetch(import.meta.env.BASE_URL + name);
    if (!res.ok || !res.body) return null;
    const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
    const buf = new Uint8Array(await new Response(stream).arrayBuffer());
    return unpackGeometry(buf);
  } catch (e) {
    console.warn('arm-bake: building the arm instead', e);
    return null;
  }
}

/** How far a bake is from the geometry it came from: the largest error of each attribute (positions in m, normals in degrees), and what's out of TOLERANCE or not the same shape. */
export function compareGeometry(baked: THREE.BufferGeometry, fresh: THREE.BufferGeometry) {
  const diffs: string[] = [];
  const maxErr: Record<string, number> = {};
  const ka = Object.keys(baked.attributes), kb = Object.keys(fresh.attributes);
  if (ka.join() !== kb.join()) diffs.push(`attributes: ${ka} vs ${kb}`);
  for (const k of kb) {
    const x = baked.attributes[k] as THREE.BufferAttribute | undefined, y = fresh.attributes[k] as THREE.BufferAttribute;
    if (!x) continue;
    if (x.itemSize !== y.itemSize || x.normalized !== y.normalized || x.count !== y.count || x.array.constructor !== y.array.constructor) {
      diffs.push(k + ': type or size');
      continue;
    }
    let m = 0;
    if (k === 'normal') {
      for (let i = 0; i < x.count; i++) {
        const d = x.getX(i) * y.getX(i) + x.getY(i) * y.getY(i) + x.getZ(i) * y.getZ(i);
        m = Math.max(m, (Math.acos(Math.min(1, d)) * 180) / Math.PI);
      }
      if (m > TOLERANCE.normalDeg) diffs.push(`normal: ${m.toFixed(3)} degrees off`);
    } else {
      const ax = x.array, ay = y.array;
      for (let i = 0; i < ax.length; i++) m = Math.max(m, Math.abs(ax[i] - ay[i]));
      const tol = k === 'position' ? TOLERANCE.position : y.array instanceof Float32Array ? TOLERANCE.attr : 0;
      if (m > tol) diffs.push(`${k}: ${m} off`);
    }
    maxErr[k] = m;
  }
  const ix = baked.index?.array, iy = fresh.index?.array;
  if (!ix || !iy || ix.length !== iy.length) diffs.push('index: missing or length');
  else if (ix.some((v, i) => v !== iy[i])) diffs.push('index: differs');
  if (JSON.stringify(baked.groups) !== JSON.stringify(fresh.groups)) diffs.push('groups');
  if (JSON.stringify(baked.userData) !== JSON.stringify(fresh.userData)) diffs.push('userData');
  return { diffs, maxErr };
}
