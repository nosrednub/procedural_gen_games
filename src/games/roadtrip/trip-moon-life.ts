// On the moon: what there is many of. The dust the wheels and the fingers throw up, which goes in clean arcs and
// comes straight down again, for there is no air to hang in; the stones that float over their springs until a hand
// sends them off; the glass lamps on the cable, dark until one is touched and then alight one after another; the
// small moths that go round them on the far side; and the shooting stars. Each kind is one draw a piece, and where
// each one is, is worked out in the vertex shader from the clock.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { SEAM_GLSL, U } from './trip-mat';
import { MOON_U } from './trip-moon-mat';
import type { Piece } from './trip-moon-piece';

/** Set each frame: the dust's colour in the sun, and how much of the shooting stars there is. */
export const LIFE_U = { uGrain: { value: new THREE.Color(0.6, 0.55, 0.5) }, uFall: { value: 0 } };
/** Never (a time that does not come). */
export const NEVER = 1e8;

const VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  uniform float uTime;
  uniform float uFall;
  uniform vec3 uGrain;
  attribute vec4 iAt;  // where, and how late (or when it was let go)
  attribute vec4 iB;   // colour, size
  attribute vec4 iGo;  // how it goes: m/s, and when (stones, lamps) or how high the ground is (dust)
  varying vec3 vN;
  varying vec3 vQ;
  varying vec4 vC;
  void main() {
    vec3 p = position, c = iAt.xyz, n = vec3(0.0, 1.0, 0.0);
    #ifndef FLAT_ON
      n = normal;
    #endif
    vC = vec4(iB.rgb, 0.0);
    vQ = position;
    float flat1 = 0.0;
    #ifdef STONE
      float t = min(uTime, iGo.w), age = max(0.0, uTime - iGo.w);
      c.y += 0.07 * sin(t * 1.1 + iAt.w * 6.28) + 0.03 * sin(t * 2.3 + iAt.w * 40.0);
      c += iGo.xyz * age - vec3(0.0, 0.06 * age * age, 0.0);
      float a = t * 0.35 + iAt.w * 9.0 + age * 1.3, ca = cos(a), sa = sin(a);
      p = vec3(p.x * ca - p.z * sa, p.y, p.x * sa + p.z * ca);
      n = vec3(n.x * ca - n.z * sa, n.y, n.x * sa + n.z * ca);
      // (They are not all the same stone.)
      p *= vec3(1.0 + 0.3 * sin(iAt.w * 50.0), 0.85, 1.0) * iB.w;
    #endif
    #ifdef LAMP
      float on = smoothstep(0.0, 0.35, uTime - iGo.w);
      float flare = on * exp(-max(0.0, uTime - iGo.w) * 1.4);
      p *= iB.w;
      vC = vec4(mix(vec3(0.3, 0.32, 0.45), iB.rgb, on), on * (0.9 + 0.5 * flare));
    #endif
    #ifdef HALO1
      float on = smoothstep(0.0, 0.35, uTime - iGo.w);
      float flare = on * exp(-max(0.0, uTime - iGo.w) * 1.4);
      vC = vec4(iB.rgb, on * (0.5 + 0.5 * flare));
      flat1 = iB.w * (4.6 + 3.0 * flare) * step(0.001, on);
    #endif
    #ifdef GRAIN
      float age = uTime - iAt.w, live = step(0.0, age) * step(age, 9.0);
      c += iGo.xyz * age - vec3(0.0, 0.81 * age * age, 0.0);
      float down = max(0.0, iGo.w - c.y);
      flat1 = iB.w * live * (1.0 - smoothstep(0.0, 0.05, down));
      vC = vec4(uGrain * iB.rgb, 0.0);
    #endif
    #ifdef MOTH
      // Round its lamp, dipping and rising, its wings going.
      float w = uTime * iGo.x + iAt.w * 6.28, r = iGo.y * (1.0 + 0.35 * sin(w * 1.7 + iAt.w * 9.0));
      c += vec3(cos(w) * r, iGo.z * sin(w * 1.3 + iAt.w * 5.0) + 0.05, sin(w) * r);
      float beat = sin(uTime * 17.0 + iAt.w * 60.0) * 0.8 + 0.25;
      p.y += abs(p.z) * beat;
      p.z *= 0.8;
      vec2 f = vec2(-sin(w), cos(w)) * sign(iGo.x);
      p = vec3(f.x * p.x - f.y * p.z, p.y, f.y * p.x + f.x * p.z) * iB.w;
    #endif
    #ifdef STREAK
      // A shooting star: a long thin light that draws itself across and is gone.
      float T = iB.w, k = fract(uTime / T + iAt.w) * T / 0.9;
      vec3 d0 = normalize(iAt.xyz), go = normalize(iGo.xyz - d0 * dot(iGo.xyz, d0));
      float head = min(k, 1.0) * iGo.w, tail = max(0.0, min(k, 1.35) - 0.35) * iGo.w;
      vec3 rd = normalize(d0 + go * mix(tail, head, position.x * 0.5 + 0.5) + cross(d0, go) * position.y * 0.0016 * (0.3 + 0.7 * (position.x * 0.5 + 0.5)));
      vC = vec4(1.0, 0.95, 0.85, uFall * step(k, 1.35) * (1.0 - smoothstep(0.9, 1.35, k)) * smoothstep(0.02, 0.07, rd.y));
      gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * rd * 100.0, 1.0);
      gl_Position.z = gl_Position.w * 0.99998;
      #ifdef USE_FOG
        vFogW = cameraPosition + rd * 100.0;
      #endif
      vN = n;
    #else
      vN = mat3(modelMatrix) * n;
      #ifdef FLAT_ON
        vec4 mvPosition = modelViewMatrix * vec4(c, 1.0);
        #ifdef GRAIN
          // (Never in the child's eye.)
          flat1 = max(flat1, 0.0011 * -mvPosition.z * step(1e-4, flat1)) * smoothstep(0.3, 0.7, -mvPosition.z);
        #else
          mvPosition.z += flat1 * 0.3;
        #endif
        mvPosition.xy += position.xy * flat1;
      #else
        vec4 mvPosition = modelViewMatrix * vec4(c + p, 1.0);
      #endif
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    #endif
  }`;
const FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform vec3 uUp, uDown, uKey, uKeyDir;
  uniform float uTime;
  varying vec3 vN;
  varying vec3 vQ;
  varying vec4 vC;
${SEAM_GLSL}
  void main() {
    #if defined(STREAK)
      if (vC.a < 0.01) discard;
      gl_FragColor = vec4(vC.rgb * vC.a * (vQ.x * 0.5 + 0.5) * 1.4, 1.0);
    #elif defined(HALO1)
      float r = length(vQ.xy);
      if (r > 1.0 || vC.a < 0.004) discard;
      float s = (1.0 - r) * (1.0 - r) * 5.0;
      gl_FragColor = vec4(vC.rgb * vC.a * (floor(s) + step(moonDots(), fract(s))) / 5.0, 1.0);
    #elif defined(GRAIN)
      if (length(vQ.xy) > 1.0) discard;
      // (Each grain is lit on its sunny side.)
      gl_FragColor = vec4(vC.rgb * (vQ.y - vQ.x * 0.4 > -0.25 ? 1.0 : 0.45), 1.0);
      #include <fog_fragment>
    #else
    vec3 N = normalize(vN), V = normalize(cameraPosition - vFogW);
    if (dot(N, V) < 0.0) N = -N;
    float f = dot(N, uKeyDir), g = min(fwidth(f), 0.05) + 0.004;
    vec3 light = mix(uDown, uUp, N.y * 0.5 + 0.5) + uKey * (0.72 * seam(f - 0.05, g) + 0.28 * seam(f - 0.56, g));
    vec3 c = vC.rgb * light;
    #ifndef MOTH
      c = mix(c, c * vec3(0.2, 0.16, 0.26), (1.0 - smoothstep(0.14, 0.32, abs(dot(N, V)))) * 0.6);
    #endif
    #ifdef STONE
      // Light from under them: what holds them up.
      c += vec3(0.32, 0.62, 0.8) * max(0.0, -N.y) * 0.55;
    #endif
    c = mix(c, vC.rgb * (1.5 + 0.5 * dot(N, V)), min(vC.a, 1.0));
    #ifdef MOTH
      c = vC.rgb * (0.9 + 0.5 * step(0.5, abs(vQ.x)));
    #endif
    gl_FragColor = vec4(c, 1.0);
    #include <fog_fragment>
    #endif
  }`;

