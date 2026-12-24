// A small painter's builder for vehicles, buildings and signs: boxes, lofts and
// prisms with a colour and a surface kind per face (paint, glass, tyre, chrome,
// lamp, clapboard, shingle, lit window), drawn by one material that adds the
// painted texture (lines, grain, dithered shading) and the night's lamps.
import * as THREE from 'three';

/** Surface kinds (the shader switches on them). */
export const SK = { paint: 0, glass: 1, tyre: 2, chrome: 3, head: 4, tail: 5, board: 6, shingle: 7, window: 8, plain: 9, cone: 10, ind: 11, plate: 12, rim: 13, grille: 14, rubber: 15, interior: 16, log: 17, stone: 18, warm: 19, concrete: 20 } as const;

/** A station of a vehicle's hull (a cross-section at x): sill and waist height, roof height, half-width at the waist and at the roof. */
export interface HSt {
  x: number;
  yb: number;
  belt: number;
  top: number;
  hw: number;
  hwt: number;
  /** What the span from this station to the next is: plain body, side glass, a pillar, windscreen, rear window, an open window. */
  role?: HRole;
  /** Subdivisions of that span (smoothed). */
  n?: number;
}
/** 'open': a wound-down window on the right side (the left side gets glass). */
export type HRole = 'body' | 'cabin' | 'pillar' | 'bpillar' | 'ws' | 'rw' | 'rwq' | 'open';
type Grp = 'low' | 'beltTrim' | 'band' | 'topTrim' | 'corner' | 'roof';
const RING_GRP: Grp[] = ['low', 'low', 'low', 'low', 'low', 'low', 'low', 'beltTrim', 'band', 'topTrim', 'corner', 'corner', 'corner', 'roof', 'roof'];
/** The surface of each part of the cross-section, by the role of the span; -1 leaves a hole. */
function hullKind(role: HRole, g: Grp): number {
  const P = 0;
  const G = 1;
  const R = 15;
  if (g === 'low') return P;
  switch (role) {
    case 'body':
    case 'pillar':
      return P;
    case 'cabin':
      return g === 'band' ? G : g === 'corner' || g === 'roof' ? P : R;
    case 'bpillar':
      return g === 'band' || g === 'beltTrim' || g === 'topTrim' ? R : P;
    case 'ws':
      return g === 'roof' || g === 'band' ? G : g === 'corner' ? P : R;
    case 'rw':
      return g === 'roof' ? G : P;
    case 'rwq':
      return g === 'roof' || g === 'band' ? G : g === 'corner' ? P : R;
    case 'open':
      return g === 'band' ? -1 : g === 'corner' || g === 'roof' ? P : R;
  }
}
/** The right half of a hull's cross-section, bottom centre round to top centre: [z, y] points. */
function ring(s: HSt): [number, number][] {
  const { yb, belt, top, hw, hwt } = s;
  const rb = Math.min(0.1, Math.max(0.02, (belt - yb) * 0.3));
  const rt = Math.min(0.09, Math.max(0.015, (top - belt) * 0.22));
  const p: [number, number][] = [[0, yb], [hw - rb, yb]];
  for (const a of [-60, -30, 0]) {
    const r = (a * Math.PI) / 180;
    p.push([hw - rb + Math.cos(r) * rb, yb + rb + Math.sin(r) * rb]);
  }
  p.push([hw + 0.012, yb + (belt - yb) * 0.5], [hw, belt - 0.1], [hw - 0.012, belt]);
  const g0 = belt + 0.03;
  const yr = Math.max(g0, top - rt);
  const g1 = Math.max(g0, yr - 0.03);
  const zAt = (y: number) => {
    const f = yr - belt > 1e-3 ? (y - belt) / (yr - belt) : 1;
    return hw - 0.02 + (hwt - (hw - 0.02)) * Math.min(1, Math.max(0, f));
  };
  p.push([zAt(g0), g0], [zAt(g1), g1], [hwt, yr]);
  for (const a of [30, 60, 90]) {
    const r = (a * Math.PI) / 180;
    p.push([hwt - rt + Math.cos(r) * rt, yr + Math.sin(r) * rt]);
  }
  const crown = Math.min(0.025, (hwt - rt) * 0.03);
  p.push([(hwt - rt) * 0.5, yr + rt + crown * 0.75], [0, yr + rt + crown]);
  return p;
}
const cr = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);

