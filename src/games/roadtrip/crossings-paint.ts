// The bridge's painted materials: riveted steel under old paint and rust, laced
// members and a lattice railing cut out of their faces (dithered where they get
// thin, like pixel art), concrete with water stains, and the river.
//
// Steel faces carry their kind and member-local coordinates in `uv`:
// uv.x = metres along the member, uv.y = kind * 2 + (0..1 across the face).
// Everything is built in the bridge's own frame (x along the road from the
// middle of the bridge, y up, z to the passenger side), so `position` is small
// and the noise is steady.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { WATER } from './route';
import { waterU } from './water';

/** Face kinds for the steel. */
export const K = { riveted: 0, laced: 1, edge: 2, gusset: 3, lattice: 4, plain: 5, plate: 6 } as const;
/** Face widths the shader assumes for each kind (metres across the face). */
export const W = { riveted: 0.34, laced: 0.26, gusset: 0.7, lattice: 0.8 };

export const COMMON = /* glsl */ `
  varying vec2 vSt;
  varying vec3 vL;
  float bh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float bn(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(bh(i), bh(i + vec2(1, 0)), f.x), mix(bh(i + vec2(0, 1)), bh(i + vec2(1, 1)), f.x), f.y);
  }
  float bayer(vec2 p) {
    int i = int(mod(p.y, 4.0)) * 4 + int(mod(p.x, 4.0));
    float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
    return (m[i] + 0.5) / 16.0;
  }
  // How much of a thin bar covers this pixel: never thinner than a pixel, dithered below that.
  float bar(float dist, float halfW) {
    float fw = max(fwidth(dist), 1e-5);
    return clamp((halfW - dist) / fw + 0.5, 0.0, 1.0) * min(1.0, halfW * 2.0 / fw);
  }`;

export function withLocal(sh: THREE.WebGLProgramParametersWithUniforms): void {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vSt;\nvarying vec3 vL;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSt = uv;\nvL = position;');
}

const STEEL_FRAG = /* glsl */ `
  {
    float kind = floor(vSt.y * 0.5 + 1e-3);
    float v = clamp(vSt.y - kind * 2.0, 0.0, 1.0);
    float u = vSt.x;
    vec3 paint = uPaint;
    float m1 = bn(vec2(u * 2.3, v * 2.0 + kind * 5.0 + vL.z));
    float m2 = bn(vec2(u * 13.0, v * 11.0 + kind * 3.0 + vL.y * 4.0));
    // Old paint, chalky and uneven.
    vec3 col = paint * (0.8 + 0.28 * m1 + 0.16 * (m2 - 0.5));
    // Rust: blooms where the paint has gone, darker at their hearts.
    float rp = bn(vec2(u * 1.6 + 13.0, v * 1.4 + kind + vL.y * 0.7)) * 0.62 + bn(vec2(u * 6.5, v * 5.0 + vL.z * 3.0 + vL.y * 2.0)) * 0.38;
    float e = min(v, 1.0 - v);
    // Rust gathers along the edges and seams, where water sits.
    rp += (1.0 - smoothstep(0.0, 0.22, e)) * 0.16 * bn(vec2(u * 3.0, kind));
    float rust = smoothstep(0.64 - uRust, 0.8 - uRust, rp);
    vec3 rc = mix(vec3(0.5, 0.27, 0.13), vec3(0.66, 0.38, 0.17), m2);
    rc = mix(rc, vec3(0.3, 0.16, 0.1), smoothstep(0.8 - uRust, 0.95, rp));
    col = mix(col, rc, rust);
    // Streaks: rust run down the faces from every joint and rivet.
    float sx = (vL.x + vL.z) * 16.0;
    float sk = bn(vec2(sx, vL.y * 0.4 + 7.0)) * bn(vec2(sx * 0.21 + 3.0, vL.y * 0.15));
    col = mix(col, mix(vec3(0.58, 0.34, 0.17), vec3(0.4, 0.22, 0.12), m1), smoothstep(0.34, 0.62, sk) * (0.45 + uRust));
    // A dark line at every edge: the painted outline.
    if (kind < 3.5 || kind > 4.5) col *= mix(0.58, 1.0, smoothstep(0.0, 0.07, e));
    if (kind == 0.0 || kind == 3.0) {
      // Rivets: rows along the member (or a grid on gusset plates), each a little dome lit from above.
      float wd = kind == 0.0 ? ${W.riveted.toFixed(2)} : ${W.gusset.toFixed(2)};
      float sp = kind == 0.0 ? 0.11 : 0.095;
      vec2 q = vec2((fract(u / sp) - 0.5) * sp, 0.0);
      float vm = v * wd;
      if (kind == 0.0) q.y = (v < 0.5 ? vm - 0.06 : vm - (wd - 0.06));
      else q.y = (fract(vm / sp) - 0.5) * sp;
      bool inPlate = kind == 0.0 || (vm > 0.07 && vm < wd - 0.07 && u > 0.07 && u < wd - 0.07);
      float r = length(q);
      if (inPlate && r < 0.019) {
        col *= 1.1 + 0.3 * clamp(q.y / 0.019, -1.0, 1.0);
      } else if (inPlate && r < 0.026) col *= 0.7;
    }
    if (kind == 1.0) {
      // Laced member: two channels at the edges, a zigzag of flat bars between.
      if (v > 0.2 && v < 0.8) {
        float z = abs(fract(u / 0.3) * 2.0 - 1.0);
        float d1 = abs(v - (0.2 + 0.6 * z)) * ${W.laced.toFixed(2)};
        float d2 = abs(v - (0.8 - 0.6 * z)) * ${W.laced.toFixed(2)};
        float cov = max(bar(d1 * 0.7, 0.02), bar(d2 * 0.7, 0.02));
        if (cov < bayer(gl_FragCoord.xy)) discard;
        col *= 0.9;
      } else col *= (v < 0.2 ? mix(0.6, 1.0, smoothstep(0.0, 0.05, v)) * mix(1.0, 0.75, smoothstep(0.12, 0.2, v)) : mix(0.6, 1.0, smoothstep(1.0, 0.95, v)) * mix(1.0, 0.75, smoothstep(0.88, 0.8, v)));
    }
    if (kind == 4.0) {
      // Lattice railing: two families of diagonal flats between rails, a post every two metres.
      float vm = v * ${W.lattice.toFixed(2)};
      float a = abs(fract((u + vm) / 0.24) - 0.5) * 0.24 * 0.707;
      float b = abs(fract((u - vm) / 0.24) - 0.5) * 0.24 * 0.707;
      float rail = max(bar(abs(vm - 0.77), 0.035), bar(abs(vm - 0.03), 0.03));
      float post = bar(abs(fract(u / 2.0 + 0.5) - 0.5) * 2.0, 0.035);
      float cov = max(max(bar(a, 0.01), bar(b, 0.01)), max(rail, post));
      if (cov < bayer(gl_FragCoord.xy)) discard;
      col *= rail > 0.5 ? 1.08 : 0.92;
    }
    if (kind == 6.0) col = mix(vec3(0.2, 0.19, 0.18), rc * 0.6, rust * 0.6) * (0.85 + 0.3 * m2);
    diffuseColor.rgb *= col;
  }`;

