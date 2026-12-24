// The family car's own hull (car-body.ts): the traffic's lofted hull (traffic-geo.ts `PGeo.hull`)
// made finer for a car seen up close. Each cross-section has a sill that tucks under, door
// skins that swell a little, a crisp crease line along the side, a rounded shoulder at the
// waist, side glass that bows as it leans in to the roof, and a roof crowned across; ahead of
// the windscreen and behind the tailgate glass the waist and roof give way to one broad
// rounded shoulder (the wings and the bonnet). The lower body swells out round each wheel
// (flared arches). Stations are smoothed along the car and closely spaced (every ~8 cm), with
// normals taken from the smooth surface, so highlights run unbroken from nose to tail.
//
// Car coordinates: x forward, y up, z to the right. Built as right half and mirror.
import { PGeo, SK, type HSt, type HRole } from './traffic-geo';

/** A station of the family car's hull: the traffic's, plus how the top is shaped. */
export interface FSt extends HSt {
  /** Height of the side's crease line (default: 62% of the way from the sill to the waist). */
  crease?: number;
  /** 0: cabin (glass band and a tight roof edge), 1: one broad rounded shoulder (bonnet, wings). */
  soft?: number;
  /** Roof edge radius (cabin sections). */
  rt?: number;
  /** How much higher the roof's middle stands than its edges (over a plain crown). */
  dome?: number;
}

type Grp = 'low' | 'beltTrim' | 'band' | 'topTrim' | 'corner' | 'roof';
/** The part of the section each quad (point j to j + 1) belongs to: 22 points, 21 quads. */
const GRP: Grp[] = ['low', 'low', 'low', 'low', 'low', 'low', 'low', 'low', 'low', 'low', 'low', 'beltTrim', 'band', 'band', 'topTrim', 'corner', 'corner', 'corner', 'roof', 'roof', 'roof'];

/** The surface of each part by the span's role (as traffic-geo's hullKind); -1 leaves a hole. */
function kindOf(role: HRole, g: Grp): number {
  const P = SK.paint;
  const G = SK.glass;
  const R = SK.rubber;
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

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const cr = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);

/**
 * The side glass's lean: from the waist (z = hw - 0.02 at `belt`) in to the roof edge (hwt at
 * yr), bowed out a little in the middle. car-body's sliding pane follows the straight line.
 */
export function glassZ(y: number, belt: number, yr: number, hw: number, hwt: number, bow = 0.012): number {
  const f = yr - belt > 1e-3 ? Math.min(1, Math.max(0, (y - belt) / (yr - belt))) : 1;
  return hw - 0.02 + (hwt - (hw - 0.02)) * f + bow * 4 * f * (1 - f);
}

/** The right half of a section, bottom centre round to top centre: 22 [z, y] points. */
function section(s: FSt, flare: number): [number, number][] {
  const { yb, belt, top, hw, hwt } = s;
  const soft = Math.min(1, Math.max(0, s.soft ?? 0));
  const crease = s.crease ?? yb + (belt - yb) * 0.62;
  const f = flare;
  const p: [number, number][] = [
    [0, yb - 0.005],
    [hw - 0.17, yb],
    [hw - 0.07, yb + 0.012],
    [hw - 0.025 + f * 0.3, yb + 0.05],
    [hw - 0.002 + f * 0.8, yb + 0.13],
    [hw + 0.006 + f, Math.max(yb + 0.2, crease - 0.13)],
    [hw + 0.012 + f * 0.7, crease - 0.016],
    [hw + 0.016 + f * 0.25, crease],
    [hw + 0.007, crease + 0.028],
    [hw - 0.002, belt - 0.09],
    [hw - 0.012, belt - 0.025],
  ];
  // Cabin: the waist trim, the glass (bowed), the drip rail, the roof edge, the crown.
  const rt = Math.max(0.02, Math.min(s.rt ?? 0.075, (top - belt) * 0.3));
  const yr = Math.max(belt + 0.05, top - rt);
  const g0 = belt + 0.03;
  const g1 = Math.max(g0 + 0.01, yr - 0.03);
  const gm = (g0 + g1) / 2;
  const crown = Math.min(0.045, (hwt - rt) * 0.055);
  const cab: [number, number][] = [
    [hw - 0.02, belt],
    [glassZ(g0, belt, yr, hw, hwt), g0],
    [glassZ(gm, belt, yr, hw, hwt), gm],
    [glassZ(g1, belt, yr, hw, hwt), g1],
    [hwt, yr],
  ];
  for (const a of [30, 60, 90]) {
    const r = (a * Math.PI) / 180;
    cab.push([hwt - rt + Math.cos(r) * rt, yr + Math.sin(r) * rt]);
  }
  const zc = hwt - rt;
  const up = crown + (s.dome ?? 0);
  cab.push([zc * 0.66, yr + rt + up * 0.58], [zc * 0.33, yr + rt + up * 0.9], [0, yr + rt + up]);
  // Soft: one rounded shoulder from the waist (a quarter ellipse) on to a crowned top.
  const Rz = Math.max(0.05, hw - hwt);
  const Ry = Math.max(0.04, top - (belt - 0.04));
  const cz = hw - Rz;
  const cy = top - Ry;
  const crownS = Math.min(0.03, cz * 0.035);
  const sft: [number, number][] = [];
  for (let k = 1; k <= 8; k++) {
    const a = (k / 8) * (Math.PI / 2);
    // (Bunched toward the top of the curve, where it turns fastest.)
    sft.push([cz + Rz * Math.cos(a) - 0.002 * (1 - k / 8), cy + Ry * Math.sin(a)]);
  }
  sft.push([cz * 0.66, top + crownS * 0.58], [cz * 0.33, top + crownS * 0.9], [0, top + crownS]);
  for (let k = 0; k < cab.length; k++) p.push([cab[k][0] + (sft[k][0] - cab[k][0]) * soft, cab[k][1] + (sft[k][1] - cab[k][1]) * soft]);
  return p;
}

