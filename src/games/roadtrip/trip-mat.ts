// What a special trip's world is painted with (trips.ts): one material for everything solid, one for
// everything that glows, one for still water and one for falling water, so a whole hall of rock, houses
// and lamps is a handful of draws.
//
// - SOLID: flat tones with stippled seams (as the arm and the cabin are inked, ink.ts), strata and cracks
//   drawn in the rock, an ink line round every built face and along every rounded edge. The lamps' light is
//   not worked out here: it is laid into the geometry when it is built (trip-geo.ts), so a hundred lamps
//   cost nothing. The car's own headlamps are the one light that moves.
// - GLOW: halos, sparks, shafts of light and pools of it on the road, all added on.
// - Everything fades into the shared air (fog.ts).
import * as THREE from 'three';
import './fog';
import { RNG } from '../../engine/rng';

/** A tiling 256² noise (RGBA8): soft clouds, finer grain, thin crack lines, and an even stipple. */
function noiseTexture(): THREE.DataTexture {
  const N = 256;
  const r = new RNG(60217);
  const lat = (cells: number) => {
    const v = new Float32Array(cells * cells);
    for (let i = 0; i < v.length; i++) v[i] = r.next();
    return (x: number, y: number) => {
      const fx = (x / N) * cells;
      const fy = (y / N) * cells;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const u = fx - ix;
      const w = fy - iy;
      const a = u * u * (3 - 2 * u);
      const b = w * w * (3 - 2 * w);
      const at = (p: number, q: number) => v[(((q % cells) + cells) % cells) * cells + (((p % cells) + cells) % cells)];
      return (at(ix, iy) * (1 - a) + at(ix + 1, iy) * a) * (1 - b) + (at(ix, iy + 1) * (1 - a) + at(ix + 1, iy + 1) * a) * b;
    };
  };
  const A = [lat(4), lat(9), lat(19), lat(40)];
  const B = [lat(23), lat(51), lat(101)];
  const C = [lat(6), lat(13), lat(29)];
  const px = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const o = (y * N + x) * 4;
      px[o] = 255 * (A[0](x, y) * 0.5 + A[1](x, y) * 0.27 + A[2](x, y) * 0.15 + A[3](x, y) * 0.08);
      px[o + 1] = 255 * (B[0](x, y) * 0.5 + B[1](x, y) * 0.3 + B[2](x, y) * 0.2);
      // Cracks: where a cloud crosses its middle, a thin line.
      const c = C[0](x, y) * 0.55 + C[1](x, y) * 0.3 + C[2](x, y) * 0.15;
      px[o + 2] = 255 * Math.min(1, Math.abs(c - 0.5) * 14);
      px[o + 3] = 255 * r.next();
    }
  const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** What the trip tells every material each frame. */
export const TRIP = {
  uNoise: { value: null as THREE.Texture | null },
  uTime: { value: 0 },
  /** The fill: from above and from below, and the key light with the way toward it. */
  uUp: { value: new THREE.Color(0.2, 0.25, 0.35) },
  uDown: { value: new THREE.Color(0.1, 0.1, 0.15) },
  uKey: { value: new THREE.Color(0.2, 0.25, 0.3) },
  uKeyDir: { value: new THREE.Vector3(0, 1, 0) },
  /** The car's heading (unit x, z) and how strong its headlamps are. */
  uCar: { value: new THREE.Vector3(1, 0, 1) },
  /** How tall the picture is in pixels over the height of the view one metre off: a size in metres to one in pixels. */
  uPx: { value: 560 },
  /** How still the water is: 0 rippled, 1 a mirror. */
  uCalm: { value: 0 },
  /** Seen from outside the car: what comes nearer the camera than this (m) melts away, so a cable never bars the view. */
  uNear: { value: 0 },
};

/** The stippled edge between two flat tones, as the arm and the cabin are inked (ink.ts). */
export const SEAM_GLSL = /* glsl */ `  // Past the edge of a tone (d > 0), with a seam a few stippled pixels wide.
  float seam(float d, float g) {
    float t = d / max(g, 1e-5);
    float n = t < -1.5 ? 0.0 : t < -0.5 ? 1.0 : t < 0.5 ? 2.0 : t < 1.5 ? 3.0 : 4.0;
    vec2 q = mod(floor(gl_FragCoord.xy), 2.0);
    float rank = q.x == q.y ? q.x : 3.0 - q.x;
    return step(rank + 0.5, n);
  }`;

