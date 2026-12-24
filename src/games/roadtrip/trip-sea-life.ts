// Under the sea: what swims, rises and drifts in numbers. Each piece's shoals are one draw, its bubbles another,
// its jellyfish a third; where every one of them is, is worked out in the vertex shader from the clock, so a
// thousand fish cost the processor nothing. A shoal goes out from its home in the reef, round and back; it opens
// round the car and shies from the hand. Bubbles start at the bottom and end at the surface.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { U } from './trip-mat';
import { SEA_U } from './trip-sea-mat';
import type { Piece } from './trip-sea-piece';

const FISH_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  uniform float uTime;
  uniform vec4 uHand;
  attribute vec2 aPart; // 1 a fin, the tail's part of the wag
  attribute vec4 iHome; // where it lives, which way its round lies
  attribute vec4 iWay;  // along, across, up (m), radians a second
  attribute vec4 iOff;  // its own place in the shoal (m), its length
  attribute vec4 iC;    // colour, where in the round
  attribute vec4 iC2;   // second colour, look
  varying vec3 vQ;
  varying vec3 vN;
  varying vec4 vC;
  varying vec4 vC2;
  vec3 way(float a) {
    float r = 1.0 + 0.28 * sin(a * 2.0 + iC.w * 3.0);
    vec2 q = vec2(iWay.x * cos(a) * r, iWay.y * sin(a) * r);
    float c = cos(iHome.w), s = sin(iHome.w);
    return vec3(q.x * c - q.y * s, iWay.z * (0.5 + 0.5 * sin(a * 2.0 + iC.w)), q.x * s + q.y * c);
  }
  void main() {
    float span = max(iWay.x, iWay.y);
    float a = iC.w + uTime * iWay.w - iOff.x / span;
    vec3 p0 = way(a), f = normalize(way(a + sign(iWay.w) * 0.03) - p0 + 1e-5);
    vec3 r = normalize(vec3(-f.z, 0.0, f.x));
    vec3 u = cross(r, f);
    // (They close up on the straight and open in the turns.)
    float open = 0.75 + 0.4 * sin(a * 3.0);
    float own = iOff.x * 7.0 + iOff.z * 5.0;
    vec3 c = iHome.xyz + p0 + r * (iOff.z * open + 0.12 * sin(uTime * 0.9 + own)) + vec3(0.0, iOff.y * open + 0.1 * sin(uTime * 0.7 + own * 1.7), 0.0);
    vec3 w = (modelMatrix * vec4(c, 1.0)).xyz;
    // Round the car (it is at the middle of the scene), and away from the hand.
    vec2 h = fogAtmoCar();
    vec2 q = vec2(dot(w.xz, h), dot(w.xz, vec2(-h.y, h.x)));
    float l = length(q * vec2(0.62, 1.0)) + 1e-3;
    float push = max(0.0, 3.6 - l * 0.55) * step(l, 6.5);
    q += q / l * push;
    w.xz = h * q.x + vec2(-h.y, h.x) * q.y;
    vec3 d = w - uHand.xyz;
    w += normalize(d + 1e-3) * 0.9 * smoothstep(2.6, 0.2, length(d)) * step(0.01, uHand.w);
    float look = iC2.w;
    vec3 b = position;
    b.y *= look < 0.5 ? 0.72 : look < 1.5 ? 1.45 : 1.1;
    b.z += sin(uTime * (7.0 + 3.0 / iOff.w) * 0.6 - b.x * 4.0 + own) * aPart.y * 0.16;
    vQ = vec3(b.xy, aPart.x);
    vN = f * normal.x + u * normal.y + r * normal.z;
    vC = iC;
    vC2 = iC2;
    vec4 mvPosition = viewMatrix * vec4(w + (f * b.x + u * b.y + r * b.z) * iOff.w, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #ifdef USE_FOG
      vFogW = w + (f * b.x + u * b.y + r * b.z) * iOff.w;
    #endif
  }`;
const FISH_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform vec3 uUp, uDown, uKey, uKeyDir;
  varying vec3 vQ;
  varying vec3 vN;
  varying vec4 vC;
  varying vec4 vC2;
  void main() {
    vec3 N = normalize(vN);
    float x = vQ.x, y = vQ.y, look = vC2.w;
    vec3 c = vC.rgb;
    float w = fwidth(x) + 0.004;
    if (vQ.z < 0.5) {
      if (look < 0.5) {
        // Slim: a dark back, a bright side with one line, a pale belly.
        c = mix(c, vC2.rgb, smoothstep(0.02, 0.05, y));
        c = mix(c, vec3(1.0, 0.98, 0.9), smoothstep(-0.03, -0.06, y) * 0.7);
      } else if (look < 1.5) {
        // Tall: upright bands.
        float k = abs(fract((x + 0.5) * 3.2) - 0.5);
        c = mix(vC2.rgb, c, smoothstep(0.17 - w * 2.0, 0.17 + w * 2.0, k));
      } else {
        // Round: a mask over the eye, and a saddle.
        c = mix(c, vC2.rgb, smoothstep(0.25 - w, 0.25 + w, x) * (1.0 - smoothstep(0.38 - w, 0.38 + w, x)) + smoothstep(-0.2 + w, -0.2 - w, x));
      }
      vec2 e = vec2(x - 0.32, y - 0.035);
      float r = length(e);
      c = mix(c, vec3(1.0), 1.0 - smoothstep(0.04, 0.04 + w, r));
      c = mix(c, vec3(0.02, 0.02, 0.05), 1.0 - smoothstep(0.024, 0.024 + w, r));
    } else c = mix(vC2.rgb, c, 0.45);
    float f = dot(N, uKeyDir);
    float hi = step(0.42, f), mid = step(-0.1, f);
    vec3 light = mix(uDown, uUp, N.y * 0.5 + 0.5) * (0.66 + 0.34 * mid) + uKey * (0.35 * mid + 0.65 * hi);
    gl_FragColor = vec4(c * light, 1.0);
    #include <fog_fragment>
  }`;

/** One fish a metre long, its nose along +x. */
function fishBody(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], part: number[] = [], idx: number[] = [];
  const v = (x: number, y: number, z: number, nx: number, ny: number, nz: number, fin: number, wag: number) => (pos.push(x, y, z), nor.push(nx, ny, nz), part.push(fin, wag), pos.length / 3 - 1);
  const R: [number, number, number][] = [[0.5, 0.01, 0.01], [0.36, 0.1, 0.055], [0.1, 0.17, 0.08], [-0.16, 0.12, 0.05], [-0.36, 0.035, 0.015]];
  R.forEach(([x, h, w]) => {
    const t = Math.max(0, 0.3 - x);
    v(x, h, 0, 0.1, 1, 0, 0, t), v(x, 0, w, 0.1, 0.1, 1, 0, t), v(x, -h * 0.9, 0, 0.1, -1, 0, 0, t), v(x, 0, -w, 0.1, 0.1, -1, 0, t);
  });
  for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) {
    const a = i * 4 + k, b = i * 4 + ((k + 1) % 4);
    idx.push(a, a + 4, b + 4, a, b + 4, b);
  }
  const f3 = (P: [number, number][]) => idx.push(...P.map(([x, y]) => v(x, y, 0, 0, 0.3, 1, 1, Math.max(0, 0.3 - x) * 1.25)));
  f3([[-0.32, 0.02], [-0.62, 0.17], [-0.52, 0]]);
  f3([[-0.32, -0.02], [-0.52, 0], [-0.62, -0.17]]);
  f3([[0.18, 0.13], [-0.22, 0.24], [-0.2, 0.08]]);
  f3([[0.0, -0.12], [-0.24, -0.2], [-0.2, -0.07]]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 2));
  g.setIndex(idx);
  return g;
}