type Kind = 'stone' | 'lamp' | 'halo' | 'grain' | 'moth' | 'streak';
interface Kit {
  mat: Record<Kind, THREE.ShaderMaterial>;
  geo: Record<Kind, THREE.BufferGeometry>;
}
let kit: Kit | null = null;
export function lifeKit(): Kit {
  if (kit) return kit;
  const mat = (name: Kind, define: string, flat: boolean, o: THREE.ShaderMaterialParameters = {}) =>
    new THREE.ShaderMaterial({ name: `moon-${name}`, uniforms: U({ ...LIFE_U, uLand: MOON_U.uLand }), vertexShader: VERT, fragmentShader: FRAG, fog: true, side: THREE.DoubleSide, defines: { [define]: '', ...(flat ? { FLAT_ON: '' } : {}) }, ...o });
  const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const quad = new THREE.PlaneGeometry(2, 2);
  quad.deleteAttribute('normal');
  quad.deleteAttribute('uv');
  // A stone: a ball knocked about, flat-faced.
  const ball = new THREE.IcosahedronGeometry(1, 1), P = ball.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = 1 + 0.2 * Math.sin(x * 3.1 + 1) * Math.cos(z * 4 + y * 2);
    P.setXYZ(i, x * k, y * k * 0.85, z * k);
  }
  ball.computeVertexNormals();
  ball.deleteAttribute('uv');
  ball.setIndex([...Array(P.count).keys()]);
  const globe = new THREE.SphereGeometry(1, 10, 7);
  globe.deleteAttribute('uv');
  // A moth: two wings of two panes each, half a metre across at size 1; nose along +x.
  const w: number[] = [];
  for (const e of [-1, 1]) w.push(0.2, 0, 0, 0.42, 0, 0.62 * e, -0.05, 0, 0.7 * e, 0.2, 0, 0, -0.05, 0, 0.7 * e, -0.25, 0, 0, 0, 0, 0, -0.2, 0, 0.45 * e, -0.75, 0, 0.3 * e);
  const moth = new THREE.BufferGeometry();
  moth.setAttribute('position', new THREE.Float32BufferAttribute(w, 3));
  moth.setAttribute('normal', new THREE.Float32BufferAttribute(w.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  moth.setIndex([...Array(w.length / 3).keys()]);
  return (kit = {
    mat: { stone: mat('stone', 'STONE', false), lamp: mat('lamp', 'LAMP', false), halo: mat('halo', 'HALO1', true, add), grain: mat('grain', 'GRAIN', true), moth: mat('moth', 'MOTH', false), streak: mat('streak', 'STREAK', true, add) },
    geo: { stone: ball, lamp: globe, halo: quad, grain: quad, moth, streak: quad },
  });
}

type Lists = { iAt: Float32Array; iB: Float32Array; iGo: Float32Array };
const lists = (n: number): Lists => ({ iAt: new Float32Array(n * 4), iB: new Float32Array(n * 4), iGo: new Float32Array(n * 4) });
const ORDER: Record<Kind, number> = { stone: 0, lamp: 0, grain: 0, moth: 0, halo: 3, streak: 1.6 };
export function many(kind: Kind, n: number, A: Lists): THREE.Mesh {
  const K = lifeKit(), base = K.geo[kind], g = new THREE.InstancedBufferGeometry();
  g.index = base.index!.clone();
  for (const k of Object.keys(base.attributes)) g.setAttribute(k, (base.attributes[k] as THREE.BufferAttribute).clone());
  for (const k of ['iAt', 'iB', 'iGo'] as const) g.setAttribute(k, new THREE.InstancedBufferAttribute(A[k], 4).setUsage(THREE.DynamicDrawUsage));
  g.instanceCount = n;
  const o = new THREE.Mesh(g, K.mat[kind]);
  o.name = kind;
  o.frustumCulled = false;
  o.renderOrder = ORDER[kind];
  o.matrixAutoUpdate = false;
  return o;
}

/** A piece's floating stones, its cable's lamps (with their halos) and its moths. */
export function* lives(p: Piece): Generator<THREE.Mesh> {
  if (p.floats.length) {
    const A = lists(p.floats.length);
    p.floats.forEach((f, i) => (A.iAt.set([...f.at, f.phase], i * 4), A.iB.set([f.c.r, f.c.g, f.c.b, f.size], i * 4), A.iGo.set([0, 0, 0, NEVER], i * 4)));
    yield (p.stones = many('stone', p.floats.length, A));
  }
  if (p.buds.length) {
    const A = lists(p.buds.length);
    p.buds.forEach((f, i) => (A.iAt.set([...f.at, 0], i * 4), A.iB.set([f.c.r, f.c.g, f.c.b, f.size], i * 4), A.iGo.set([0, 0, 0, f.lit ? -9 : NEVER], i * 4)));
    p.lampsOn = many('lamp', p.buds.length, A);
    p.halos = many('halo', p.buds.length, A);
    // (Both read the same list of when each was lit.)
    for (const k of ['iAt', 'iB', 'iGo']) p.halos.geometry.setAttribute(k, p.lampsOn.geometry.getAttribute(k));
    yield p.lampsOn;
    yield p.halos;
  }
  if (p.moths.length) {
    const A = lists(p.moths.length);
    p.moths.forEach((f, i) => (A.iAt.set([...f.at, f.phase], i * 4), A.iB.set([f.c.r, f.c.g, f.c.b, f.size], i * 4), A.iGo.set([f.speed, f.round, 0.16, 0], i * 4)));
    yield many('moth', p.moths.length, A);
  }
}

/** Shooting stars, over the child's side of the sky: `mean` the way the trip goes. */
export function falling(mean: number): THREE.Mesh {
  const n = 7, A = lists(n), rng = new RNG(77);
  for (let i = 0; i < n; i++) {
    const a = mean + rng.range(-0.1, 1.5), e = rng.range(0.35, 0.95), down = rng.range(-0.9, -0.35), side = rng.range(-1, 1);
    A.iAt.set([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e), rng.next()], i * 4);
    A.iB.set([1, 1, 1, rng.range(9, 26)], i * 4);
    A.iGo.set([-Math.sin(a) * side, down, Math.cos(a) * side, rng.range(0.25, 0.55)], i * 4);
  }
  return many('streak', n, A);
}