const SOLID_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  attribute vec4 aCol;
  attribute vec4 aLit;
  attribute vec4 aFace;
  varying vec4 vCol;
  varying vec4 vLit;
  varying vec4 vFace;
  varying vec3 vN;
  varying vec3 vL;
  #ifdef MIRROR
    uniform float uTime;
    uniform float uWater;
  #endif
  void main() {
    // (Square roots are what the bytes hold: the darks keep their steps.)
    vCol = vec4(aCol.rgb * aCol.rgb, aCol.a);
    vLit = vec4(aLit.rgb * aLit.rgb * 2.0, aLit.a);
    vFace = aFace;
    vL = position;
    vec3 p = position;
    vN = mat3(modelMatrix) * normal;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    #ifdef MIRROR
      // The reflection sways: slow ripples cross it, more the higher up it is a picture of.
      vec3 wp = (modelMatrix * vec4(p, 1.0)).xyz;
      mvPosition.x += sin(p.y * 1.7 + uTime * 1.1 + p.x * 0.13) * min(0.55, abs(p.y) * 0.02 + 0.05);
    #endif
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
    #ifdef MIRROR
      // (The air is the air over the water: a reflection is no deeper in the mist than what it is of.)
      vFogW.y = 2.0 * uWater - vFogW.y;
    #endif
  }`;

const SOLID_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D uNoise;
  uniform vec3 uUp, uDown, uKey, uKeyDir, uCar;
  uniform float uTime;
  uniform float uWater;
  uniform float uNear;
  varying vec4 vCol;
  varying vec4 vLit;
  varying vec4 vFace;
  varying vec3 vN;
  varying vec3 vL;
${SEAM_GLSL}
  void main() {
    #ifdef MIRROR
      if (vFogW.y < uWater) discard;
    #endif
    vec3 N = normalize(vN);
    vec3 V = cameraPosition - vFogW;
    float dist = length(V);
    V /= dist;
    if (dist < uNear && seam(dist / uNear - 0.75, 0.12) < 0.5) discard;
    bool built = vFace.z > 0.0;
    // The rock's grain, laid on from the side it faces most.
    vec3 an = abs(N);
    vec2 uv = an.y > max(an.x, an.z) ? vL.xz : an.x > an.z ? vec2(vL.z, vL.y) : vec2(vL.x, vL.y);
    vec4 big = texture2D(uNoise, uv / 64.0);
    vec4 fine = texture2D(uNoise, uv / 8.0);
    float near = 1.0 - smoothstep(18.0, 70.0, dist);
    vec3 alb = vCol.rgb;
    float ink = 0.0;
    if (!built) {
      // Beds of darker and paler rock lying one on another, a line drawn where some of them meet.
      float bed = vL.y * 0.16 + big.r * 2.4;
      float k = fract(bed);
      float g = fwidth(bed);
      alb *= 0.86 + 0.28 * step(0.5, fract(floor(bed) * 0.618)) * (1.0 - an.y);
      float hair = clamp(1.2 - min(k, 1.0 - k) / max(g * 1.1, 1e-4), 0.0, 1.0) * (1.0 - smoothstep(0.25, 0.7, g)) * (1.0 - smoothstep(0.5, 0.8, an.y));
      ink = hair * 0.4 * step(0.4, big.g);
      ink = max(ink, (1.0 - smoothstep(0.0, 0.16, fine.b)) * 0.42 * near * step(0.53, big.g));
      alb *= 0.9 + 0.2 * step(0.5, fine.r) * near + 0.1 * (1.0 - near);
      // Underfoot and close by: grit and small stones, each with its dark side.
      if (an.y > 0.75 && dist < 26.0) {
        float a = texture2D(uNoise, uv / 3.1).g, b = texture2D(uNoise, (uv + vec2(0.05, 0.035)) / 3.1).g;
        float w = fwidth(a) + 0.01, k = 1.0 - smoothstep(9.0, 26.0, dist);
        float stone = smoothstep(0.63 - w, 0.63 + w, a), shade = smoothstep(0.63 - w, 0.63 + w, b) * (1.0 - stone);
        alb *= 1.0 + k * (0.3 * stone - 0.38 * shade) - k * 0.12 * step(0.62, fine.g);
      }
    } else {
      // A face of something built: an ink line round it, a little under two pixels at any distance.
      vec2 e = min(vFace.xy, vFace.zw - vFace.xy);
      vec2 w = fwidth(vFace.xy);
      vec2 a = 1.0 - smoothstep(w * 0.7, w * 1.7, e);
      ink = max(a.x, a.y) * (1.0 - smoothstep(0.12, 0.45, max(w.x / vFace.z, w.y / vFace.w)));
      ink *= 0.75;
      alb *= 0.93 + 0.12 * step(0.52, fine.r) * near;
    }
    // Rounded edges are drawn too: where the surface turns away from us.
    float turn = abs(dot(N, V));
    if (!built) ink = max(ink, (1.0 - smoothstep(0.1, 0.24, turn)) * 0.55 * (1.0 - smoothstep(60.0, 260.0, dist)));
    // Three tones, by how the surface faces the key light and what comes from above.
    float grain = (fine.g - 0.5) * 0.3 * (1.0 - smoothstep(25.0, 90.0, dist));
    float f = dot(N, uKeyDir) + grain;
    float gf = min(fwidth(f), 0.05) + 0.004;
    float hi = seam(f - 0.52, gf);
    float mid = seam(f + 0.08, gf);
    vec3 light = mix(uDown, uUp, N.y * 0.5 + 0.5) * (0.62 + 0.38 * mid) + uKey * (0.25 * mid + 0.75 * hi);
    // The lamps, laid in when it was built: in steps, so a pool of light has an edge.
    float l = max(vLit.r, max(vLit.g, vLit.b));
    if (l > 0.004) {
      float s = sqrt(l) * 5.0 + grain * 1.6;
      float base = floor(s);
      float step5 = base + seam(fract(s) - 0.5, fwidth(s) + 0.05);
      light += vLit.rgb / l * (step5 * step5 / 25.0);
    }
    // The headlamps: a beam ahead of the car, and a little spill beside it.
    #ifndef MIRROR
      float ah = dot(vFogW.xz, uCar.xy);
      float sd = dot(vFogW.xz, vec2(-uCar.y, uCar.x)) + 0.9;
      if (ah > 1.5 && ah < 90.0) {
        float cone = exp(-pow(sd / (1.6 + ah * 0.2), 2.0)) * smoothstep(2.0, 7.0, ah) * (1.0 - smoothstep(26.0, 90.0, ah));
        light += vec3(1.0, 0.86, 0.6) * uCar.z * cone * 0.8 * max(0.25, -dot(N, normalize(vec3(uCar.x, -0.1, uCar.y))));
      }
    #endif
    vec3 c = alb * light;
    c = mix(c, c * vec3(0.16, 0.13, 0.2), ink);
    // What shines by itself: a lit window, a crystal, a mushroom's cap.
    float em = vCol.a;
    if (em > 0.003) {
      float core = built ? 1.0 - 0.75 * ink : 0.72 + 0.4 * hi + 0.14 * mid - 0.5 * ink;
      c = mix(c, vCol.rgb * core * 2.2, em);
    }
    gl_FragColor = vec4(c, 1.0);
    #ifdef MIRROR
      gl_FragColor.rgb *= 0.62;
    #endif
    vec3 raw = gl_FragColor.rgb;
    #include <fog_fragment>
    // (Lights carry through the haze further than what they light.)
    gl_FragColor.rgb = mix(gl_FragColor.rgb, raw, em * 0.45);
  }`;

