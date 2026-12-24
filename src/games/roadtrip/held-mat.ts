// How the things in the child's hand are drawn (held.ts): the arm's own flat paint and ink (ink.ts), in the arm's
// pass and its layers, by the arm's light. One mesh each: its solid parts have the arm's outline round them;
// paper and ribbon are single sheets, seen from both sides, their edges inked where they are drawn.
import * as THREE from 'three';
import { INK_FRAG, INK_VERT } from './ink';
import { WINDOW_SUN_GLSL } from './hand3d-mat';

/** How long a way is. (Math.hypot leaves a scrap of memory behind at every call, and the ribbon asks some hundreds of times a frame.) */
export const len = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

const VERT = /* glsl */ `
  in vec3 aCol;
  in vec3 aBack;
  // x how far in from the sheet's edge (m; 1: it has none), y 1 on what turns, z how it shines, w 1 on what is wound round the stick.
  in vec4 aHow;
  uniform float uTurn;
  uniform vec2 uHub;
  uniform float uRoll;
  // Where the thing is in the car (the mesh's own matrix there).
  uniform mat4 uCar;
  out vec3 vPos;
  out vec3 vN;
  out vec3 vCol;
  out vec3 vBack;
  out vec4 vHow;
  ${INK_VERT}
  void main() {
    vec3 p = position, n = normal;
    if (aHow.y > 0.5) {
      // Round the hub, about the thing's own x.
      float c = cos(uTurn), s = sin(uTurn);
      mat2 R = mat2(c, s, -s, c);
      p.yz = R * (p.yz - uHub) + uHub;
      n.yz = R * n.yz;
    }
    if (aHow.w > 0.5) p.xz *= uRoll;
    vCol = aCol;
    vBack = aBack;
    vHow = aHow;
    vPos = (uCar * vec4(p, 1.0)).xyz;
    vN = normalize(mat3(uCar) * n);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    #ifdef INK
      gl_Position = inkOut(gl_Position, projectionMatrix * modelViewMatrix * vec4(n, 0.0), 1.0);
    #endif
  }`;

/** What every fragment here begins with: where it is, which layer it goes in, and the light on it. */
export const HELD_FRAG = /* glsl */ `
  precision highp float;
  layout(location = 0) out vec4 outA;
  layout(location = 1) out vec4 outB;
  layout(location = 2) out vec4 outC;
  uniform vec3 uEye;
  uniform vec3 uSunDir;
  uniform vec3 uSunCol;
  uniform vec3 uAmb;
  uniform vec3 uSkin;
  uniform float uWinZ;
  uniform vec4 uWinX;
  uniform vec4 uWinY;
  uniform float uNight;
  uniform float uGlow;
  uniform float uTab;
  uniform vec3 uTabPos;
  uniform float uDim;
  uniform float uAll;
  uniform float uFade;
  uniform float uWet;
  ${WINDOW_SUN_GLSL}
  ${INK_FRAG}
  float openAt(vec3 p) { return smoothstep(uWinZ - 0.08, uWinZ + 0.02, p.z); }
  // How much of the sun gets to p (hand3d-mat.ts has the same of the arm).
  float sunAt(vec3 p, vec3 L) {
    float sunOut = L.z < 0.0 ? max(through(p, L, uWinZ) * throughFar(p, L, -uWinZ) * 0.85, smoothstep(-0.1, 0.25, L.y - 0.55)) : 1.0;
    sunOut = mix(sunOut, 1.0, smoothstep(uWinZ + 0.02, uWinZ + 0.16, p.z));
    float sunIn = L.z > 0.0 ? through(p, L, uWinZ) : throughFar(p, L, -uWinZ) * 0.85;
    sunIn = max(sunIn, smoothstep(0.35, 0.6, L.x) * (1.0 - smoothstep(0.3, 0.55, L.y)) * 0.8);
    return mix(sunIn, sunOut, smoothstep(uWinZ - 0.03, uWinZ + 0.05, p.z));
  }
  // The light the paint is seen in, the tablet's and the dash's at night with it. Bright paint is held up a little in the
  // dark, as the arm is, so that it can still be made out.
  vec3 lightAt(vec3 p, vec3 N, float lit) {
    float open = openAt(p);
    vec3 light = paintLight(open, lit) * (1.0 + 0.3 * uNight);
    vec3 toTab = uTabPos - p;
    float d = length(toTab);
    light += vec3(0.5, 0.78, 1.0) * uTab * 0.3 * seam(dot(N, toTab / d) - 0.25) / (1.0 + d * d * 6.0) * mix(1.0, 0.45, open);
    light += vec3(0.62, 0.9, 0.72) * uGlow * 0.07 * seam(dot(N, normalize(vec3(1.0, -0.1, -0.55))) - 0.35) * mix(1.0, 0.4, open);
    return light;
  }
  // Out to the arm's layers (premultiplied linear light).
  void lay(vec3 p, vec3 shown, float a) {
    // (Seen from outside, what is in the car below the glass's edge is behind the door.)
    if (uAll > 0.5 && p.z < uWinZ - 0.01 && p.y < uWinY.z + uWinY.w * p.x) discard;
    vec4 c = vec4(toLinear(clamp(shown, 0.0, 1.0)) * uDim, 1.0) * a * uFade;
    float outside = step(uWinZ, p.z);
    outA = c * max(outside, uAll);
    outB = c * (1.0 - outside) * (1.0 - uAll);
    outC = vec4(0.0);
  }
`;