// ---- Bubbles: a bright ring and a gleam. From a crack in the ground for ever, or once from the fingers ----
const BUB_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  uniform float uTime;
  attribute vec4 iAt;   // where from; when it left (or how late in its round)
  attribute vec4 iB;    // size, how wide it strays, seconds to the surface, 1: again and again
  attribute vec3 iGo;   // the way it was going when it left (m/s)
  varying vec2 vQ;
  void main() {
    float age = iB.w > 0.5 ? mod(uTime + iAt.w, iB.z) : uTime - iAt.w;
    float on = step(0.0, age) * step(age, iB.z);
    float u = age / iB.z;
    float own = iAt.w * 7.3 + iB.x * 90.0;
    vec3 p = iAt.xyz + iGo * 0.9 * (1.0 - exp(-age / 0.9));
    p.y += age * (0.75 + iB.x * 5.0) * (iB.w > 0.5 ? 1.0 : min(1.0, 0.25 + age * 0.4));
    p.x += (sin(age * 2.6 + own) * 0.4 + sin(own * 3.0)) * iB.y * min(1.0, age);
    p.z += (cos(age * 2.1 + own * 1.3) * 0.4 + sin(own * 5.0)) * iB.y * min(1.0, age);
    float size = iB.x * (0.7 + 0.6 * u) * on * smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.96, 1.0, u));
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    // (Never so small that it is lost, never in the child's eye.)
    size = max(size, 0.0016 * -mvPosition.z * on) * smoothstep(0.35, 0.8, -mvPosition.z);
    mvPosition.xy += position.xy * size * vec2(1.0 + 0.12 * sin(age * 9.0 + own), 1.0);
    vQ = position.xy;
    gl_Position = projectionMatrix * mvPosition;
    #ifdef USE_FOG
      vFogW = (modelMatrix * vec4(p, 1.0)).xyz;
    #endif
  }`;
const BUB_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  varying vec2 vQ;
  void main() {
    float r = length(vQ);
    if (r > 1.0 || vFogW.y > fogAtmo[0].w) discard;
    float w = fwidth(r);
    float ring = smoothstep(0.72 - w, 0.72 + w, r);
    float gleam = 1.0 - smoothstep(0.2, 0.2 + w, length(vQ - vec2(-0.34, 0.38)));
    float low = smoothstep(0.42, 0.42 + w, r) * step(vQ.y, -0.15) * 0.4;
    vec4 air = atmoAir(vFogW);
    gl_FragColor = vec4(mix(fogAtmo[2].xyz, vec3(1.0), 0.55 + 0.45 * gleam), max(max(ring * 0.75, gleam), 0.12 + low) * (1.0 - air.a));
  }`;