const GLOW_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  uniform float uTime;
  uniform float uPx;
  uniform float uWater;
  uniform float uNear;
  attribute vec4 aCol;   // colour (square roots), and how strong
  attribute vec4 aTag;   // corner x, y (-1..1), size (m; 0: the corners are where they are), kind
  attribute vec4 aMove;  // phase, speed, how far it wanders (m), flicker
  varying vec4 vCol;
  varying vec3 vQ;
  void main() {
    vCol = vec4(aCol.rgb * aCol.rgb, aCol.a);
    vQ = vec3(aTag.xy, aTag.w);
    vec3 p = position;
    float t = uTime * aMove.y + aMove.x * 6.2832;
    // Sparks and motes wander round where they live, each at its own pace.
    p += aMove.z * vec3(sin(t) + 0.4 * sin(t * 2.3 + 1.0), 0.6 * sin(t * 0.73 + 2.0), cos(t * 0.87) + 0.4 * cos(t * 1.9));
    vCol.a *= 1.0 - aMove.w * (0.5 + 0.5 * sin(t * 1.7 + 4.0 * sin(t * 0.31)));
    if (aTag.w > 3.5) {
      // A fish: round its circle, nose first, its tail swinging.
      float a = uTime * aMove.y + aMove.x * 6.2832;
      vec2 fw = vec2(-sin(a), cos(a)) * sign(aMove.y);
      float bend = aTag.x < 0.0 ? sin(uTime * 3.0 + aMove.x * 40.0) * 0.18 : 0.0;
      p = position + vec3(cos(a), 0.0, sin(a)) * aMove.z;
      vec2 o = fw * aTag.x + vec2(-fw.y, fw.x) * (aTag.y * 0.85 + bend);
      p.xz += o * aTag.z;
    }
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    if (aTag.z > 0.0 && aTag.w < 3.5) {
      // (Never under a pixel and a half across: a far light stays a light.)
      float r = aTag.z;
      float px = r * uPx / max(0.1, -mvPosition.z);
      float grow = max(1.0, 0.9 / max(px, 1e-3));
      if (aTag.w > 0.5) vCol.a *= 1.0 / sqrt(grow);
      else grow = 1.0;
      mvPosition.xy += aTag.xy * r * grow;
      // (And drawn a little nearer than it is, so what it hangs from doesn't cut it in half.)
      mvPosition.z += min(r * 0.4, -mvPosition.z * 0.2);
    }
    vCol.a *= smoothstep(0.0, 1.0, (-mvPosition.z - uNear * 0.6) / (0.5 + uNear * 0.6) + step(uNear, 0.01));
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
    #ifdef MIRROR
      vFogW.y = 2.0 * uWater - vFogW.y;
    #endif
  }`;
const GLOW_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform float uTime;
  uniform float uWater;
  varying vec4 vCol;
  varying vec3 vQ;
  void main() {
    #ifdef MIRROR
      if (vFogW.y < uWater) discard;
    #endif
    float a;
    float r = length(vQ.xy);
    vec2 q = mod(floor(gl_FragCoord.xy), 2.0);
    float rank = (q.x == q.y ? q.x : 3.0 - q.x) / 4.0 + 0.125;
    if (vQ.z < 0.5) {
      // A halo: rings of light, each fainter, their edges stippled.
      if (r > 1.0) discard;
      float s = (1.0 - r) * (1.0 - r) * 5.0;
      a = (floor(s) + step(rank, fract(s))) / 5.0;
    } else if (vQ.z < 1.5) {
      // A spark: a bright heart and a little round it.
      if (r > 1.0) discard;
      a = r < 0.45 ? 1.0 : 0.35 * (1.0 - r) / 0.55;
    } else if (vQ.z < 2.5) {
      // A shaft of daylight: brightest at the top, soft at its sides, streaks drifting in it.
      float x = abs(vQ.x);
      float s = (1.0 - x * x) * (0.75 + 0.25 * sin(vQ.x * 9.0 + sin(uTime * 0.13) * 2.0) * sin(vQ.x * 23.0 + 1.0));
      s *= smoothstep(-1.0, -0.2, vQ.y) * (0.55 + 0.45 * vQ.y);
      a = max(0.0, (floor(s * 6.0) + step(rank, fract(s * 6.0))) / 6.0);
    } else if (vQ.z > 3.5) {
      // A fish from above: a long body, two fins, a fork of a tail.
      float x = vQ.x, y = abs(vQ.y);
      float body = 0.42 * sqrt(max(0.0, 1.0 - pow((x - 0.25) / 0.72, 2.0))) * (x < 0.25 ? smoothstep(-0.55, 0.3, x) * 0.85 + 0.15 : 1.0);
      float tail = x < -0.42 ? (-0.42 - x) * 1.25 : 0.0;
      float fin = x > 0.05 && x < 0.4 ? 0.75 - (0.4 - x) * 0.6 : 0.0;
      if (y > max(max(body, tail), fin * step(x, 0.35))) discard;
      a = y < body ? 0.75 : 0.35;
    } else {
      // A pool of light on the road or a floor: two flat rings.
      if (r > 1.0) discard;
      float s = (1.0 - r * r) * 3.0;
      a = (floor(s) + step(rank, fract(s))) / 3.0;
    }
    a *= vCol.a;
    if (a < 0.004) discard;
    #ifdef MIRROR
      a *= 0.95;
    #endif
    vec4 air = atmoAir(vFogW);
    gl_FragColor = vec4(vCol.rgb * a * (1.0 - air.a * 0.72), 1.0);
  }`;