/**
 * Loft the family car's hull through `stIn` (smoothed along x), in `color` paint, closed at
 * both ends. `wheels`: the wheel centres along x and the arch radius, where the lower body
 * swells out by `flareW`. `upper`: another colour for the cabin, from the waist up.
 */
export function familyHull(g: PGeo, stIn: FSt[], color: number, wheels: { x: number[]; r: number }, flareW = 0.03, upper = color): void {
  const F = ['x', 'yb', 'belt', 'top', 'hw', 'hwt', 'crease', 'soft', 'rt', 'dome'] as const;
  const val = (s: FSt, f: (typeof F)[number]): number => {
    const v = s[f];
    if (v !== undefined) return v;
    if (f === 'crease') return s.yb + (s.belt - s.yb) * 0.62;
    if (f === 'soft' || f === 'dome') return 0;
    return 0.075;
  };
  const st: FSt[] = [];
  for (let i = 0; i < stIn.length - 1; i++) {
    const a = stIn[Math.max(0, i - 1)];
    const b = stIn[i];
    const c = stIn[i + 1];
    const d = stIn[Math.min(stIn.length - 1, i + 2)];
    const n = Math.max(b.n ?? 2, Math.ceil(Math.abs(c.x - b.x) / 0.085));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const o = { role: b.role ?? 'body' } as FSt;
      for (const f of F) (o as unknown as Record<string, number>)[f] = cr(val(a, f), val(b, f), val(c, f), val(d, f), t);
      st.push(o);
    }
  }
  st.push({ ...stIn[stIn.length - 1] });
  // The flare round each wheel: full over the arch, easing out a little beyond it.
  const flareAt = (x: number) => {
    let f = 0;
    for (const w of wheels.x) f = Math.max(f, smooth(wheels.r + 0.32, wheels.r - 0.02, Math.abs(x - w)));
    return f * flareW;
  };
  const G = st.map((s) => section(s, flareAt(s.x)).map(([z, y]) => [s.x, y, z]));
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
    // (The centre line's normals point straight up or down: no seam where the halves meet.)
    for (const j of [0, nj - 1]) {
      const n = N[i][j];
      const l = Math.hypot(n[0], n[1]) || 1;
      N[i][j] = [n[0] / l, n[1] / l, 0];
    }
  }
  const m = (p: number[]) => [p[0], p[1], -p[2]];
  for (let i = 0; i < ni - 1; i++) {
    const role = st[i].role ?? 'body';
    for (let j = 0; j < nj - 1; j++) {
      // An open window is open on the right side only (the child's); the left keeps its glass.
      const kind = kindOf(role, GRP[j]);
      const kindL = role === 'open' ? kindOf('cabin', GRP[j]) : kind;
      const paint = j > 10 && (st[i].soft ?? 0) < 0.4 ? upper : color;
      const a = G[i][j], b = G[i + 1][j], c = G[i + 1][j + 1], d = G[i][j + 1];
      const na = N[i][j], nb = N[i + 1][j], nc = N[i + 1][j + 1], nd = N[i][j + 1];
      if (kind >= 0) g.quadN([a, b, c, d], [na, nb, nc, nd], paint, kind);
      g.quadN([m(a), m(d), m(c), m(b)], [m(na), m(nd), m(nc), m(nb)], paint, kindL);
    }
  }
  // The ends: a fan from the middle of each end section, its normals leaning out toward the edge
  // (so the nose and tail panels shade round into the sides rather than meeting them in a hard line).
  for (const [i, sx] of [[0, -1], [ni - 1, 1]] as const) {
    const R = G[i];
    const cy = (R[0][1] + R[nj - 1][1]) / 2;
    const cx = R[0][0];
    for (let j = 0; j < nj - 1; j++) {
      for (const z of [1, -1]) {
        const p0 = [cx, cy, 0];
        const p1 = [R[j][0], R[j][1], R[j][2] * z];
        const p2 = [R[j + 1][0], R[j + 1][1], R[j + 1][2] * z];
        const lean = (p: number[]) => {
          const dz = p[2];
          const dy = p[1] - cy;
          const l = Math.hypot(dz, dy) || 1;
          const k = 0.35 * Math.min(1, l / 0.5);
          const n = [sx, (dy / l) * k, (dz / l) * k];
          const q = Math.hypot(n[0], n[1], n[2]);
          return [n[0] / q, n[1] / q, n[2] / q];
        };
        const n0 = [sx, 0, 0];
        const out = sx * z > 0;
        g.quadN(out ? [p0, p2, p1, p1] : [p0, p1, p2, p2], out ? [n0, lean(p2), lean(p1), lean(p1)] : [n0, lean(p1), lean(p2), lean(p2)], color, SK.paint);
      }
    }
  }
}