const CONCRETE_FRAG = /* glsl */ `
  {
    vec2 p = vec2(vL.x + vL.z, vL.y);
    vec3 col = uConcrete * (0.84 + 0.22 * bn(p * 1.1) + 0.14 * (bn(p * 7.0) - 0.5));
    // Board-form lines every 40 cm, and the odd chip.
    col *= 1.0 - 0.1 * bar(abs(fract(vL.y / 0.4) - 0.5) * 0.4 - 0.19, 0.008);
    col *= 1.0 - 0.18 * step(0.93, bn(p * 5.0 + 9.0));
    // Long stains down the faces, rust bled from the bearings near the top.
    float st = smoothstep(0.5, 0.85, bn(vec2(p.x * 2.6, p.y * 0.22 + 3.0)));
    col *= 1.0 - 0.28 * st;
    col = mix(col, vec3(0.55, 0.36, 0.22), smoothstep(-2.6, -0.6, vL.y) * smoothstep(0.55, 0.8, bn(vec2(p.x * 4.0, p.y * 0.4))) * 0.5);
    // Wet and green at the water line.
    float wet = smoothstep(${(WATER + 1.4).toFixed(2)}, ${(WATER + 0.2).toFixed(2)}, vL.y);
    col = mix(col, col * vec3(0.5, 0.55, 0.5), wet);
    col = mix(col, vec3(0.24, 0.3, 0.16), smoothstep(${(WATER + 0.7).toFixed(2)}, ${(WATER + 0.1).toFixed(2)}, vL.y) * bn(p * 3.0) * 0.8);
    diffuseColor.rgb *= col;
  }`;

/** Old bridge paints: faded green, battleship grey, red oxide, aluminium. */
const PAINTS: [number, number, number, number][] = [
  [0.46, 0.52, 0.45, 0.16],
  [0.5, 0.53, 0.55, 0.12],
  [0.52, 0.32, 0.25, 0.2],
  [0.6, 0.6, 0.57, 0.22],
  [0.42, 0.47, 0.42, 0.28],
  [0.7, 0.72, 0.72, 0.06],
];

