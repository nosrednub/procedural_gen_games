// The shell the arm's ink outline is drawn from: the arm's own vertices, far fewer triangles.
//
// The outline is the arm drawn again inside out and a line's width bigger (hand3d-mat.ts INK), so only
// its silhouette has to be right, to a fraction of a pixel. Drawing all of the sculpted mesh a second time
// for that would double the arm; instead its surface is thinned here, once, where the arm is baked
// (arm-bake.ts): edges are collapsed onto one of their ends, flattest first (quadric error), and never
// onto a new point, so the shell is only a second list of triangles over the same vertices: it bends,
// twists and ripples exactly as the arm does.

/** How far (m) the shell may stray from the sculpted surface: a tenth of a pixel or two at the arm's nearest. */
const ERR = 0.00012;
/** The longest edge (m): on the arm, and on the hand, whose joints bend within a few millimetres. */
const LONG_ARM = 0.0095;
const LONG_HAND = 0.0042;

/**
 * A thinned triangle list over the vertices of a closed mesh. `part` keeps vertices apart: an edge
 * between two different parts (the sleeve and the skin) is never collapsed.
 */
export function thinShell(P: Float32Array, N: Float32Array, index: ArrayLike<number>, part: (v: number) => number, handX: number): number[] {
  const nv = P.length / 3;
  const nt = index.length / 3;
  const T = Int32Array.from(index);
  const alive = new Uint8Array(nt).fill(1);
  const tris: number[][] = Array.from({ length: nv }, () => []);
  // Each vertex's quadric: the planes of its triangles (weighted by area, and the areas' sum).
  const Q = new Float64Array(nv * 11);
  for (let t = 0; t < nt; t++) {
    const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2];
    tris[a].push(t);
    tris[b].push(t);
    tris[c].push(t);
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z);
    if (l < 1e-14) continue;
    (x /= l), (y /= l), (z /= l);
    const d = -(x * P[a * 3] + y * P[a * 3 + 1] + z * P[a * 3 + 2]);
    const q = [x * x, x * y, x * z, x * d, y * y, y * z, y * d, z * z, z * d, d * d, 1];
    for (const v of [a, b, c]) for (let i = 0; i < 11; i++) Q[v * 11 + i] += q[i] * l;
  }
  /** Mean squared distance (m²) of vertex v's point from the planes gathered at a and b. */
  const cost = (a: number, b: number, v: number) => {
    const q = (i: number) => Q[a * 11 + i] + Q[b * 11 + i];
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const e = q(0) * x * x + 2 * q(1) * x * y + 2 * q(2) * x * z + 2 * q(3) * x + q(4) * y * y + 2 * q(5) * y * z + 2 * q(6) * y + q(7) * z * z + 2 * q(8) * z + q(9);
    return Math.max(0, e) / Math.max(1e-18, q(10));
  };
  // A heap of candidate collapses (from -> to), out of date ones skipped by their stamps.
  const stamp = new Int32Array(nv);
  type C = { k: number; from: number; to: number; s: number };
  const heap: C[] = [];
  const push = (c: C) => {
    let i = heap.push(c) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].k <= c.k) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = c;
  };
  const pop = (): C => {
    const top = heap[0];
    const c = heap.pop()!;
    const n = heap.length;
    if (n) {
      let i = 0;
      for (;;) {
        let j = i * 2 + 1;
        if (j >= n) break;
        if (j + 1 < n && heap[j + 1].k < heap[j].k) j++;
        if (heap[j].k >= c.k) break;
        heap[i] = heap[j];
        i = j;
      }
      heap[i] = c;
    }
    return top;
  };
  const E2 = ERR * ERR;
  const offer = (a: number, b: number) => {
    if (part(a) !== part(b)) return;
    const L = Math.min(P[a * 3], P[b * 3]) > handX ? LONG_HAND : LONG_ARM;
    const d2 = (P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 1] - P[b * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[b * 3 + 2]) ** 2;
    if (d2 > L * L) return;
    const ka = cost(a, b, b), kb = cost(a, b, a);
    // (A little for length: the flat parts thin evenly, not into slivers.)
    const k = Math.min(ka, kb) + d2 * 1e-6;
    if (k > E2) return;
    push(ka <= kb ? { k, from: a, to: b, s: stamp[a] + stamp[b] } : { k, from: b, to: a, s: stamp[a] + stamp[b] });
  };
  const around = (v: number) => {
    const s = new Set<number>();
    for (const t of tris[v]) if (alive[t]) for (let i = 0; i < 3; i++) if (T[t * 3 + i] !== v) s.add(T[t * 3 + i]);
    return s;
  };
  for (let v = 0; v < nv; v++) for (const u of around(v)) if (u > v) offer(v, u);
  while (heap.length) {
    const { from, to, s } = pop();
    if (stamp[from] < 0 || stamp[to] < 0 || stamp[from] + stamp[to] !== s) continue;
    // (Two neighbours in common, no more: else the surface would pinch.)
    const A = around(from), B = around(to);
    if (!A.has(to)) continue;
    let common = 0;
    for (const v of A) if (B.has(v)) common++;
    if (common !== 2) continue;
    // Every triangle that stays must still face the way the surface does there.
    let ok = true;
    const p = (v: number, i: number) => P[(v === from ? to : v) * 3 + i];
    const LM = (P[to * 3] > handX ? LONG_HAND : LONG_ARM) * 1.5;
    for (const t of tris[from]) {
      if (!alive[t]) continue;
      const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2];
      if (a === to || b === to || c === to) continue;
      const ux = p(b, 0) - p(a, 0), uy = p(b, 1) - p(a, 1), uz = p(b, 2) - p(a, 2);
      const vx = p(c, 0) - p(a, 0), vy = p(c, 1) - p(a, 1), vz = p(c, 2) - p(a, 2);
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      const l = Math.hypot(x, y, z);
      const u = Math.hypot(ux, uy, uz), w = Math.hypot(vx, vy, vz);
      if (u > LM || w > LM || l < 0.12 * u * w) {
        ok = false;
        break;
      }
      for (const v of [a, b, c]) {
        const n = v === from ? to : v;
        if (x * N[n * 3] + y * N[n * 3 + 1] + z * N[n * 3 + 2] < 0.6 * l) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
    }
    if (!ok) continue;
    for (const t of tris[from]) {
      if (!alive[t]) continue;
      const k = t * 3;
      if (T[k] === to || T[k + 1] === to || T[k + 2] === to) {
        alive[t] = 0;
        continue;
      }
      for (let i = 0; i < 3; i++) if (T[k + i] === from) T[k + i] = to;
      tris[to].push(t);
    }
    tris[to] = tris[to].filter((t) => alive[t]);
    tris[from] = [];
    for (let i = 0; i < 11; i++) Q[to * 11 + i] += Q[from * 11 + i];
    stamp[from] = -1;
    stamp[to]++;
    for (const v of around(to)) offer(to, v);
  }
  const out: number[] = [];
  for (let t = 0; t < nt; t++) if (alive[t]) out.push(T[t * 3], T[t * 3 + 1], T[t * 3 + 2]);
  return out;
}