type RGB = [number, number, number];
const col = (c: number | RGB): RGB => (typeof c === 'number' ? [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255] : c);
const tmpN = new THREE.Vector3();
const e1 = new THREE.Vector3();
const e2 = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpQ = new THREE.Vector3();

export class PGeo {
  /** Where along it its front axle is, and the middle of its rear ones (traffic.ts has these follow the lane). */
  axles: [number, number] | null = null;
  private pos: number[] = [];
  private nor: number[] = [];
  private clr: number[] = [];
  private knd: number[] = [];
  private aux: number[] = [];
  private idx: number[] = [];
  /** Extra per-vertex data for what follows (a wheel's centre and radii for the rim and tyre). */
  auxNow: [number, number, number, number] = [0, 0, 0, 0];
  /** The material mesh() uses (the painted one by default; vehicles use their own). */
  material: THREE.Material | null = null;
  /** Where what follows is placed (a house turned to face the road): applied to every point and normal; null for none. */
  private frame: THREE.Matrix4 | null = null;
  private frameN = new THREE.Matrix3();

  /** Build what follows in a frame: rotated by `yaw` about y (radians, three.js sense) and moved to (x, y, z). Null to stop. */
  place(x: number | null, y = 0, z = 0, yaw = 0): void {
    if (x === null) {
      this.frame = null;
      return;
    }
    this.frame = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    this.frameN.getNormalMatrix(this.frame);
  }

  private put(q: number[], n: THREE.Vector3 | number[]): void {
    if (this.frame) {
      tmpP.set(q[0], q[1], q[2]).applyMatrix4(this.frame);
      this.pos.push(tmpP.x, tmpP.y, tmpP.z);
      if (Array.isArray(n)) tmpQ.set(n[0], n[1], n[2]);
      else tmpQ.copy(n);
      tmpQ.applyMatrix3(this.frameN).normalize();
      this.nor.push(tmpQ.x, tmpQ.y, tmpQ.z);
    } else {
      this.pos.push(q[0], q[1], q[2]);
      if (Array.isArray(n)) this.nor.push(n[0], n[1], n[2]);
      else this.nor.push(n.x, n.y, n.z);
    }
  }