const FRAG = /* glsl */ `
  ${HELD_FRAG}
  in vec3 vPos;
  in vec3 vN;
  in vec3 vCol;
  in vec3 vBack;
  in vec4 vHow;
  uniform float uBlur;
  void main() {
    // (Turning too fast to see, what turns gives way to the blur drawn over it.)
    float a = vHow.y > 0.5 ? 1.0 - smoothstep(0.35, 1.0, uBlur) : 1.0;
    if (a < 0.01) discard;
    vec3 N = normalize(vN);
    vec3 V = normalize(uEye - vPos);
    vec3 L = normalize(uSunDir);
    #ifdef INK
      vec3 col = inkOn(1.0) * paintLight(openAt(vPos), 0.0);
    #else
    bool back = vHow.x < 0.99 && dot(N, V) < 0.0;
    if (back) N = -N;
    vec3 s = back ? vBack : vCol;
    // Wet, colours are deeper.
    s *= mix(vec3(1.0), 0.72 + 0.28 * s, uWet);
    // (Paper and ribbon let some of the sun through: turned away from it they are not in full shade.)
    vec2 k = tones(N, V, L, sunAt(vPos, L), 1.0, openAt(vPos));
    if (vHow.x < 0.99) k.y = max(k.y, seam(abs(dot(N, L)) - 0.35));
    vec3 col = pick(mat3(s, s * vec3(0.80, 0.80, 0.835), s * vec3(0.58, 0.58, 0.635)), k);
    // One hard-edged streak where it shines.
    if (vHow.z > 0.0) col = mix(col, vec3(1.0), vHow.z * seam(dot(N, normalize(V * 0.8 + L * 0.6 + vec3(0.0, 0.7, 0.0))) - 0.965));
    float ink = vHow.x < 0.99 ? clamp(uInk.z * 0.85 + 0.5 - vHow.x / max(fwidth(vHow.x), 1e-6), 0.0, 1.0) : 0.0;
    col = mix(col * lightAt(vPos, N, k.x), inkOn(1.0) * paintLight(openAt(vPos), 0.0), ink);
    #endif
    lay(vPos, col, a);
  }`;

export type Uniforms = Record<string, THREE.IUniform>;

/** Paint laid over what is behind it (premultiplied, as the arm's layers are). */
const OVER = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation } as const;

/** The things' own uniforms, over the arm's (its light, the window, the ink): shared by all of them. */
export function heldUniforms(arm: Uniforms): Uniforms {
  return { ...arm, uWet: { value: 0 } };
}
/** The paint and its outline, for a mesh of two groups. `own` are uniforms of this thing's (`uCar` must be the mesh's matrix). */
export function heldMaterials(shared: Uniforms, own: Uniforms = {}): [THREE.ShaderMaterial, THREE.ShaderMaterial] {
  const uniforms = { ...shared, uCar: { value: new THREE.Matrix4() }, uTurn: { value: 0 }, uHub: { value: new THREE.Vector2() }, uBlur: { value: 0 }, uRoll: { value: 1 }, ...own };
  const m = { glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, ...OVER };
  const paint = new THREE.ShaderMaterial({ ...m, side: THREE.DoubleSide });
  const ink = new THREE.ShaderMaterial({ ...m, side: THREE.BackSide, defines: { INK: 1 } });
  paint.uniforms = ink.uniforms = uniforms;
  return [paint, ink];
}
/** See-through paint of a thing's own (a blur, bubbles). */
export function heldGlaze(shared: Uniforms, vertexShader: string, fragmentShader: string, own: Uniforms): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader: HELD_FRAG + fragmentShader, ...OVER, side: THREE.DoubleSide, depthWrite: false });
  m.uniforms = { ...shared, ...own };
  return m;
}

/** A colour as drawn in full light. */
export type RGB = readonly [number, number, number];
export const rgb = (hex: number): RGB => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

/** Builds a thing's mesh: its solid parts first (they have the outline), then its sheets. */
export class Build {
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  private b: number[] = [];
  private h: number[] = [];
  private i: number[] = [];
  /** Indices of the solid parts: those the outline is drawn round. */
  private solid = 0;

  /** A solid part (three's shapes, placed by `m`). */
  add(g: THREE.BufferGeometry, col: RGB, o: { at?: THREE.Matrix4; turns?: boolean; shine?: number; wound?: boolean } = {}): this {
    if (o.at) g.applyMatrix4(o.at);
    const at = this.p.length / 3;
    const P = g.getAttribute('position');
    const N = g.getAttribute('normal');
    for (let k = 0; k < P.count; k++) this.point(P.getX(k), P.getY(k), P.getZ(k), N.getX(k), N.getY(k), N.getZ(k), col, col, 1, o.turns ? 1 : 0, o.shine ?? 0, o.wound ? 1 : 0);
    const I = g.index;
    for (let k = 0; k < (I ? I.count : P.count); k++) this.i.push(at + (I ? I.getX(k) : k));
    this.solid = this.i.length;
    g.dispose();
    return this;
  }
  point(x: number, y: number, z: number, nx: number, ny: number, nz: number, col: RGB, back: RGB, edge: number, turns = 0, shine = 0, free = 0): number {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.c.push(...col);
    this.b.push(...back);
    this.h.push(edge, turns, shine, free);
    return this.p.length / 3 - 1;
  }
  tri(a: number, b: number, c: number): void {
    this.i.push(a, b, c);
  }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aBack', new THREE.Float32BufferAttribute(this.b, 3));
    g.setAttribute('aHow', new THREE.Float32BufferAttribute(this.h, 4));
    g.setIndex(this.i);
    g.addGroup(0, this.i.length, 0);
    g.addGroup(0, this.solid, 1);
    return g;
  }
}