/**
 * The normals the arm is shaded with: the surface's own, averaged with their neighbours' `passes`(v) times, so
 * a tone's edge runs down the arm in one clean line instead of following every lump of the sculpt.
 */
export function smoothNormals(N: Float32Array<ArrayBuffer>, index: ArrayLike<number>, passes: (v: number) => number, part: (v: number) => number): void {
  const nv = N.length / 3;
  const left = new Int32Array(nv);
  let most = 0;
  for (let v = 0; v < nv; v++) most = Math.max(most, (left[v] = passes(v)));
  let cur = N;
  let nxt = new Float32Array(N.length);
  const kind = new Int32Array(nv);
  for (let v = 0; v < nv; v++) kind[v] = part(v);
  for (let k = 0; k < most; k++) {
    nxt.set(cur);
    for (let t = 0; t < index.length; t += 3)
      for (let i = 0; i < 3; i++) {
        const v = index[t + i];
        if (left[v] <= k) continue;
        for (const u of [index[t + ((i + 1) % 3)], index[t + ((i + 2) % 3)]]) {
          if (kind[u] !== kind[v]) continue;
          nxt[v * 3] += cur[u * 3] * 0.25;
          nxt[v * 3 + 1] += cur[u * 3 + 1] * 0.25;
          nxt[v * 3 + 2] += cur[u * 3 + 2] * 0.25;
        }
      }
    for (let v = 0; v < nv; v++) {
      if (left[v] <= k) continue;
      const l = Math.hypot(nxt[v * 3], nxt[v * 3 + 1], nxt[v * 3 + 2]) || 1;
      nxt[v * 3] /= l;
      nxt[v * 3 + 1] /= l;
      nxt[v * 3 + 2] /= l;
    }
    const s = cur;
    cur = nxt;
    nxt = s;
  }
  if (cur !== N) N.set(cur);
}