/**
 * Sweep a closed section along a path round the car (plan view, y up): `path` [x, z] points,
 * `section` [out, y] points (out: metres outward from the path, square to it, to the path's
 * right as it runs), closed round. Smooth normals from the swept surface; ends left open.
 */
export function sweep(g: PGeo, path: [number, number][], section: [number, number][], color: number, kind: number): void {
  const np = path.length;
  const ns = section.length;
  const G: number[][][] = [];
  for (let i = 0; i < np; i++) {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(np - 1, i + 1)];
    const tx = b[0] - a[0];
    const tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1;
    // (Right of the direction of travel, in plan: (x, z) -> (-z, x) turned the other way.)
    const ox = -tz / l;
    const oz = tx / l;
    G.push(section.map(([o, y]) => [path[i][0] + ox * o, y, path[i][1] + oz * o]));
  }
  const sub = (p: number[], q: number[]) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const N = G.map((row, i) =>
    row.map((_, j) => {
      const u = sub(G[Math.min(np - 1, i + 1)][j], G[Math.max(0, i - 1)][j]);
      const v = sub(G[i][(j + 1) % ns], G[i][(j - 1 + ns) % ns]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const k = Math.hypot(n[0], n[1], n[2]) || 1;
      return [n[0] / k, n[1] / k, n[2] / k];
    }),
  );
  for (let i = 0; i < np - 1; i++)
    for (let j = 0; j < ns; j++) {
      const j1 = (j + 1) % ns;
      g.quadN([G[i][j], G[i + 1][j], G[i + 1][j1], G[i][j1]], [N[i][j], N[i + 1][j], N[i + 1][j1], N[i][j1]], color, kind);
    }
  // Caps: a fan over each open end, facing along the path.
  for (const [i, sgn] of [[0, -1], [np - 1, 1]] as const) {
    const row = G[i];
    const c = row.reduce((s, p) => [s[0] + p[0] / ns, s[1] + p[1] / ns, s[2] + p[2] / ns], [0, 0, 0]);
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(np - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n = [((b[0] - a[0]) / l) * sgn, 0, ((b[1] - a[1]) / l) * sgn];
    for (let j = 0; j < ns; j++) {
      const p = row[j];
      const q = row[(j + 1) % ns];
      if (sgn > 0) g.quadN([c, p, q, q], [n, n, n, n], color, kind);
      else g.quadN([c, q, p, p], [n, n, n, n], color, kind);
    }
  }
}

/**
 * A wrap-round path for a bumper: across the car's end at `x` (dir +1 front, -1 rear) between
 * the corners, round them on radius `r`, then back along each side by `back` metres. Points run
 * from the left side round to the right, so a section's `out` points away from the car.
 */
export function wrapPath(x: number, dir: 1 | -1, hw: number, r: number, back: number): [number, number][] {
  const pts: [number, number][] = [];
  const side = (s: number) => {
    const arc: [number, number][] = [];
    for (let k = 0; k <= 6; k++) {
      const a = (k / 6) * (Math.PI / 2);
      arc.push([x - dir * r + dir * Math.sin(a) * r, s * (hw - r + Math.cos(a) * r)]);
    }
    return arc;
  };
  // Left side (z < 0): from back along it, round the corner; then across; then the right corner and back.
  pts.push([x - dir * (r + back), -hw], [x - dir * (r + back * 0.5), -hw]);
  pts.push(...side(-1));
  for (let k = 1; k < 6; k++) pts.push([x, -(hw - r) + ((2 * (hw - r)) * k) / 6]);
  pts.push(...side(1).reverse());
  pts.push([x - dir * (r + back * 0.5), hw], [x - dir * (r + back), hw]);
  // (Run so that `out` faces away from the car: reverse at the rear.)
  return dir > 0 ? pts.reverse() : pts;
}

/** A rounded-rectangle section `[out, y]`: `t` thick (out from -t to 0), from y0 to y1, corners rounded r. */
export function roundSection(t: number, y0: number, y1: number, r: number, bulge = 0): [number, number][] {
  const p: [number, number][] = [];
  const rr = Math.min(r, t / 2 - 1e-3, (y1 - y0) / 2 - 1e-3);
  const corners: [number, number, number][] = [[-rr, y1 - rr, 0], [-t + rr, y1 - rr, 90], [-t + rr, y0 + rr, 180], [-rr, y0 + rr, 270]];
  for (const [co, cy, a0] of corners)
    for (let k = 0; k <= 2; k++) {
      const a = ((a0 + k * 45) * Math.PI) / 180;
      p.push([co + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
  // (A little fuller across the face.)
  if (bulge) p.unshift([bulge, (y0 + y1) / 2]);
  return p;
}