// ---- Motes: the small stuff that drifts in all sea water, and shows how fast the car goes ----
const MOTE_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  uniform float uTime;
  attribute vec4 iAt;
  varying vec2 vQ;
  varying float vA;
  void main() {
    const float B = 24.0;
    vec3 here = moteBase();
    vec3 p = mod(iAt.xyz * B + vec3(uTime * 0.12, uTime * -0.05, uTime * 0.07) + vec3(-here.x, here.y, -here.z), B) - 0.5 * B;
    vec4 mvPosition = viewMatrix * vec4(p, 1.0);
    float z = -mvPosition.z;
    vA = smoothstep(1.6, 3.0, z) * smoothstep(12.0, 7.0, z) * step(p.y, here.y - 0.1);
    mvPosition.xy += position.xy * (0.011 + 0.014 * iAt.w) * step(0.01, vA);
    vQ = position.xy;
    gl_Position = projectionMatrix * mvPosition;
    #ifdef USE_FOG
      vFogW = p;
    #endif
  }`;
const MOTE_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  varying vec2 vQ;
  varying float vA;
  void main() {
    if (length(vQ) > 1.0) discard;
    gl_FragColor = vec4(mix(fogAtmo[2].xyz, vec3(1.0), 0.6), vA * 0.6);
  }`;