const WATER_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D uNoise;
  uniform float uTime;
  uniform vec3 uDeep, uGleam;
  uniform float uCalm;
  varying vec3 vL;
  void main() {
    vec3 V = cameraPosition - vFogW;
    float dist = length(V);
    float up = V.y / dist;
    vec2 p = vL.xz;
    float a = texture2D(uNoise, p / 32.0 + vec2(uTime * 0.004, 0.0)).g;
    float b = texture2D(uNoise, p * 0.046875 - vec2(0.0, uTime * 0.005)).g;
    // Ripples: long thin gleams, drawn flat, with dark ones between.
    float h = a + b - 1.0;
    float g = fwidth(h) + 0.002;
    float far = 1.0 - smoothstep(20.0, 170.0, dist);
    float line = smoothstep(0.105, 0.105 + g, h) * (1.0 - smoothstep(0.135, 0.135 + g, h)) * far;
    float dark = smoothstep(0.07, 0.07 + g, -h) * far;
    float fres = pow(1.0 - clamp(up, 0.0, 1.0), 4.0);
    vec3 c = mix(uDeep, uDeep * 0.5, dark) + uGleam * line * 0.8;
    c = mix(c, uDeep, uCalm * 0.75);
    gl_FragColor = vec4(c, mix(0.72, 0.12, fres) + (line * 0.5 + dark * 0.12) * (1.0 - uCalm * 0.8));
    vec4 air = atmoAir(vFogW);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, air.rgb, air.a);
  }`;
const WATER_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  varying vec3 vL;
  void main() {
    vL = position;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

// Falling water: ribbons, white threads running down blue ones, thinner toward the edges.
const FALL_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  attribute vec4 aFall; // across -1..1, metres down from the lip, how tall it is, a seed
  varying vec4 vF;
  void main() {
    vF = aFall;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const FALL_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D uNoise;
  uniform float uTime;
  uniform vec3 uUp, uKey;
  varying vec4 vF;
  void main() {
    float dn = vF.y;
    // It falls faster the further it has fallen: the threads draw out.
    float run = 9.0 * sqrt(max(dn, 0.0) + 1.0) - uTime * 9.0;
    float a = texture2D(uNoise, vec2(vF.x * 0.16 + vF.w, run * 0.012)).g;
    float b = texture2D(uNoise, vec2(vF.x * 0.41 + vF.w * 1.7, run * 0.02 + 0.3)).g;
    float w = a * 0.6 + b * 0.4;
    float edge = 1.0 - abs(vF.x);
    if (w < 0.5 - edge * 0.5) discard;
    float g = fwidth(b) + 0.01;
    float white = smoothstep(0.55 - g, 0.55 + g, b);
    float dark = smoothstep(0.42 + g, 0.42 - g, a);
    float foam = 1.0 - smoothstep(0.0, 7.0, vF.z - dn);
    vec3 c = mix(vec3(0.24, 0.42, 0.52), vec3(0.16, 0.3, 0.42), dark);
    c = mix(c, vec3(0.62, 0.78, 0.84), max(white, foam * step(0.4, a)));
    c *= uUp * 1.5 + uKey * 1.0 + 0.05;
    gl_FragColor = vec4(c, 1.0);
    #include <fog_fragment>
  }`;