const steelCache = new Map<number, THREE.MeshLambertMaterial>();
/** The steel for a bridge (one per paint; shared by every strip). */
export function steel(paint: number): THREE.MeshLambertMaterial {
  const i = ((paint % PAINTS.length) + PAINTS.length) % PAINTS.length;
  let m = steelCache.get(i);
  if (m) return m;
  const [r, g, b, rust] = PAINTS[i];
  m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.FrontSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPaint = { value: new THREE.Color(r, g, b) };
    sh.uniforms.uRust = { value: rust };
    withLocal(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uPaint;\nuniform float uRust;\n${COMMON}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${STEEL_FRAG}`);
  };
  // (One program for every paint: the colour is a uniform.)
  m.customProgramCacheKey = () => 'bridge-steel';
  steelCache.set(i, m);
  return m;
}

export const CONCRETE = new THREE.MeshLambertMaterial({ color: 0xffffff });
CONCRETE.onBeforeCompile = (sh) => {
  sh.uniforms.uConcrete = { value: new THREE.Color(0.66, 0.63, 0.58) };
  withLocal(sh);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform vec3 uConcrete;\n${COMMON}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${CONCRETE_FRAG}`);
};

// ---- The river ------------------------------------------------------------------------

/** Shared by every river and its reeds: time (set each frame). The colours come from the water (waterU). */
export const river = {
  time: { value: 0 },
};

/**
 * The current, drawn over the water sheet (water.ts) under a bridge. No colour of
 * its own: the same water as the lakes (2% Fresnel looking down, a mirror at a
 * glance, the sky's own colours, sharp sun glints), only its ripples flow
 * downstream. Two phases of the wave texture slide along the current, offset by
 * half a period and cross-faded, so the flow never visibly resets; where the
 * sheet beneath shows still ripples, this one lays moving ones over it, weighted
 * by Fresnel. A few soft foam threads trail downstream. uv is metres (x across
 * the river, y downstream); `aFade` fades it out at the plane's edges.
 */
export const WATER_MAT: THREE.Material = new THREE.ShaderMaterial({
  uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), {
    uTime: river.time,
    uHor: waterU.uHor,
    uTop: waterU.uTop,
    uLight: waterU.uLight,
    uSunDir: waterU.uSunDir,
    uGlint: waterU.uGlint,
    uRough: waterU.uRough,
    uNight: waterU.uNight,
    uIce: waterU.uIce,
    uWaves: waterU.uWaves,
  }),
  vertexShader: /* glsl */ `
    attribute float aFade;
    varying float vFade;
    varying vec2 vSt;
    varying vec3 vScene;
    #include <fog_pars_vertex>
    void main() {
      vSt = uv;
      vFade = aFade;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vScene = wp.xyz;
      vec4 mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
  fragmentShader: /* glsl */ `
    uniform float uTime, uIce, uRough, uNight;
    uniform vec3 uHor, uTop, uLight, uSunDir, uGlint;
    uniform sampler2D uWaves;
    varying float vFade;
    varying vec3 vScene;
    ${COMMON.replace('varying vec2 vSt;', '').replace('varying vec3 vL;', '')}
    varying vec2 vSt;
    #include <fog_pars_fragment>
    vec2 slope(vec2 q) { return texture2D(uWaves, q).xy - 0.5; }
    void main() {
      vec2 st = vSt;
      vec3 toCam = cameraPosition - vScene;
      float dist = length(toCam);
      vec3 V = toCam / dist;
      vec2 fw = fwidth(st);
      float px = max(fw.x, fw.y);
      float fine = 1.0 - smoothstep(0.04, 0.3, px);
      // Two-phase flow: each phase slides downstream for a period, then fades as the other takes over.
      float T = uTime * 0.25;
      float ph0 = fract(T), ph1 = fract(T + 0.5);
      float w0 = 1.0 - abs(ph0 * 2.0 - 1.0);
      float sp = 1.4;
      vec2 a0 = slope(st / vec2(3.2, 5.5) - vec2(0.0, ph0 * sp) + 0.13);
      vec2 a1 = slope(st / vec2(3.2, 5.5) - vec2(0.0, ph1 * sp) + 0.61);
      vec2 b0 = slope(st / vec2(1.1, 1.7) - vec2(0.0, ph0 * sp * 2.2) + 0.37);
      vec2 b1 = slope(st / vec2(1.1, 1.7) - vec2(0.0, ph1 * sp * 2.2) + 0.83);
      vec2 g = mix(a1, a0, w0) * 0.6 + mix(b1, b0, w0) * 0.45 * (0.3 + 0.7 * fine);
      g *= (0.3 + uRough * 0.5) * (1.0 - uIce);
      vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
      float ndv = max(dot(n, V), 0.0);
      float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
      vec3 R = reflect(-V, n);
      R.y = abs(R.y);
      vec3 refl;
      #ifdef USE_FOG
        refl = fogAtmo[7].y > 0.0 ? atmoSky(R) : mix(uHor, uTop, pow(R.y, 0.5));
      #else
        refl = mix(uHor, uTop, pow(R.y, 0.5));
      #endif
      // The banks and trees mirrored at a glance: darker low in the reflection.
      refl = mix(refl, vec3(0.03, 0.045, 0.025) * uLight * 1.6, (1.0 - smoothstep(0.02, 0.18, R.y)) * 0.55);
      float sd = max(dot(R, uSunDir), 0.0);
      vec3 glint = uGlint * (pow(sd, 380.0) * 6.0 + pow(sd, 60.0) * 0.08) * (1.0 - uIce) * smoothstep(-0.02, 0.06, uSunDir.y);
      // Soft foam threads drawn out by the current.
      float th = bn(vec2(st.x * 1.7, (st.y - uTime * 1.2) * 0.09)) * 0.65 + bn(vec2(st.x * 5.0, (st.y - uTime * 1.25) * 0.3)) * 0.35;
      float foam = smoothstep(0.72, 0.9, th) * 0.35 * fine;
      vec3 foamC = vec3(0.82, 0.86, 0.88) * uLight;
      float k = (1.0 - uIce) * vFade;
      float gl = min(dot(glint, vec3(0.33)), 1.0);
      float a = clamp(fres * 0.85 + gl + foam, 0.0, 1.0);
      vec3 c = (refl * fres * 0.85 + glint + foamC * foam) / max(a, 1e-3);
      a *= k;
      if (a < 0.004) discard;
      gl_FragColor = vec4(c, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
  fog: true,
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -4,
});

