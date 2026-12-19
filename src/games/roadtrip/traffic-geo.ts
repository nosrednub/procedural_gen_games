// A small painter's builder for vehicles, buildings and signs: boxes, lofts and
// prisms with a colour and a surface kind per face (paint, glass, tyre, chrome,
// lamp, clapboard, shingle, lit window), drawn by one material that adds the
// painted texture (lines, grain, dithered shading) and the night's lamps.
import * as THREE from 'three';

/** Surface kinds (the shader switches on them). */
export const SK = { paint: 0, glass: 1, tyre: 2, chrome: 3, head: 4, tail: 5, board: 6, shingle: 7, window: 8, plain: 9, cone: 10 } as const;

type RGB = [number, number, number];
const col = (c: number | RGB): RGB => (typeof c === 'number' ? [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255] : c);
const tmpN = new THREE.Vector3();
const e1 = new THREE.Vector3();
const e2 = new THREE.Vector3();

export class PGeo {
  private pos: number[] = [];
  private nor: number[] = [];
  private clr: number[] = [];
  private knd: number[] = [];
  private idx: number[] = [];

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
      this.pos.push(q[0], q[1], q[2]);
      this.nor.push(nn.x, nn.y, nn.z);
      this.clr.push(c[0], c[1], c[2]);
      this.knd.push(kind);
    }
    if (flip) this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    else this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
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

  get empty(): boolean {
    return this.idx.length === 0;
  }

  mesh(shadows = true): THREE.Mesh | null {
    if (this.empty) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.clr, 3));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.knd, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, PAINTED);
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
        else if (k == 10.0) {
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
