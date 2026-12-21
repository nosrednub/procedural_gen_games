// The arm's mesh (hand3d-mesh.ts buildArmGeometry) baked once at build time, so a visit
// downloads it instead of sculpting it again (about 0.4 s on a fast laptop, far more on a phone).
//
// vite.config.ts (armBake) runs buildArmGeometry in Node and packs the result with packGeometry
// below, gzipped; the page fetches it and unpacks it here. The arrays come back bit for bit:
// nothing is quantized. To make them compress, each array is split by component (all x, then
// all y...), the position, normal and index arrays are delta-coded on their bit patterns, and
// every array's bytes are transposed (all first bytes, then all second bytes...).
//
// The file name is in import.meta.env.VITE_ARM_BAKE (set by the plugin). With no plugin (another
// Vite config), or when anything fails, Hand3D builds the mesh itself as before.
import * as THREE from 'three';

type Kind = 'f32' | 'u16' | 'u32';
interface ArrayHead {
  kind: Kind;
  len: number;
  /** Components per item (split apart before packing). */
  item: number;
  /** Delta-coded on the bit patterns (32-bit only). */
  delta: boolean;
}
interface Head {
  v: 1;
  nv: number;
  attrs: (ArrayHead & { name: string; normalized: boolean })[];
  index: ArrayHead | null;
  groups: { start: number; count: number; materialIndex?: number }[];
  userData: Record<string, unknown>;
}

const MAGIC = 0x314d5241; // 'ARM1'
const DELTA = new Set(['position', 'normal']);
const ARR = { f32: Float32Array, u16: Uint16Array, u32: Uint32Array } as const;

function kindOf(a: ArrayLike<number>): Kind {
  if (a instanceof Float32Array) return 'f32';
  if (a instanceof Uint16Array) return 'u16';
  if (a instanceof Uint32Array) return 'u32';
  throw new Error('arm-bake: unsupported array type');
}

/** One array to bytes: components split, optionally delta-coded, bytes transposed. */
function encode(src: Float32Array | Uint16Array | Uint32Array, h: ArrayHead): Uint8Array {
  const w = src.BYTES_PER_ELEMENT;
  const n = src.length / h.item;
  const raw = new Uint8Array(src.buffer, src.byteOffset, src.byteLength);
  // Split by component (as raw bytes, so floats keep their exact bits).
  const split = new Uint8Array(src.byteLength);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < h.item; c++) {
      const s = (i * h.item + c) * w, d = (c * n + i) * w;
      for (let b = 0; b < w; b++) split[d + b] = raw[s + b];
    }
  if (h.delta) {
    const u = new Uint32Array(split.buffer);
    for (let i = u.length - 1; i > 0; i--) u[i] = (u[i] - u[i - 1]) >>> 0;
  }
  const out = new Uint8Array(split.length);
  const m = src.length;
  for (let i = 0; i < m; i++) for (let b = 0; b < w; b++) out[b * m + i] = split[i * w + b];
  return out;
}

/** encode undone in one pass: each value gathered from its byte planes, un-deltaed, put back in its item. */
function decode(bytes: Uint8Array, h: ArrayHead): Float32Array | Uint16Array | Uint32Array {
  const m = h.len, it = h.item, n = m / it;
  if (h.kind === 'u16') {
    const out = new Uint16Array(m);
    for (let c = 0, j = 0; c < it; c++) for (let i = 0; i < n; i++, j++) out[i * it + c] = bytes[j] | (bytes[m + j] << 8);
    return out;
  }
  const out = new Uint32Array(m);
  const m2 = 2 * m, m3 = 3 * m;
  let prev = 0;
  for (let c = 0, j = 0; c < it; c++)
    for (let i = 0; i < n; i++, j++) {
      let v = (bytes[j] | (bytes[m + j] << 8) | (bytes[m2 + j] << 16) | (bytes[m3 + j] << 24)) >>> 0;
      if (h.delta) v = prev = (v + prev) >>> 0;
      out[i * it + c] = v;
    }
  return h.kind === 'f32' ? new Float32Array(out.buffer) : out;
}