  /** One quad, p0..p3 in order round its edge, facing the way the winding says unless `n` is given. */
  quad(p: number[][], color: number | RGB, kind: number, n?: THREE.Vector3): void {
    const base = this.pos.length / 3;
    const c = col(color);
    e1.set(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]);
    e2.set(p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]);
    tmpN.crossVectors(e1, e2).normalize();
    const flip = n && tmpN.dot(n) < 0;
    const nn = flip ? tmpN.clone().negate() : tmpN.clone();
    for (const q of p) {
      this.put(q, nn);
      this.clr.push(c[0], c[1], c[2]);
      this.knd.push(kind);
      this.aux.push(...this.auxNow);
    }
    // (A triangle has only its first half.)
    if (flip) this.idx.push(base, base + 2, base + 1);
    else this.idx.push(base, base + 1, base + 2);
    if (p.length > 3) {
      if (flip) this.idx.push(base, base + 3, base + 2);
      else this.idx.push(base, base + 2, base + 3);
    }
  }

  /** A box by its corners; `kinds` can give a different surface per face [+x,-x,+y,-y,+z,-z]. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number | RGB, kind = 0, kinds?: Partial<Record<'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz', number>>): void {
    const k = (f: 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz') => kinds?.[f] ?? kind;
    const N = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    this.quad([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], color, k('px'), N(1, 0, 0));
    this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], color, k('nx'), N(-1, 0, 0));
    this.quad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], color, k('py'), N(0, 1, 0));
    this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], color, k('ny'), N(0, -1, 0));
    this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], color, k('pz'), N(0, 0, 1));
    this.quad([[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]], color, k('nz'), N(0, 0, -1));
  }

  /**
   * A body lofted along x through stations [x, y0, y1, halfWidth] (a car's hull or cabin):
   * the sides, top and bottom between each pair, closed at both ends. The side faces take
   * `side` kind (paint or glass), the top `top`.
   */
  loft(st: [number, number, number, number][], color: number | RGB, side = 0, top = 0, ends = 0): void {
    const N = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    for (let i = 0; i < st.length - 1; i++) {
      const [xa, ya0, ya1, wa] = st[i];
      const [xb, yb0, yb1, wb] = st[i + 1];
      this.quad([[xa, ya0, wa], [xb, yb0, wb], [xb, yb1, wb], [xa, ya1, wa]], color, side, N(0, 0, 1));
      this.quad([[xa, ya0, -wa], [xa, ya1, -wa], [xb, yb1, -wb], [xb, yb0, -wb]], color, side, N(0, 0, -1));
      this.quad([[xa, ya1, -wa], [xa, ya1, wa], [xb, yb1, wb], [xb, yb1, -wb]], color, top, N(0, 1, 0));
      this.quad([[xa, ya0, -wa], [xb, yb0, -wb], [xb, yb0, wb], [xa, ya0, wa]], color, top, N(0, -1, 0));
    }
    const a = st[0];
    const b = st[st.length - 1];
    this.quad([[a[0], a[1], -a[3]], [a[0], a[1], a[3]], [a[0], a[2], a[3]], [a[0], a[2], -a[3]]], color, ends, N(-1, 0, 0));
    this.quad([[b[0], b[1], -b[3]], [b[0], b[2], -b[3]], [b[0], b[2], b[3]], [b[0], b[1], b[3]]], color, ends, N(1, 0, 0));
  }

  /** A wheel or drum: an n-sided prism with its axis along z. */
  wheel(x: number, y: number, z: number, r: number, w: number, color: number | RGB, kind: number, hub?: number | RGB, sides = 10): void {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const nn = new THREE.Vector3(Math.cos(am), Math.sin(am), 0);
      const p = (a: number, zz: number) => [x + Math.cos(a) * r, y + Math.sin(a) * r, zz];
      this.quad([p(a0, z - w / 2), p(a1, z - w / 2), p(a1, z + w / 2), p(a0, z + w / 2)], color, kind, nn);
      for (const s of [1, -1]) {
        const zz = z + s * w / 2;
        const rr = r * 0.62;
        this.quad([[x, y, zz], [x + Math.cos(a0) * rr, y + Math.sin(a0) * rr, zz], [x + Math.cos(a1) * rr, y + Math.sin(a1) * rr, zz], [x, y, zz]], hub ?? color, hub !== undefined ? SK.chrome : kind, new THREE.Vector3(0, 0, s));
      }
    }
  }

  /** An upright n-sided prism. */
  post(x: number, z: number, r: number, y0: number, y1: number, color: number | RGB, kind = 0, sides = 6): void {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      this.quad([[x + Math.cos(a0) * r, y0, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y0, z + Math.sin(a1) * r], [x + Math.cos(a1) * r, y1, z + Math.sin(a1) * r], [x + Math.cos(a0) * r, y1, z + Math.sin(a0) * r]], color, kind, new THREE.Vector3(Math.cos(am), 0, Math.sin(am)));
    }
  }

  /** A cone (traffic cone, spire): base radius r at y0 to a point (or radius r1) at y1. */
  cone(x: number, z: number, r: number, r1: number, y0: number, y1: number, color: number | RGB, kind = 0, sides = 8): void {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const nn = new THREE.Vector3(Math.cos(am), (r - r1) / (y1 - y0), Math.sin(am)).normalize();
      this.quad([[x + Math.cos(a0) * r, y0, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y0, z + Math.sin(a1) * r], [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1], [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1]], color, kind, nn);
    }
  }

  /** A gable roof over a rectangle: ridge along x (or z), eaves at y0, ridge at y1, with overhang. */
  gable(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, color: number | RGB, wall: number | RGB, ridgeAlongX = true, over = 0.3): void {
    const N = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    if (ridgeAlongX) {
      const zm = (z0 + z1) / 2;
      const a = x0 - over;
      const b = x1 + over;
      this.quad([[a, y0, z1 + over], [b, y0, z1 + over], [b, y1, zm], [a, y1, zm]], color, SK.shingle, N(0, 1, 1));
      this.quad([[a, y0, z0 - over], [a, y1, zm], [b, y1, zm], [b, y0, z0 - over]], color, SK.shingle, N(0, 1, -1));
      this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, zm]], wall, SK.board, N(-1, 0, 0));
      this.quad([[x1, y0, z0], [x1, y1, zm], [x1, y0, z1]], wall, SK.board, N(1, 0, 0));
    } else {
      const xm = (x0 + x1) / 2;
      const a = z0 - over;
      const b = z1 + over;
      this.quad([[x1 + over, y0, a], [x1 + over, y0, b], [xm, y1, b], [xm, y1, a]], color, SK.shingle, N(1, 1, 0));
      this.quad([[x0 - over, y0, a], [xm, y1, a], [xm, y1, b], [x0 - over, y0, b]], color, SK.shingle, N(-1, 1, 0));
      this.quad([[x0, y0, z0], [xm, y1, z0], [x1, y0, z0]], wall, SK.board, N(0, 0, -1));
      this.quad([[x0, y0, z1], [x1, y0, z1], [xm, y1, z1]], wall, SK.board, N(0, 0, 1));
    }
  }

  /** A quad with its own normal per corner (smooth surfaces); p and n in order round the edge, wound outward. */
  quadN(p: number[][], n: number[][], color: number | RGB, kind: number): void {
    const base = this.pos.length / 3;
    const c = col(color);
    for (let i = 0; i < 4; i++) {
      this.put(p[i], n[i]);
      this.clr.push(c[0], c[1], c[2]);
      this.knd.push(kind);
      this.aux.push(...this.auxNow);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /**
   * A smooth vehicle hull lofted along x through stations (see HSt): a rounded
   * cross-section with a sill, a waist line, glass that leans in to the roof and a
   * rounded roof edge; spans smoothed between stations; glass, pillars and trim by
   * each span's role. Closed at both ends (the nose and tail faces take `ends`).
   */
  hull(stIn: HSt[], color: number | RGB, ends = 0): void {
    // Smooth the stations (Catmull-Rom on every number), keeping each span's role.
    const st: HSt[] = [];
    const F: (keyof HSt)[] = ['x', 'yb', 'belt', 'top', 'hw', 'hwt'];
    for (let i = 0; i < stIn.length - 1; i++) {
      const a = stIn[Math.max(0, i - 1)];
      const b = stIn[i];
      const c = stIn[i + 1];
      const d = stIn[Math.min(stIn.length - 1, i + 2)];
      const n = b.n ?? 2;
      for (let k = 0; k < n; k++) {
        const t = k / n;
        const o = { role: b.role ?? 'body' } as HSt;
        for (const f of F) (o as unknown as Record<string, number>)[f] = cr(a[f] as number, b[f] as number, c[f] as number, d[f] as number, t);
        st.push(o);
      }
    }
    st.push({ ...stIn[stIn.length - 1] });
    const G = st.map((s) => ring(s).map(([z, y]) => [s.x, y, z]));
    const ni = G.length;
    const nj = G[0].length;
    const N: number[][][] = [];
    const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    for (let i = 0; i < ni; i++) {
      N.push([]);
      for (let j = 0; j < nj; j++) {
        let u = sub(G[Math.min(ni - 1, i + 1)][j], G[Math.max(0, i - 1)][j]);
        if (Math.hypot(u[0], u[1], u[2]) < 1e-6) u = [1, 0, 0];
        let v = [0, 0, 0];
        for (let w = 1; w < nj && Math.hypot(v[0], v[1], v[2]) < 1e-5; w++) v = sub(G[i][Math.min(nj - 1, j + w)], G[i][Math.max(0, j - w)]);
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(n[0], n[1], n[2]) || 1;
        N[i].push([n[0] / l, n[1] / l, n[2] / l]);
      }
    }
    for (let i = 0; i < ni - 1; i++) {
      const role = st[i].role ?? 'body';
      for (let j = 0; j < nj - 1; j++) {
        // An open window is open on the right side only (the child's); the left keeps its glass.
        const kind = hullKind(role, RING_GRP[j]);
        const kindL = role === 'open' ? hullKind('cabin', RING_GRP[j]) : kind;
        const a = G[i][j], b = G[i + 1][j], c = G[i + 1][j + 1], d = G[i][j + 1];
        const na = N[i][j], nb = N[i + 1][j], nc = N[i + 1][j + 1], nd = N[i][j + 1];
        // Right half (z > 0), then its mirror.
        if (kind >= 0) this.quadN([a, b, c, d], [na, nb, nc, nd], color, kind);
        const m = (p: number[]) => [p[0], p[1], -p[2]];
        this.quadN([m(a), m(d), m(c), m(b)], [m(na), m(nd), m(nc), m(nb)], color, kindL);
      }
    }
    // The ends: a fan from the middle of each end ring.
    for (const [i, s] of [[0, -1], [ni - 1, 1]] as const) {
      const R = G[i];
      const cy = (R[0][1] + R[nj - 1][1]) / 2;
      const cx = R[0][0];
      const nn = [s, 0, 0];
      for (let j = 0; j < nj - 1; j++) {
        for (const z of [1, -1]) {
          const p0 = [cx, cy, 0];
          const p1 = [R[j][0], R[j][1], R[j][2] * z];
          const p2 = [R[j + 1][0], R[j + 1][1], R[j + 1][2] * z];
          const out = s * z > 0;
          this.quadN(out ? [p0, p2, p1, p1] : [p0, p1, p2, p2], [nn, nn, nn, nn], color, ends);
        }
      }
    }
  }

  /** A box rounded along its x edges (a bumper, a lamp pod, a mirror): flat ends take cap0 (back) and cap1 (front). */
  rbox(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, r: number, color: number | RGB, kind = 0, cap0 = kind, cap1 = kind): void {
    const rr = Math.min(r, (y1 - y0) / 2 - 1e-4, (z1 - z0) / 2 - 1e-4);
    const pts: number[][] = [];
    const nrm: number[][] = [];
    const corners: [number, number, number][] = [[z1 - rr, y0 + rr, -90], [z1 - rr, y1 - rr, 0], [z0 + rr, y1 - rr, 90], [z0 + rr, y0 + rr, 180]];
    for (const [cz, cy, a0] of corners)
      for (let k = 0; k <= 2; k++) {
        const a = ((a0 + k * 45) * Math.PI) / 180;
        pts.push([cy + Math.sin(a) * rr, cz + Math.cos(a) * rr]);
        nrm.push([Math.sin(a), Math.cos(a)]);
      }
    const n = pts.length;
    for (let k = 0; k < n; k++) {
      const a = pts[k];
      const b = pts[(k + 1) % n];
      const na = [0, nrm[k][0], nrm[k][1]];
      const nb = [0, nrm[(k + 1) % n][0], nrm[(k + 1) % n][1]];
      this.quadN([[x0, a[0], a[1]], [x1, a[0], a[1]], [x1, b[0], b[1]], [x0, b[0], b[1]]], [na, na, nb, nb], color, kind);
    }
    const cy = (y0 + y1) / 2;
    const cz = (z0 + z1) / 2;
    for (let k = 0; k < n; k++) {
      const a = pts[k];
      const b = pts[(k + 1) % n];
      this.quadN([[x1, cy, cz], [x1, b[0], b[1]], [x1, a[0], a[1]], [x1, a[0], a[1]]], [[1, 0, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0]], color, cap1);
      this.quadN([[x0, cy, cz], [x0, a[0], a[1]], [x0, b[0], b[1]], [x0, b[0], b[1]]], [[-1, 0, 0], [-1, 0, 0], [-1, 0, 0], [-1, 0, 0]], color, cap0);
    }
  }

  /**
   * A road wheel seen from one side (`out` +1 right, -1 left): the tyre's tread and
   * rounded sidewall, the rim with its spokes (drawn by the vehicle shader, which
   * turns and blurs them), recessed a little.
   */
  tyre(x: number, y: number, zFace: number, r: number, w: number, out: 1 | -1, rimColor: number | RGB, rimK = 0.62, sides = 18): void {
    const rim = r * rimK;
    this.auxNow = [x, y, rim, r];
    // Profile from the hub outward then back along the tread: [radius, depth in from the face, kind].
    const prof: [number, number, number][] = [
      [0, 0.024, SK.rim],
      [rim * 0.97, 0.02, SK.rim],
      [rim, 0.006, SK.rim],
      [rim * 1.05, 0.0, SK.tyre],
      [r * 0.9, -0.004, SK.tyre],
      [r * 0.985, 0.02, SK.tyre],
      [r, 0.05, SK.tyre],
      [r, w - 0.03, SK.tyre],
      [r * 0.96, w, SK.tyre],
      [r * 0.8, w + 0.005, SK.tyre],
      [0, w + 0.005, SK.tyre],
    ];
    const pn: number[][] = [];
    for (let k = 0; k < prof.length; k++) {
      const a = prof[Math.max(0, k - 1)];
      const b = prof[Math.min(prof.length - 1, k + 1)];
      // Tangent in (radius, depth); the outward normal turns it a quarter.
      const dr = b[0] - a[0];
      const dd = b[1] - a[1];
      const l = Math.hypot(dr, dd) || 1;
      pn.push(k < 3 ? [0, -1] : [dd / l, -dr / l]);
    }
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      for (let k = 0; k < prof.length - 1; k++) {
        const P = (a: number, q: [number, number, number]) => [x + Math.cos(a) * q[0], y + Math.sin(a) * q[0], zFace - out * q[1]];
        const Nn = (a: number, n: number[]) => {
          const l = Math.hypot(n[0], n[1]) || 1;
          return [(Math.cos(a) * n[0]) / l, (Math.sin(a) * n[0]) / l, (-out * n[1]) / l];
        };
        const kind = prof[k][2];
        const q0 = prof[k];
        const q1 = prof[k + 1];
        const quad = [P(a0, q0), P(a0, q1), P(a1, q1), P(a1, q0)];
        const nr = [Nn(a0, pn[k]), Nn(a0, pn[k + 1]), Nn(a1, pn[k + 1]), Nn(a1, pn[k])];
        if (out > 0) this.quadN(quad, nr, kind === SK.rim ? rimColor : 0x1a1a1c, kind);
        else this.quadN([quad[0], quad[3], quad[2], quad[1]], [nr[0], nr[3], nr[2], nr[1]], kind === SK.rim ? rimColor : 0x1a1a1c, kind);
      }
    }
    this.auxNow = [0, 0, 0, 0];
  }

  /** The dark wheel well behind a wheel (and a lip of paint round it), on one side, clipped at the sill. */
  arch(x: number, y: number, R: number, zFace: number, out: 1 | -1, yb: number, paint: number | RGB): void {
    const n = 12;
    const nn = [0, 0, out];
    const P = (a: number, rr: number) => [x + Math.cos(a) * rr, Math.max(yb, y + Math.sin(a) * rr), zFace];
    // A ring between the tyre and the arch's edge (the tyre itself stands in front of the well).
    const rIn = R - 0.065;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI;
      const a1 = ((i + 1) / n) * Math.PI;
      const p0 = P(a0, R);
      const p1 = P(a1, R);
      const c0 = P(a0, rIn);
      const c1 = P(a1, rIn);
      if (out > 0) this.quadN([c0, p0, p1, c1], [nn, nn, nn, nn], 0x0c0c0d, SK.rubber);
      else this.quadN([c0, c1, p1, p0], [nn, nn, nn, nn], 0x0c0c0d, SK.rubber);
      // The lip: a narrow band standing a little proud, its normal leaning out of the arch.
      const q0 = [x + Math.cos(a0) * (R + 0.045), Math.max(yb, y + Math.sin(a0) * (R + 0.045)), zFace + out * 0.006];
      const q1 = [x + Math.cos(a1) * (R + 0.045), Math.max(yb, y + Math.sin(a1) * (R + 0.045)), zFace + out * 0.006];
      const l0 = [Math.cos(a0) * 0.5, Math.sin(a0) * 0.5, out * 0.85];
      const l1 = [Math.cos(a1) * 0.5, Math.sin(a1) * 0.5, out * 0.85];
      const i0 = [-Math.cos(a0) * 0.6, -Math.sin(a0) * 0.6, out * 0.8];
      const i1 = [-Math.cos(a1) * 0.6, -Math.sin(a1) * 0.6, out * 0.8];
      if (out > 0) this.quadN([p0, q0, q1, p1], [i0, l0, l1, i1], paint, SK.paint);
      else this.quadN([p0, p1, q1, q0], [i0, i1, l1, l0], paint, SK.paint);
    }
  }

  get empty(): boolean {
    return this.idx.length === 0;
  }

  /** The geometry on its own (vehicles cache it per kind). */
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.clr, 3));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.knd, 1));
    g.setAttribute('aAux', new THREE.Float32BufferAttribute(this.aux, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }

  mesh(shadows = true): THREE.Mesh | null {
    if (this.empty) return null;
    const m = new THREE.Mesh(this.geometry(), this.material ?? PAINTED);
    m.castShadow = shadows;
    m.receiveShadow = true;
    m.userData.dynamic = true;
    return m;
  }
}