// ---- Jellyfish: a bell that shuts and glides, ribbons after it; lit from inside ----
const JELLY_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  uniform float uTime;
  attribute vec2 aPart; // how far down the bell (0..1) or the ribbon (1..2), which ribbon
  attribute vec4 iAt;   // home, how late
  attribute vec4 iB;    // size, how far it goes up and down, colour's lead, its beat
  attribute vec3 iC;
  varying vec3 vC;
  varying vec3 vN;
  varying vec2 vP;
  varying float vBeat;
  void main() {
    float t = uTime * iB.w + iAt.w;
    float beat = sin(t);
    float shut = 0.5 + 0.5 * beat;
    vec3 p = position;
    float d = aPart.x;
    if (d <= 1.0) {
      p.xz *= 1.0 - 0.34 * shut * d * d;
      p.y *= 1.0 + 0.22 * shut;
    } else {
      float k = d - 1.0;
      p.xz *= 1.0 - 0.3 * shut;
      p.x += sin(t - k * 5.0 + aPart.y) * 0.3 * k;
      p.z += cos(t * 0.8 - k * 4.0 + aPart.y * 1.7) * 0.3 * k;
    }
    vec3 c = iAt.xyz;
    c.y += iB.y * sin(uTime * 0.05 + iAt.w * 3.0) + iB.x * 0.35 * sin(t - 1.0);
    c.x += sin(uTime * 0.04 + iAt.w) * 1.5;
    p = c + p * iB.x;
    vC = iC;
    vN = normal;
    vP = aPart;
    vBeat = shut;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #ifdef USE_FOG
      vFogW = (modelMatrix * vec4(p, 1.0)).xyz;
    #endif
  }`;
const JELLY_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  varying vec3 vC;
  varying vec3 vN;
  varying vec2 vP;
  varying float vBeat;
  void main() {
    vec3 V = normalize(cameraPosition - vFogW);
    float turn = abs(dot(normalize(vN), V));
    float rim = 1.0 - smoothstep(0.18, 0.42, turn);
    float band = vP.x <= 1.0 ? smoothstep(0.86, 0.88, vP.x) : 0.0;
    float spots = vP.x <= 1.0 ? step(0.8, sin(vP.y * 8.0) * 0.5 + 0.5) * step(0.3, vP.x) * step(vP.x, 0.78) : 0.0;
    float heart = vP.x < 0.45 ? 1.0 - vP.x / 0.45 : 0.0;
    vec3 c = vC * (0.7 + 0.5 * vBeat) + vec3(1.0, 0.92, 0.85) * (0.6 * band + 0.3 * rim + 0.45 * spots + 0.35 * heart * vBeat);
    float a = vP.x <= 1.0 ? 0.5 + 0.4 * max(rim, max(band, spots)) + 0.25 * heart : 0.7 * (1.0 - (vP.x - 1.0) * 0.75);
    vec4 air = atmoAir(vFogW);
    gl_FragColor = vec4(mix(c, air.rgb, air.a * 0.75), a * (1.0 - air.a * 0.8));
  }`;
function jellyBody(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], part: number[] = [], idx: number[] = [];
  const N = 14, M = 6;
  for (let i = 0; i <= M; i++) for (let j = 0; j <= N; j++) {
    const u = i / M, a = u * 1.75, b = (j / N) * Math.PI * 2, r = Math.sin(a), y = Math.cos(a) * 0.8;
    pos.push(Math.cos(b) * r, y, Math.sin(b) * r), nor.push(Math.cos(b) * r, Math.cos(a), Math.sin(b) * r), part.push(u, b);
  }
  for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) {
    const k = i * (N + 1) + j;
    idx.push(k, k + N + 1, k + N + 2, k, k + N + 2, k + 1);
  }
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2, q = k % 3 ? 0.85 : 0.3, L = k % 3 ? 2.1 : 1.5, w = k % 3 ? 0.025 : 0.13, S = 6;
    for (let i = 0; i <= S; i++) for (const e of [-1, 1]) {
      const u = i / S;
      pos.push(Math.cos(a) * q - Math.sin(a) * w * e * (1 - u * 0.7), -0.1 - u * L, Math.sin(a) * q + Math.cos(a) * w * e * (1 - u * 0.7)), nor.push(Math.cos(a), 0.2, Math.sin(a)), part.push(1.001 + u, k * 1.3);
    }
    const o = pos.length / 3 - (S + 1) * 2;
    for (let i = 0; i < S; i++) idx.push(o + i * 2, o + i * 2 + 1, o + i * 2 + 3, o + i * 2, o + i * 2 + 3, o + i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 2));
  g.setIndex(idx);
  return g;
}

