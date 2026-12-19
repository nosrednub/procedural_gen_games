// A small builder for the bridge's steel and concrete: boxes between two points
// (beams), boxes by their corners, and prisms, merged into one geometry each.
// Faces carry the kind and face-local coordinates in uv (see crossings-paint.ts).
import * as THREE from 'three';

const V = () => new THREE.Vector3();
const t = V();
const b = V();
const e1 = V();
const e2 = V();
const nrm = V();
const P = [V(), V(), V(), V()];

export class Geo {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];

  /** A quad p0..p3 (in order round its edge) facing n, with uv at each corner. */
  quad(p: THREE.Vector3[], n: THREE.Vector3, uv: number[]): void {
    const base = this.pos.length / 3;
    for (let k = 0; k < 4; k++) {
      this.pos.push(p[k].x, p[k].y, p[k].z);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(uv[k * 2], uv[k * 2 + 1]);
    }
    nrm.crossVectors(e1.subVectors(p[1], p[0]), e2.subVectors(p[2], p[0]));
    if (nrm.dot(n) >= 0) this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  /**
   * A member from A to B: `w` across it within its plane, `dep` through the plane
   * (along n). The two broad faces (±n) get `face`, the narrow ones `edge`.
   */
  beam(A: THREE.Vector3, B: THREE.Vector3, n: THREE.Vector3, w: number, dep: number, face: number, edge: number, u0 = 0): void {
    t.subVectors(B, A);
    const L = t.length();
    t.divideScalar(L);
    b.crossVectors(n, t).normalize();
    const c = (end: THREE.Vector3, i: number, j: number, out: THREE.Vector3) => out.copy(end).addScaledVector(b, (i * w) / 2).addScaledVector(n, (j * dep) / 2);
    const fu = face * 2;
    const eu = edge * 2;
    const nn = n.clone();
    const bb = b.clone();
    const tt = t.clone();
    for (const j of [1, -1]) {
      c(A, -1, j, P[0]);
      c(B, -1, j, P[1]);
      c(B, 1, j, P[2]);
      c(A, 1, j, P[3]);
      this.quad(P, nn.clone().multiplyScalar(j), [u0, fu, u0 + L, fu, u0 + L, fu + 1, u0, fu + 1]);
    }
    for (const i of [1, -1]) {
      c(A, i, -1, P[0]);
      c(B, i, -1, P[1]);
      c(B, i, 1, P[2]);
      c(A, i, 1, P[3]);
      this.quad(P, bb.clone().multiplyScalar(i), [u0, eu, u0 + L, eu, u0 + L, eu + 1, u0, eu + 1]);
    }
    for (const [end, s] of [[A, -1], [B, 1]] as const) {
      c(end, -1, -1, P[0]);
      c(end, 1, -1, P[1]);
      c(end, 1, 1, P[2]);
      c(end, -1, 1, P[3]);
      this.quad(P, tt.clone().multiplyScalar(s), [0, eu, w, eu, w, eu + 1, 0, eu + 1]);
    }
  }

  /** An axis-aligned box by its corners (uv: metres on each face, kind in uv.y as for beams). */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, kind = 0): void {
    const k = kind * 2;
    const q = (a: number[], n: number[], uv: number[]) => {
      for (let i = 0; i < 4; i++) P[i].set(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
      this.quad(P, nrm.set(n[0], n[1], n[2]).clone(), uv);
    };
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    // ±z faces (seen from the road), ±x, top, bottom. v runs 0..1 up each side face.
    q([x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1], [0, 0, 1], [x0, k, x1, k, x1, k + 1, x0, k + 1]);
    q([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0], [0, 0, -1], [x0, k, x1, k, x1, k + 1, x0, k + 1]);
    q([x1, y0, z0, x1, y0, z1, x1, y1, z1, x1, y1, z0], [1, 0, 0], [z0, k, z1, k, z1, k + 1, z0, k + 1]);
    q([x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0], [-1, 0, 0], [z0, k, z1, k, z1, k + 1, z0, k + 1]);
    q([x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1], [0, 1, 0], [x0, k, x1, k, x1, k + 1, x0, k + 1]);
    q([x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1], [0, -1, 0], [x0, k, x1, k, x1, k + 1, x0, k + 1]);
    void dx, dy, dz;
  }

  /** An upright n-sided prism (a rounded pier nose), centre (x, z), radius r, from y0 to y1. */
  prism(x: number, z: number, r: number, y0: number, y1: number, sides = 8, kind = 0): void {
    const k = kind * 2;
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      P[0].set(x + Math.cos(a0) * r, y0, z + Math.sin(a0) * r);
      P[1].set(x + Math.cos(a1) * r, y0, z + Math.sin(a1) * r);
      P[2].set(x + Math.cos(a1) * r, y1, z + Math.sin(a1) * r);
      P[3].set(x + Math.cos(a0) * r, y1, z + Math.sin(a0) * r);
      this.quad(P, nrm.set(Math.cos(am), 0, Math.sin(am)).clone(), [a0 * r, k, a1 * r, k, a1 * r, k + 1, a0 * r, k + 1]);
    }
  }


  /**
   * A wall between two height functions along x (an arch's spandrel face, a
   * haunched girder): faces toward ±z, from y0(x) up to y1(x), sampled every `step`.
   * `top` and `under` add the top and underside surfaces across z0..z1.
   */
  column(x0: number, x1: number, step: number, y0: (x: number) => number, y1: (x: number) => number, z0: number, z1: number, kind = 0, top = false, under = false): void {
    const n = Math.max(1, Math.round((x1 - x0) / step));
    const k = kind * 2;
    const pt = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    for (let i = 0; i < n; i++) {
      const xa = x0 + ((x1 - x0) * i) / n;
      const xb = x0 + ((x1 - x0) * (i + 1)) / n;
      const la = y0(xa);
      const lb = y0(xb);
      const ha = y1(xa);
      const hb = y1(xb);
      if (ha - la < 1e-3 && hb - lb < 1e-3) continue;
      this.quad([pt(xa, la, z1), pt(xb, lb, z1), pt(xb, hb, z1), pt(xa, ha, z1)], pt(0, 0, 1), [xa, k, xb, k, xb, k + 1, xa, k + 1]);
      this.quad([pt(xa, la, z0), pt(xb, lb, z0), pt(xb, hb, z0), pt(xa, ha, z0)], pt(0, 0, -1), [xa, k, xb, k, xb, k + 1, xa, k + 1]);
      if (top) {
        const dy = hb - ha;
        const dx = xb - xa;
        const nn = pt(-dy, dx, 0).normalize();
        this.quad([pt(xa, ha, z0), pt(xb, hb, z0), pt(xb, hb, z1), pt(xa, ha, z1)], nn, [xa, k, xb, k, xb, k + 1, xa, k + 1]);
      }
      if (under) {
        const dy = lb - la;
        const dx = xb - xa;
        const nn = pt(dy, -dx, 0).normalize();
        this.quad([pt(xa, la, z0), pt(xb, lb, z0), pt(xb, lb, z1), pt(xa, la, z1)], nn, [xa, k, xb, k, xb, k + 1, xa, k + 1]);
      }
    }
  }

  /** A prism along x (a pipe, a round cable), centre (y, z), radius r, from x0 to x1. */
  rod(x0: number, x1: number, y: number, z: number, r: number, sides = 6, kind = 0): void {
    const k = kind * 2;
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      P[0].set(x0, y + Math.cos(a0) * r, z + Math.sin(a0) * r);
      P[1].set(x1, y + Math.cos(a0) * r, z + Math.sin(a0) * r);
      P[2].set(x1, y + Math.cos(a1) * r, z + Math.sin(a1) * r);
      P[3].set(x0, y + Math.cos(a1) * r, z + Math.sin(a1) * r);
      this.quad(P, nrm.set(0, Math.cos(am), Math.sin(am)).clone(), [x0, k, x1, k, x1, k + 1, x0, k + 1]);
    }
  }

  get empty(): boolean {
    return this.idx.length === 0;
  }

  /** The finished mesh (dynamic: static batching would drop the uv the shaders need). */
  mesh(mat: THREE.Material, shadows = true): THREE.Mesh | null {
    if (this.empty) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = shadows;
    m.receiveShadow = true;
    m.userData.dynamic = true;
    return m;
  }
}