/** Night 0..1 and the sun's warmth, for the lamps and lit windows (set each frame). */
export const lamp = { night: { value: 0 } };

export const PAINTED = new THREE.MeshLambertMaterial({ vertexColors: true });
PAINTED.onBeforeCompile = (sh) => {
  sh.uniforms.uNight = lamp.night;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float aKind;\nvarying float vKind;\nvarying vec3 vP;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = aKind;\nvP = (modelMatrix * vec4(position, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      uniform float uNight;
      varying float vKind;
      varying vec3 vP;
      float ph(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnP(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(ph(i), ph(i + vec2(1, 0)), f.x), mix(ph(i + vec2(0, 1)), ph(i + vec2(1, 1)), f.x), f.y);
      }
      float bayer(vec2 p) {
        int i = int(mod(p.y, 4.0)) * 4 + int(mod(p.x, 4.0));
        float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
        return (m[i] + 0.5) / 16.0;
      }`,
    )
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        float k = floor(vKind + 0.5);
        vec3 c = diffuseColor.rgb;
        float g = ph(floor(vP.xz * 7.0 + vP.y * 5.0));
        if (k == 0.0) { c *= 0.94 + 0.1 * g; }
        else if (k == 1.0) { c *= 0.5 + 0.5 * smoothstep(0.0, 1.0, fract(vP.y * 0.8 + vP.x * 0.2)); }
        else if (k == 2.0) { c *= 0.5 + 0.2 * g; }
        else if (k == 6.0) {
          // Clapboard: a shadow line every 18 cm.
          float f = fract(vP.y / 0.18);
          c *= 0.82 + 0.18 * smoothstep(0.0, 0.2, f) - 0.14 * smoothstep(0.85, 1.0, f);
          c *= 0.93 + 0.1 * g;
        } else if (k == 7.0) {
          float row = floor(vP.y / 0.22 + (vP.x + vP.z) * 0.12);
          float f = fract(vP.y / 0.22);
          c *= (0.78 + 0.28 * ph(vec2(floor((vP.x + vP.z) / 0.35 + row * 0.5), row))) * (0.84 + 0.16 * smoothstep(0.0, 0.3, f));
        } else if (k == 8.0) { c = mix(c * 0.55, vec3(0.95, 0.78, 0.4), uNight); }
        else if (k == 17.0) {
          // Logs: round courses about 28 cm high, a dark chink between, grain and knots along them.
          float f = fract(vP.y / 0.28);
          float r = sin(f * 3.14159);
          float along = (vP.x + vP.z) * 1.7;
          float grain = ph(vec2(floor(along * 3.0), floor(vP.y / 0.28)));
          c *= (0.42 + 0.62 * pow(r, 0.6)) * (0.9 + 0.18 * grain) * (0.95 + 0.08 * sin(along * 2.3 + floor(vP.y / 0.28) * 7.0));
        } else if (k == 18.0) {
          // Fieldstone: irregular blocks with dark mortar.
          float row = floor(vP.y / 0.32);
          vec2 q = vec2((vP.x + vP.z) / 0.45 + row * 0.53, vP.y / 0.32);
          vec2 cell = floor(q);
          vec2 fq = fract(q);
          float m = step(0.08, fq.x) * step(fq.x, 0.94) * step(0.1, fq.y) * step(fq.y, 0.92);
          c *= (0.55 + 0.5 * ph(cell)) * (0.45 + 0.55 * m);
        } else if (k == 20.0) {
          // Weathered concrete: form-panel joints and lift lines (dark), soft mottling, rain stains
          // running down from each lift line, seepage and lime bloom here and there, grimier low down.
          float hz = vP.x + vP.z * 0.618;
          float pj = fract(hz / 2.4);
          float lj = fract(vP.y / 1.25);
          float joint = max(1.0 - smoothstep(0.0, 0.035, min(pj, 1.0 - pj)), 1.0 - smoothstep(0.0, 0.04, min(lj, 1.0 - lj)));
          float mott = vnP(vec2(hz, vP.y) * 0.45) * 0.6 + vnP(vec2(hz, vP.y) * 1.7) * 0.4;
          float streak = vnP(vec2(hz * 2.6, vP.y * 0.18));
          float run = smoothstep(0.55, 0.85, streak) * (0.4 + 0.6 * (1.0 - lj));
          float seep = smoothstep(0.62, 0.8, vnP(vec2(hz * 0.35, vP.y * 0.5) + 9.0));
          c *= (0.78 + 0.24 * mott) * (1.0 - 0.32 * run) * (1.0 - 0.45 * joint);
          c = mix(c, c * vec3(0.62, 0.6, 0.52), 0.55 * seep);
          c = mix(c, vec3(0.8, 0.79, 0.74) * c / max(0.001, dot(c, vec3(0.333))) * 0.5, 0.25 * smoothstep(0.7, 0.85, vnP(vec2(hz * 0.8, vP.y * 2.0) + 3.0)) * joint);
        } else if (k == 10.0) {
          // Traffic cone: white reflective bands.
          float f = fract(vP.y / 0.7);
          c = mix(c, vec3(0.95), step(0.34, f) * step(f, 0.5));
        }
        diffuseColor.rgb = c;
      }`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      {
        float k2 = floor(vKind + 0.5);
        if (k2 == 4.0) totalEmissiveRadiance += vec3(1.0, 0.95, 0.75) * (0.25 + 1.4 * uNight);
        if (k2 == 5.0) totalEmissiveRadiance += vec3(1.0, 0.1, 0.05) * (0.12 + 0.9 * uNight);
        if (k2 == 8.0) totalEmissiveRadiance += vec3(1.0, 0.75, 0.38) * uNight * 0.75;
      }`,
    );
};
PAINTED.customProgramCacheKey = () => 'traffic-painted';