interface Kit {
  fish: THREE.ShaderMaterial;
  bubble: THREE.ShaderMaterial;
  mote: THREE.ShaderMaterial;
  jelly: THREE.ShaderMaterial;
  fishG: THREE.BufferGeometry;
  quadG: THREE.BufferGeometry;
  jellyG: THREE.BufferGeometry;
}
let kit: Kit | null = null;
export function lifeKit(): Kit {
  if (kit) return kit;
  // (The vertex shaders want two of the air's numbers: which way the car goes, and where it is.)
  const ATMO_V = 'uniform vec4 fogAtmo[8];\nvec2 fogAtmoCar() { return fogAtmo[7].xy; }\nvec3 moteBase() { return vec3(fogAtmo[3].x, fogAtmo[0].w, fogAtmo[3].y); }\n';
  const mat = (name: string, v: string, f: string, o: THREE.ShaderMaterialParameters = {}) =>
    new THREE.ShaderMaterial({ name: `sea-${name}`, uniforms: U({ uHand: SEA_U.uHand }), vertexShader: v.replace('uniform float uTime;', () => `uniform float uTime;\n${ATMO_V}`), fragmentShader: f, fog: true, side: THREE.DoubleSide, ...o });
  const quadG = new THREE.PlaneGeometry(2, 2);
  quadG.deleteAttribute('normal');
  quadG.deleteAttribute('uv');
  const clear = { transparent: true, depthWrite: false };
  return (kit = { fish: mat('fish', FISH_VERT, FISH_FRAG), bubble: mat('bubble', BUB_VERT, BUB_FRAG, clear), mote: mat('mote', MOTE_VERT, MOTE_FRAG, clear), jelly: mat('jelly', JELLY_VERT, JELLY_FRAG, clear), fishG: fishBody(), quadG, jellyG: jellyBody() });
}

function many(base: THREE.BufferGeometry, n: number, A: Record<string, [Float32Array, number]>, usage: THREE.Usage = THREE.StaticDrawUsage): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  // (The body is shared, but each geometry holds its own copy of the list: letting one go must not take the others' with it.)
  g.index = base.index!.clone();
  for (const k of Object.keys(base.attributes)) g.setAttribute(k, (base.attributes[k] as THREE.BufferAttribute).clone());
  for (const k of Object.keys(A)) g.setAttribute(k, new THREE.InstancedBufferAttribute(A[k][0], A[k][1]).setUsage(usage));
  g.instanceCount = n;
  return g;
}
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, order: number) => {
  const o = new THREE.Mesh(g, m);
  o.frustumCulled = false;
  o.renderOrder = order;
  o.matrixAutoUpdate = false;
  return o;
};

/** All the shoals of a piece, one draw. */
export function shoals(p: Piece): THREE.Mesh | null {
  const n = p.shoals.reduce((a, s) => a + s.n, 0);
  if (!n) return null;
  const home = new Float32Array(n * 4), way = new Float32Array(n * 4), off = new Float32Array(n * 4), c = new Float32Array(n * 4), c2 = new Float32Array(n * 4);
  const rng = p.rng(77);
  let k = 0;
  for (const s of p.shoals) {
    // (A shoal is a long egg: as many abreast as keeps them `room` apart.)
    const R = s.room * Math.cbrt(s.n) * 0.62;
    for (let i = 0; i < s.n; i++, k += 4) {
      home.set([s.home[0], s.home[1], s.home[2], s.yaw], k);
      way.set([s.along, s.across, s.up, s.speed], k);
      const a = rng.range(0, 6.283), z = rng.range(-1, 1), r = Math.cbrt(rng.next()), q = Math.sqrt(1 - z * z);
      off.set([z * r * R * 1.9, q * Math.sin(a) * r * R * 0.55, q * Math.cos(a) * r * R, s.size * rng.range(0.8, 1.2)], k);
      c.set([s.c.r, s.c.g, s.c.b, s.phase], k);
      c2.set([s.c2.r, s.c2.g, s.c2.b, s.look], k);
    }
  }
  return mesh(many(lifeKit().fishG, n, { iHome: [home, 4], iWay: [way, 4], iOff: [off, 4], iC: [c, 4], iC2: [c2, 4] }), lifeKit().fish, 0);
}
/** All the bubbles rising from the ground of a piece, one draw. */
export function vents(p: Piece): THREE.Mesh | null {
  const n = p.vents.reduce((a, s) => a + s.n, 0);
  if (!n) return null;
  const at = new Float32Array(n * 4), b = new Float32Array(n * 4), go = new Float32Array(n * 3);
  const rng = p.rng(78);
  let k = 0;
  for (const v of p.vents)
    for (let i = 0; i < v.n; i++, k += 4) {
      const size = v.size * rng.range(0.45, 1.25), T = v.deep / (0.75 + size * 5);
      // (In little runs, as they come: a few close after each other, then a gap.)
      at.set([v.at[0], v.at[1], v.at[2], (Math.floor(rng.next() * 5) / 5 + rng.range(0, 0.09)) * T], k);
      b.set([size, 0.1 + v.deep * 0.018, T, 1], k);
    }
  return mesh(many(lifeKit().quadG, n, { iAt: [at, 4], iB: [b, 4], iGo: [go, 3] }), lifeKit().bubble, 2.5);
}
export function jellies(p: Piece): THREE.Mesh | null {
  const n = p.jellies.length;
  if (!n) return null;
  const at = new Float32Array(n * 4), b = new Float32Array(n * 4), c = new Float32Array(n * 3);
  p.jellies.forEach((j, i) => {
    at.set([j.at[0], j.at[1], j.at[2], j.phase], i * 4);
    b.set([j.size, j.up, 0, 1.5 / Math.sqrt(Math.max(0.3, j.size))], i * 4);
    c.set([j.c.r, j.c.g, j.c.b], i * 3);
  });
  return mesh(many(lifeKit().jellyG, n, { iAt: [at, 4], iB: [b, 4], iC: [c, 3] }), lifeKit().jelly, 2.6);
}
export function motes(): THREE.Mesh {
  const n = 420, at = new Float32Array(n * 4), rng = new RNG(5);
  for (let i = 0; i < n * 4; i++) at[i] = rng.next();
  return mesh(many(lifeKit().quadG, n, { iAt: [at, 4] }), lifeKit().mote, 2.7);
}