/** The geometry as one uncompressed buffer (the plugin gzips it). */
export function packGeometry(geo: THREE.BufferGeometry): Uint8Array {
  const chunks: Uint8Array[] = [];
  const attrs: Head['attrs'] = [];
  for (const [name, a] of Object.entries(geo.attributes)) {
    const arr = (a as THREE.BufferAttribute).array as Float32Array | Uint16Array | Uint32Array;
    const kind = kindOf(arr);
    const h = { kind, len: arr.length, item: a.itemSize, delta: DELTA.has(name) && kind !== 'u16' };
    attrs.push({ name, normalized: a.normalized, ...h });
    chunks.push(encode(arr, h));
  }
  let index: ArrayHead | null = null;
  if (geo.index) {
    const arr = geo.index.array as Uint16Array | Uint32Array;
    const kind = kindOf(arr);
    index = { kind, len: arr.length, item: 1, delta: kind === 'u32' };
    chunks.push(encode(arr, index));
  }
  const nv = geo.attributes.position.count;
  const head: Head = { v: 1, nv, attrs, index, groups: geo.groups.map((g) => ({ ...g })), userData: geo.userData };
  const hb = new TextEncoder().encode(JSON.stringify(head));
  const hl = (hb.length + 3) & ~3;
  let total = 8 + hl;
  for (const c of chunks) total += (c.length + 3) & ~3;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, hb.length, true);
  out.set(hb, 8);
  let o = 8 + hl;
  for (const c of chunks) {
    out.set(c, o);
    o += (c.length + 3) & ~3;
  }
  return out;
}

/** Back to a geometry, or throws if the buffer isn't a whole, matching bake. */
export function unpackGeometry(buf: Uint8Array): THREE.BufferGeometry {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.length < 8 || dv.getUint32(0, true) !== MAGIC) throw new Error('arm-bake: not a bake');
  const hlen = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(buf.subarray(8, 8 + hlen))) as Head;
  if (head.v !== 1) throw new Error('arm-bake: unknown version');
  let o = 8 + ((hlen + 3) & ~3);
  const take = (h: ArrayHead) => {
    const size = h.len * ARR[h.kind].BYTES_PER_ELEMENT;
    if (o + size > buf.length) throw new Error('arm-bake: truncated');
    const a = decode(buf.subarray(o, o + size), h);
    o += (size + 3) & ~3;
    return a;
  };
  const geo = new THREE.BufferGeometry();
  for (const h of head.attrs) {
    if (h.len !== head.nv * h.item) throw new Error('arm-bake: bad attribute ' + h.name);
    geo.setAttribute(h.name, new THREE.BufferAttribute(take(h), h.item, h.normalized));
  }
  if (head.index) geo.setIndex(new THREE.BufferAttribute(take(head.index), 1));
  if (o !== buf.length) throw new Error('arm-bake: wrong length');
  for (const g of head.groups) geo.addGroup(g.start, g.count, g.materialIndex);
  geo.userData = head.userData;
  return geo;
}

/** Fetch and unpack the baked arm; null when there is none or anything fails (build it instead). */
export async function loadBakedArm(): Promise<THREE.BufferGeometry | null> {
  const name = import.meta.env.VITE_ARM_BAKE as string | undefined;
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

/** Two geometries' arrays, index, groups and userData compared bit for bit (for testing). */
export function sameGeometry(a: THREE.BufferGeometry, b: THREE.BufferGeometry): string[] {
  const diffs: string[] = [];
  const bits = (x: ArrayLike<number> & { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }) => new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  const cmp = (what: string, x: THREE.BufferAttribute | null, y: THREE.BufferAttribute | null) => {
    if (!x || !y) return void (x !== y && diffs.push(what + ': missing'));
    const ax = x.array as Float32Array, ay = y.array as Float32Array;
    if (ax.constructor !== ay.constructor) diffs.push(`${what}: ${ax.constructor.name} vs ${ay.constructor.name}`);
    if (x.itemSize !== y.itemSize || x.normalized !== y.normalized) diffs.push(what + ': itemSize/normalized');
    const bx = bits(ax), by = bits(ay);
    if (bx.length !== by.length) return void diffs.push(`${what}: ${bx.length} vs ${by.length} bytes`);
    let bad = 0;
    for (let i = 0; i < bx.length; i++) if (bx[i] !== by[i]) bad++;
    if (bad) diffs.push(`${what}: ${bad} bytes differ`);
  };
  const ka = Object.keys(a.attributes), kb = Object.keys(b.attributes);
  if (ka.join() !== kb.join()) diffs.push(`attributes: ${ka} vs ${kb}`);
  for (const k of ka) cmp(k, a.attributes[k] as THREE.BufferAttribute, (b.attributes[k] as THREE.BufferAttribute) ?? null);
  cmp('index', a.index, b.index);
  if (JSON.stringify(a.groups) !== JSON.stringify(b.groups)) diffs.push('groups');
  if (JSON.stringify(a.userData) !== JSON.stringify(b.userData)) diffs.push('userData');
  if (JSON.stringify(a.drawRange) !== JSON.stringify(b.drawRange)) diffs.push('drawRange');
  return diffs;
}