// ---- Reeds -------------------------------------------------------------------------------

export const REED_CELLS = 4;
/** Painted reed clumps: rushes, cattails with brown heads, tall pale reeds with plumes. */
export function reedAtlas(): THREE.CanvasTexture {
  const S = 96;
  const cv = document.createElement('canvas');
  cv.width = S * REED_CELLS;
  cv.height = S * 2;
  const c = cv.getContext('2d')!;
  const rng = new RNG(4242);
  const pals = [
    ['#3c4a22', '#5c6e2c', '#7e8e3a', '#a8b058'],
    ['#44502a', '#66763a', '#8a9448', '#b8b46c'],
    ['#55502e', '#7c7440', '#a89a58', '#d4c48a'],
    ['#38462a', '#566a34', '#768a42', '#9cae5a'],
  ];
  for (let v = 0; v < REED_CELLS; v++) {
    const ox = v * S;
    const pal = pals[v];
    const blades = 30 + rng.int(0, 16);
    for (let b = 0; b < blades; b++) {
      const x0 = ox + S / 2 + rng.range(-18, 18);
      const lean = rng.range(-0.35, 0.35);
      const h = rng.range(0.55, 1) * (S * 2 - 8);
      const x1 = x0 + lean * h * 0.4;
      const y1 = S * 2 - h;
      c.strokeStyle = pal[Math.min(3, Math.floor(rng.next() * 3) + (h > S * 1.5 ? 1 : 0))];
      c.lineWidth = rng.range(1, 2.2);
      c.beginPath();
      c.moveTo(x0, S * 2);
      c.quadraticCurveTo(x0 + lean * h * 0.08, S * 2 - h * 0.55, x1, y1);
      c.stroke();
      if (v === 1 && rng.chance(0.25)) {
        // Cattail: a fat brown head below the tip.
        c.fillStyle = rng.chance(0.5) ? '#5a3a22' : '#6e4a2a';
        c.fillRect(Math.round(x1 - 2), Math.round(y1 + 6), 4, 12);
        c.fillStyle = '#8a6440';
        c.fillRect(Math.round(x1 - 2), Math.round(y1 + 6), 1, 10);
      }
      if (v === 2 && rng.chance(0.3)) {
        // A feathery plume.
        c.fillStyle = rng.chance(0.5) ? '#d8c8a0' : '#c4b08a';
        for (let k = 0; k < 8; k++) c.fillRect(Math.round(x1 + rng.range(-3, 3)), Math.round(y1 + rng.range(-2, 10)), 2, 2);
      }
    }
    c.fillStyle = pal[0];
    c.globalAlpha = 0.85;
    c.beginPath();
    c.ellipse(ox + S / 2, S * 2 - 3, 20, 6, 0, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Reeds sway with `river.time`; the atlas cell is per instance (aCell). */
export function reedMaterial(map: THREE.Texture): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = river.time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aCell;\nuniform float uTime;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = vec2((uv.x + aCell) / ${REED_CELLS.toFixed(1)}, uv.y);\n#endif`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 rp0 = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float sway = sin(uTime * 1.3 + rp0.x * 0.4 + rp0.z * 0.23) * 0.6 + sin(uTime * 2.7 + rp0.z * 0.9) * 0.25;
        transformed.x += sway * 0.07 * uv.y * uv.y;
        transformed.z += sway * 0.04 * uv.y * uv.y;`,
      );
  };
  return m;
}