/** Bubbles let go one at a time (from the fingers, the tailpipe, a thing touched), in world coordinates; the oldest make room. */
export class Stream {
  static readonly N = 220;
  readonly mesh: THREE.Mesh;
  /** How many have been let go so far (for the tests). */
  made = 0;
  private i = 0;
  private g: THREE.InstancedBufferGeometry;
  constructor() {
    const N = Stream.N;
    const b = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) b[i * 4 + 2] = 1;
    const at = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) at[i * 4 + 3] = -1e4;
    this.g = many(lifeKit().quadG, N, { iAt: [at, 4], iB: [b, 4], iGo: [new Float32Array(N * 3), 3] }, THREE.DynamicDrawUsage);
    this.mesh = mesh(this.g, lifeKit().bubble, 2.5);
  }
  /** One bubble at (x, y, z), `size` metres, `deep` under the surface, going (vx, vy, vz) as it leaves. */
  go(t: number, x: number, y: number, z: number, size: number, deep: number, vx = 0, vy = 0, vz = 0): void {
    const i = this.i;
    this.i = (i + 1) % Stream.N;
    this.made++;
    const at = this.g.attributes.iAt as THREE.InstancedBufferAttribute, b = this.g.attributes.iB as THREE.InstancedBufferAttribute, go = this.g.attributes.iGo as THREE.InstancedBufferAttribute;
    at.setXYZW(i, x, y, z, t);
    b.setXYZW(i, size, 0.12, deep / (0.75 + size * 5) + 1.2, 0);
    go.setXYZ(i, vx, vy, vz);
    at.needsUpdate = b.needsUpdate = go.needsUpdate = true;
  }
}

/** One of each, for compiling their shaders behind the title card. */
export function warmLife(): THREE.Object3D[] {
  const K = lifeKit(), f = (n: number) => new Float32Array(n);
  return [
    mesh(many(K.fishG, 1, { iHome: [f(4), 4], iWay: [f(4).fill(1), 4], iOff: [f(4).fill(1), 4], iC: [f(4), 4], iC2: [f(4), 4] }), K.fish, 0),
    mesh(many(K.quadG, 1, { iAt: [f(4), 4], iB: [f(4).fill(1), 4], iGo: [f(3), 3] }), K.bubble, 0),
    mesh(many(K.jellyG, 1, { iAt: [f(4), 4], iB: [f(4).fill(1), 4], iC: [f(3), 3] }), K.jelly, 0),
  ];
}