// Bats: a ribbon of them comes out of its cave, goes round over the hall and in again. Dark against the glow.
const BATS_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  uniform float uTime;
  attribute vec4 aBat; // along the body, out along the wing (-1..1), how late in the ribbon, which side of it
  attribute vec4 aWay; // the way out times how far (x, z), a seed
  vec3 path(float u, vec2 w, float side) {
    float a = u * 6.2832;
    vec2 q = vec2(-w.y, w.x);
    float far = (1.0 - cos(a)) * 0.5;
    vec2 g = w * far + q * sin(a) * (0.55 + 0.1 * side) + (w + q) * 0.06 * side * far;
    return vec3(g.x, -12.0 * far + 5.0 * sin(a * 2.0) * far + side * 3.0 * far, g.y);
  }
  void main() {
    // Out for two thirds of the time, at home for the rest.
    float u = fract((uTime + aWay.z) / 48.0) * 1.35 - aBat.z * 0.32;
    float out1 = step(0.0, u) * step(u, 1.0);
    vec3 a = path(u, aWay.xy, aBat.w), b = path(u + 0.004, aWay.xy, aBat.w);
    vec3 f = normalize(b - a + vec3(1e-4, 0.0, 0.0));
    vec3 r = normalize(vec3(-f.z, 0.0, f.x));
    float flap = sin(uTime * 17.0 + aBat.z * 90.0) * 0.55 * abs(aBat.y);
    vec3 p = position + a + (f * aBat.x + r * aBat.y * 0.85 + vec3(0.0, flap, 0.0)) * 1.15 * out1;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const BATS_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  void main() {
    gl_FragColor = vec4(0.022, 0.02, 0.045, 1.0);
    vec4 air = atmoAir(vFogW);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, air.rgb, air.a * 0.6);
  }`;

/** The uniforms of a trip's material: the air's, what the trip tells them all, and its own. */
export const U = (extra: Record<string, THREE.IUniform> = {}) => ({ ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...TRIP, ...extra });

export interface TripMats {
  solid: THREE.ShaderMaterial;
  glow: THREE.ShaderMaterial;
  solidMirror: THREE.ShaderMaterial;
  glowMirror: THREE.ShaderMaterial;
  water: THREE.ShaderMaterial;
  fall: THREE.ShaderMaterial;
  bats: THREE.ShaderMaterial;
  /** The still water's height in the scene (for its mirror). */
  uWater: { value: number };
}
/** The material of everything that shines out (trip-geo.ts Glow). */
export const glowMat = (extra: Record<string, THREE.IUniform> = {}, defines: Record<string, string> = {}) => new THREE.ShaderMaterial({ uniforms: U(extra), vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, fog: true, defines, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
let made: TripMats | null = null;
/** The noise every trip's materials draw with, made once. */
export const tripNoise = (): THREE.Texture => (TRIP.uNoise.value ??= noiseTexture());
/** The materials, made once. */
export function tripMats(): TripMats {
  if (made) return made;
  tripNoise();
  const uWater = { value: -1e5 };
  const solid = (defines: Record<string, string>) => new THREE.ShaderMaterial({ uniforms: U({ uWater }), vertexShader: SOLID_VERT, fragmentShader: SOLID_FRAG, fog: true, defines, side: THREE.DoubleSide });
  made = {
    solid: solid({}),
    solidMirror: solid({ MIRROR: '' }),
    glow: glowMat({ uWater }),
    glowMirror: glowMat({ uWater }, { MIRROR: '' }),
    water: new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: U({ uDeep: { value: new THREE.Color(0.012, 0.035, 0.06) }, uGleam: { value: new THREE.Color(0.2, 0.42, 0.5) } }), vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, fog: true, transparent: true, depthWrite: false }),
    fall: new THREE.ShaderMaterial({ uniforms: U(), vertexShader: FALL_VERT, fragmentShader: FALL_FRAG, fog: true, side: THREE.DoubleSide }),
    bats: new THREE.ShaderMaterial({ uniforms: U(), vertexShader: BATS_VERT, fragmentShader: BATS_FRAG, fog: true, side: THREE.DoubleSide }),
    uWater,
  };
  for (const [k, m] of Object.entries(made)) if ((m as THREE.Material).isMaterial) (m as THREE.Material).name = `trip-${k}`;
  return made;
}