/** Dust thrown up, a grain at a time, in world coordinates; the oldest make room. */
export class Dust {
  static readonly N = 900;
  readonly mesh: THREE.Mesh;
  /** How many grains have flown so far (for the tests). */
  made = 0;
  private i = 0;
  private lo = 1e9;
  private hi = -1;
  constructor() {
    const A = lists(Dust.N);
    for (let i = 0; i < Dust.N; i++) A.iAt[i * 4 + 3] = -NEVER;
    this.mesh = many('grain', Dust.N, A);
  }
  /** One grain from (x, y, z) at (vx, vy, vz) m/s; it stops at height `floor`. */
  go(t: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, floor: number, size: number, tone = 1): void {
    const i = this.i, g = this.mesh.geometry;
    this.i = (i + 1) % Dust.N;
    this.made++;
    (g.attributes.iAt as THREE.BufferAttribute).setXYZW(i, x, y, z, t);
    (g.attributes.iB as THREE.BufferAttribute).setXYZW(i, tone, tone, tone, size);
    (g.attributes.iGo as THREE.BufferAttribute).setXYZW(i, vx, vy, vz, floor);
    this.lo = Math.min(this.lo, i);
    this.hi = Math.max(this.hi, i);
  }
  /** Hand the new ones to the card (only them). */
  flush(): void {
    if (this.hi < 0) return;
    for (const k of ['iAt', 'iB', 'iGo']) {
      const a = this.mesh.geometry.attributes[k] as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4);
      a.needsUpdate = true;
    }
    this.lo = 1e9;
    this.hi = -1;
  }
}

/** One of each, for compiling their shaders behind the title card. */
export const warmLife = (): THREE.Object3D[] => (['stone', 'lamp', 'halo', 'grain', 'moth', 'streak'] as const).map((k) => many(k, 1, lists(1)));
