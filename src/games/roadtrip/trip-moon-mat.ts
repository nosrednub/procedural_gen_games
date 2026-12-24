// What the moon is painted with: one material for everything solid (dust, rock, cloud, crystal, foil, houses: flat
// tones, stippled seams and ink, as the arm and the cabin are drawn), one for the long shadows lying on the ground,
// one for glass, one for what shines, and the sky behind it all with the Earth in it. The sun is hard and low:
// a thing is lit or it isn't, and what isn't is violet with earthlight, never black.
import * as THREE from 'three';
import { BEND } from './trip-moon-air';
import { SEAM_GLSL, TRIP, U, glowMat, tripNoise } from './trip-mat';

/** What a corner that isn't a built face is (Solid.vert's `h` where `w` is 0): how it is drawn and how it moves. */
export const KIND = { PLAIN: 0, ROCK: 1, CLOUD: 2, CRYSTAL: 3, FOIL: 4, DUST: 5, LEAF: 6, FLAP: 7, EARTH: 8 } as const;

export const MOON_U = {
  /** How much of the clouds, and of the moon's ground, has come together out of dots (0..1). */
  uDeck: { value: 1 },
  uLand: { value: 1 },
  /** A crystal rung (three at once): the road position, how long ago (s), how hard. */
  uRing: { value: [new THREE.Vector3(0, 99, 0), new THREE.Vector3(0, 99, 0), new THREE.Vector3(0, 99, 0)] },
  /** What lies in shadow. */
  uShade: { value: new THREE.Color(0.1, 0.09, 0.2) },
  /** The far hills' lit colour, painted in the sky. */
  uHills: { value: new THREE.Color(0.4, 0.38, 0.42) },
};

const VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  attribute vec4 aCol;
  attribute vec4 aLit;
  attribute vec4 aFace;
  uniform float uTime;
  varying vec4 vCol;
  varying vec3 vLit;
  varying vec4 vFace;
  varying vec3 vN;
  varying vec3 vL;
  void main() {
    vCol = vec4(aCol.rgb * aCol.rgb, aCol.a);
    vLit = aLit.rgb * aLit.rgb * 2.0;
    vFace = aFace;
    vL = position;
    vec3 p = position, n = normal;
    if (aFace.z == 0.0 && aFace.w > 6.5 && aFace.w < 7.5) {
      // Wings: x how far out along the wing (signed), y how late its beat is; the beat's pace rides in the alpha.
      float t = uTime * vCol.a * 6.0 + aFace.y;
      float w = sin(t - abs(aFace.x) * 0.5) + 0.2 * sin(2.0 * t);
      p.y += abs(aFace.x) * (w * 0.62 + 0.12);
      p.z -= aFace.x * 0.24 * (1.0 + w * 0.5) * step(0.0, w);
      n.z -= sign(aFace.x) * w * 0.5;
      vCol.a = 0.4;
    }
    vN = mat3(modelMatrix) * n;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

/** Small craters drawn on the dust: one to a cell, never over its edge, a dark crescent on the sun's side and a bright one across. */
const POCK_GLSL = /* glsl */ `
  float pockH(vec2 p, float n) { p = mod(p, n); vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  // uv in cells, n how many until it repeats; gives x dark, y bright (0..1).
  vec2 pock(vec2 uv, float n, float most, vec2 sun) {
    vec2 c = floor(uv), f = uv - c;
    float a = pockH(c, n), b = pockH(c + 17.0, n), k = pockH(c + 41.0, n);
    if (k > most) return vec2(0.0);
    float r = 0.1 + 0.28 * a * a;
    vec2 e = (f - (r * 1.3 + (1.0 - 2.6 * r) * vec2(b, fract(b * 7.3 + a)))) / r;
    float w = length(fwidth(uv)) / r;
    if (w > 0.9) return vec2(0.0);
    float l = length(e), in1 = 1.0 - smoothstep(1.0 - w, 1.0 + w, l);
    float dark = in1 * smoothstep(1.0 - w, 1.0 + w, length(e + sun * 0.6));
    float lit = in1 * smoothstep(1.0 - w, 1.0 + w, length(e - sun * 0.4)) + (1.0 - in1) * (1.0 - smoothstep(1.16 - w, 1.16 + w, l)) * step(0.1, dot(e, sun));
    return vec2(dark, lit) * (1.0 - smoothstep(0.45, 0.9, w));
  }`;

const FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D uNoise;
  uniform vec3 uUp, uDown, uKey, uKeyDir;
  uniform vec3 uShade;
  uniform vec3 uRing[3];
  uniform float uNear, uDeck, uLand, uTime;
  varying vec4 vCol;
  varying vec3 vLit;
  varying vec4 vFace;
  varying vec3 vN;
  varying vec3 vL;
${SEAM_GLSL}
${POCK_GLSL}
  void main() {
    vec3 N = normalize(vN);
    vec3 V = cameraPosition - vFogW;
    float dist = length(V);
    V /= dist;
    if (dist < uNear && seam(dist / uNear - 0.75, 0.12) < 0.5) discard;
    bool built = vFace.z > 0.0;
    float kind = built ? 9.0 : vFace.w;
    float here = kind == 2.0 ? uDeck : kind == 1.0 || kind == 5.0 ? uLand : 1.0;
    if (here < 1.0 && moonDots() * 0.6 + texture2D(uNoise, vL.xz / 128.0).r * 0.4 > here) discard;
    // (Thin things, leaves and wings, are lit on the side that is seen.)
    if (dot(N, V) < 0.0) N = -N;
    vec3 an = abs(N);
    vec2 uv = an.y > max(an.x, an.z) ? vL.xz : an.x > an.z ? vec2(vL.z, vL.y) : vec2(vL.x, vL.y);
    vec4 big = texture2D(uNoise, uv / 64.0);
    vec4 fine = texture2D(uNoise, uv / 8.0);
    float near = 1.0 - smoothstep(18.0, 60.0, dist);
    vec3 alb = vCol.rgb;
    float ink = 0.0, em = vCol.a, f = dot(N, uKeyDir), lit = 1.0, pale = 0.0;
    float grain = (fine.g - 0.5) * 0.16 * (1.0 - smoothstep(20.0, 70.0, dist));
    if (kind == 5.0) {
      // Dust: broad patches of warmer and cooler grey, small craters, and close by stones, each with its shadow.
      alb *= mix(vec3(1.05, 1.0, 0.93), vec3(0.92, 0.95, 1.06), step(0.5, big.r)) * (0.95 + 0.09 * step(0.54, big.g));
      vec2 sun = normalize(uKeyDir.xz);
      vec2 a = pock(vL.xz * ${(7 / 64).toFixed(6)}, 7.0, 0.6, sun), b = pock(vL.xz * ${(25 / 64).toFixed(6)}, 25.0, 0.5, sun);
      vec2 p = max(a, b);
      if (dist < 30.0) {
        p = max(p, pock(vL.xz * 1.5, 96.0, 0.42, sun) * (1.0 - smoothstep(16.0, 30.0, dist)));
        float s0 = texture2D(uNoise, uv / 2.0).g, s1 = texture2D(uNoise, (uv + sun * 0.045) / 2.0).g;
        float fw = fwidth(s0) + 0.01, k = 1.0 - smoothstep(9.0, 26.0, dist);
        float stone = smoothstep(0.69 - fw, 0.69 + fw, s0), shade = smoothstep(0.69 - fw, 0.69 + fw, s1) * (1.0 - stone);
        p.x = max(p.x, k * shade * 0.8);
        pale = k * stone * 0.25;
      }
      lit = 1.0 - p.x;
      pale = max(pale, p.y * 0.3);
      // (In the shade the small shapes are still there, faintly.)
      alb *= 1.0 - 0.2 * p.x + 0.35 * pale;
      // The ground's own long shadows: how far over (m) the line the sun just reaches it is.
      float g = max(fwidth(vFace.x), 0.01);
      lit = min(lit, seam(vFace.x, g * 0.7 + 0.006));
    } else if (kind == 1.0 || kind == 8.0) {
      // Rock: beds, a line where some of them meet, a few cracks.
      float bed = vL.y * 0.34 + big.r * 3.0;
      float k = fract(bed), g = fwidth(bed);
      alb *= 0.88 + 0.2 * step(0.5, fract(floor(bed) * 0.618));
      ink = clamp(1.2 - min(k, 1.0 - k) / max(g * 1.1, 1e-4), 0.0, 1.0) * (1.0 - smoothstep(0.25, 0.6, g)) * (1.0 - smoothstep(0.55, 0.85, an.y)) * 0.42 * step(0.45, fine.g);
      ink = max(ink, (1.0 - smoothstep(0.0, 0.14, fine.b)) * 0.4 * near * step(0.5, big.g));
      alb *= 0.92 + 0.16 * step(0.5, fine.r) * near;
      if (vFace.x != 0.0) lit = seam(vFace.x, max(fwidth(vFace.x), 0.01));
    } else if (kind == 2.0) {
      // (Light goes through it: its underside is never quite in the shade.)
      f = max(f * 0.7 + 0.42 + (big.r - 0.5) * 0.5, 0.05);
    } else if (kind == 3.0) {
      // Crystal: it shines from inside, brighter toward its tip; a rung one sends a wave of light along the canyon.
      float w = 0.0;
      for (int i = 0; i < 3; i++) {
        float d = abs(vFace.x - uRing[i].x), a = uRing[i].y;
        w += uRing[i].z * exp(-a * 0.8) * (1.0 - smoothstep(0.0, 5.0, abs(d - a * 24.0))) / (1.0 + d * 0.012);
      }
      float breathe = 0.86 + 0.14 * sin(uTime * 0.5 + vFace.y * 6.0);
      alb = mix(alb * (1.0 + 0.5 * w), vec3(1.0), min(0.12, w * 0.1));
      em *= breathe + w * 0.4;
      f += 0.1;
    } else if (kind == 4.0) {
      // Foil: crumpled, each crease catching the sun or not.
      float a = texture2D(uNoise, uv / 1.4).g + texture2D(uNoise, uv / 3.3).b * 0.35;
      f += (step(0.56, a) - 0.45) * 0.9;
      pale = 0.55 * step(0.8, a) * step(0.0, f);
      ink = 0.35 * (1.0 - smoothstep(0.0, 0.1, fine.b)) * near;
    } else if (built) {
      // A face of something built: an ink line round it, a little under two pixels at any distance.
      vec2 e = min(vFace.xy, vFace.zw - vFace.xy);
      vec2 w = fwidth(vFace.xy);
      vec2 a = 1.0 - smoothstep(w * 0.7, w * 1.7, e);
      ink = max(a.x, a.y) * (1.0 - smoothstep(0.12, 0.45, max(w.x / vFace.z, w.y / vFace.w))) * 0.75;
      alb *= 0.94 + 0.1 * step(0.52, fine.r) * near;
    }
    // Rounded edges are drawn too: where the surface turns away from us.
    float turn = abs(dot(N, V));
    if (!built && kind != 5.0) ink = max(ink, (1.0 - smoothstep(0.14, 0.3, turn)) * (kind == 2.0 || kind == 8.0 ? 0.0 : kind == 3.0 ? 0.35 : 0.65) * (1.0 - smoothstep(50.0, 220.0, dist)));
    f += grain;
    float gf = min(fwidth(f), 0.05) + 0.004;
    float mid = seam(f - 0.05, gf) * lit;
    float hi = seam(f - 0.56, gf) * lit;
    vec3 light = mix(uDown, uUp, N.y * 0.5 + 0.5) + uKey * (0.72 * mid + 0.28 * hi) * (1.0 + pale);
    float l = max(vLit.r, max(vLit.g, vLit.b));
    if (l > 0.004 && kind != 3.0) {
      float s = sqrt(l) * 5.0 + grain * 2.0;
      float base = floor(s);
      float step5 = base + seam(fract(s) - 0.5, fwidth(s) + 0.05);
      light += vLit / l * (step5 * step5 / 25.0) * (1.0 - 0.6 * mid);
    }
    vec3 c = alb * light;
    c = mix(c, c * vec3(0.2, 0.16, 0.26), ink);
    if (em > 0.003) c = mix(c, (kind == 3.0 ? alb : vCol.rgb) * (built ? 2.0 - 1.5 * ink : kind == 3.0 ? 0.95 + 0.35 * hi + 0.25 * mid - 0.6 * ink : 1.44 + 0.8 * hi + 0.4 * mid - ink), min(em, 1.0)) * max(1.0, em);
    gl_FragColor = vec4(c, 1.0);
    #include <fog_fragment>
  }`;

// ---- Shadows lying on the ground: one flat tone, never darker where two cross (the darker of it and what is there) ----
const SHADE_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  varying vec3 vL;
  void main() {
    vL = position;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
    // (A hair nearer than it is, so it never sinks into what it lies on.)
    gl_Position.z -= 0.00004 * gl_Position.w + 0.002;
  }`;
const SHADE_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D uNoise;
  uniform vec3 uShade;
  uniform float uLand;
  varying vec3 vL;
  void main() {
    if (uLand < 1.0) discard;
    gl_FragColor = vec4(uShade * (0.93 + 0.12 * step(0.5, texture2D(uNoise, vL.xz / 8.0).r)), 1.0);
    #include <fog_fragment>
  }`;

// ---- Glass: seen by its edge, a sky's gleam across it and the light inside ----
const GLASS_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  attribute vec4 aCol;
  varying vec4 vCol;
  varying vec3 vN;
  void main() {
    vCol = vec4(aCol.rgb * aCol.rgb, aCol.a);
    vN = mat3(modelMatrix) * normal;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const GLASS_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform vec3 uKeyDir;
  varying vec4 vCol;
  varying vec3 vN;
${SEAM_GLSL}
  void main() {
    vec3 N = normalize(vN), V = normalize(cameraPosition - vFogW);
    if (dot(N, V) < 0.0) N = -N;
    float turn = dot(N, V);
    float rim = seam(0.34 - turn, 0.02) * 0.34 + seam(0.16 - turn, 0.02) * 0.6;
    float s = dot(reflect(-V, N), uKeyDir);
    float gleam = seam(s - 0.93, 0.004) * 0.9 + (seam(s - 0.72, 0.006) - seam(s - 0.79, 0.006)) * 0.28;
    vec3 c = vCol.rgb * (0.1 + rim) + vec3(1.0, 0.97, 0.88) * gleam;
    gl_FragColor = vec4(c * vCol.a, 1.0);
    #include <fog_fragment>
  }`;

// ---- The sky: a shell round everything, drawn after all that is solid, so only what shows of it costs anything ----
const SKY_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #ifdef USE_FOG
      vFogW = (modelMatrix * vec4(position, 1.0)).xyz;
    #endif
    gl_Position.z = gl_Position.w * 0.999999;
  }`;
const SKY_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D uNoise;
  uniform vec3 uHills, uShade;
${SEAM_GLSL}
${POCK_GLSL}
  vec4 nz(vec2 p) { return textureLod(uNoise, p, 0.0); }
  // (The same with its finest grain left out: for shapes that are to have clean edges.)
  float nl(vec2 p) { return textureLod(uNoise, p, 1.6).r; }
  // A value 0..1 in \`n\` flat steps, their edges stippled.
  float steps(float v, float n) { float s = v * n; return (floor(s) + step(moonDots(), fract(s))) / n; }
  void main() {
    vec3 rd = normalize(vFogW - cameraPosition);
    float dusk = fogAtmo[4].w, t = fogAtmo[0].w;
    vec3 sun = normalize(fogAtmo[0].xyz);
    vec3 c = vec3(0.0035, 0.004, 0.013) + vec3(0.008, 0.007, 0.03) * exp(-abs(rd.y) * 3.0);
    // ---- The Milky Way: a river of light over the whole sky, a dark rift down its middle ----
    float mk = fogAtmo[5].w * (1.0 - dusk);
    if (mk > 0.01) {
      const vec3 A = vec3(0.262, 0.0, 0.965), B = vec3(-0.655, 0.734, 0.178), C = vec3(-0.708, -0.679, 0.192);
      float lat = dot(rd, B), lon = atan(dot(rd, A), dot(rd, C));
      vec2 q = vec2(lon * 0.16, lat * 0.5);
      float n1 = nz(q).r, n2 = nz(q * 3.0 + 0.37).r, n3 = nz(q * 7.0 + 0.11).g;
      float cl = n1 * 0.55 + n2 * 0.3 + n3 * 0.15;
      float w = exp(-pow((lat + (n1 - 0.5) * 0.16) / (0.19 + 0.1 * exp(-pow(lon - 0.4, 2.0) * 1.6)), 2.0));
      float v = w * smoothstep(0.2, 0.75, cl + 0.12 * w);
      float rift = smoothstep(0.5, 0.58, nz(q * vec2(1.6, 2.2) + 0.7).r * 0.6 + n2 * 0.4 + 0.12 * exp(-pow((lat - 0.02 + 0.09 * sin(lon * 3.0)) / 0.06, 2.0)));
      v *= 1.0 - 0.72 * rift * step(0.15, w);
      v = steps(clamp(v * 1.25, 0.0, 1.0), 6.0);
      vec3 col = mix(vec3(0.05, 0.075, 0.24), vec3(0.42, 0.4, 0.62), v);
      col = mix(col, vec3(0.85, 0.6, 0.5), 0.6 * v * exp(-pow(lon - 0.4, 2.0) * 2.2));
      c += col * v * mk * 0.95;
    }
    // ---- The Earth ----
    vec4 b = ball(rd, fogAtmo[1]);
    if (b.w < 0.5) {
      // Its air, a blue glow past its edge on the side of the sun.
      vec3 m = fogAtmo[1].xyz;
      vec3 out1 = normalize(rd - m * dot(rd, m) + 1e-5);
      float day = smoothstep(-0.5, 0.5, dot(out1, sun));
      float wide = mix(0.16, 0.05, smoothstep(1.4, 1.02, fogAtmo[1].w));
      c += vec3(0.16, 0.42, 1.0) * day * (exp(-(b.x - 1.0) / wide) * 0.5 + 0.8 * smoothstep(wide * 0.4, 0.0, b.x - 1.0)) * step(b.x, 8.0);
    } else {
      vec3 n = b.xyz;
      // (It turns: once in eight minutes. Its axis leans.)
      vec3 p = vec3(n.x, n.y * 0.92 + n.z * 0.39, n.z * 0.92 - n.y * 0.39);
      float lon = atan(p.z, p.x) / 6.28319 + t / 480.0, lat = asin(clamp(p.y, -1.0, 1.0));
      vec2 q = vec2(lon, lat * 0.32);
      float close = smoothstep(1.5, 1.06, fogAtmo[1].w);
      float lnd = nl(q * vec2(2.0, 1.6) + vec2(0.0, 0.31)) * 0.7 + nl(q * 6.0 + 0.2) * 0.3;
      float cld = nl(q * vec2(2.4, 5.0) + vec2(t * 0.0006 + 0.1 * sin(lat * 3.0), 0.6)) * 0.72 + nl(q * vec2(6.0, 11.0) + 0.4) * 0.28;
      if (close > 0.01) cld = mix(cld, nl(q * vec2(9.0, 22.0) + vec2(0.08 * sin(lat * 23.0), 0.0)) * 0.7 + nl(q * vec2(27.0, 53.0) + 0.3) * 0.3 + 0.015, close);
      // (Toward a pole the map would pinch together: there it is laid on from above.)
      float cap = smoothstep(0.95, 1.2, abs(lat));
      if (cap > 0.0) {
        float a = t / 76.4;
        vec2 o = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz * 0.16 + 0.3;
        lnd = mix(lnd, nl(o) * 0.7 + nl(o * 3.0) * 0.3, cap);
        cld = mix(cld, nl(o * 1.7 + 0.4) * 0.7 + nl(o * 5.0) * 0.3, cap);
      }
      float day = dot(n, sun);
      vec3 sea = mix(vec3(0.012, 0.09, 0.32), vec3(0.03, 0.27, 0.52), smoothstep(0.42, 0.52, lnd));
      vec3 g = mix(vec3(0.1, 0.3, 0.11), vec3(0.46, 0.36, 0.17), smoothstep(0.495, 0.505, nl(q * 5.0 + 0.5)) * smoothstep(1.0, 0.5, abs(lat)));
      g = mix(g, vec3(0.8, 0.86, 0.9), step(1.12, abs(lat) + (lnd - 0.5)));
      vec3 e = mix(sea, g, smoothstep(0.522, 0.526, lnd));
      e = mix(e, e * 0.5, smoothstep(0.522, 0.525, lnd) * (1.0 - smoothstep(0.529, 0.532, lnd)));
      float over = smoothstep(0.552, 0.558, cld), thick = smoothstep(0.584, 0.59, cld);
      e = mix(e, vec3(0.74, 0.8, 0.9), over * (0.62 + 0.38 * thick));
      e = mix(e, vec3(0.97, 0.97, 0.95), thick);
      float lit = seam(day - 0.02, 0.03) * 0.62 + seam(day - 0.3, 0.02) * 0.38;
      vec3 night = e * vec3(0.03, 0.045, 0.12) + vec3(0.9, 0.6, 0.24) * step(0.525, lnd) * step(0.71, nz(q * 23.0).g) * (1.0 - over) * 0.7;
      vec3 earth = mix(night, e * 1.12, lit);
      // Toward its edge it is seen through its air.
      float edge = 1.0 - dot(n, -rd);
      earth = mix(earth, vec3(0.3, 0.6, 1.0), steps(pow(clamp(edge, 0.0, 1.0), 2.6), 5.0) * 0.8 * smoothstep(-0.25, 0.25, day));
      c = earth;
    }
    // ---- The moon, from afar ----
    b = ball(rd, fogAtmo[2]);
    if (b.w > 0.5) {
      vec3 n = b.xyz;
      float lon = atan(n.z, -n.x), lat = asin(clamp(n.y, -1.0, 1.0));
      vec2 q = vec2(lon, lat) * 0.32;
      float mare = step(0.53, nz(q * 1.3 + 0.13).r * 0.8 + nz(q * 5.0).r * 0.2);
      vec3 m = mix(vec3(0.66, 0.63, 0.64), vec3(0.42, 0.41, 0.48), mare) * (0.94 + 0.12 * step(0.5, nz(q * 7.0 + 0.7).r));
      vec2 toS = normalize(sun.xz);
      vec2 k = max(pock(vec2(lon, lat) * 3.0, 64.0, 0.75, vec2(toS.y, 0.4)), max(pock(vec2(lon, lat) * 7.0 + 3.0, 64.0, 0.6, vec2(toS.y, 0.4)), pock(vec2(lon, lat) * 19.0 + 9.0, 64.0, 0.6, vec2(toS.y, 0.4))));
      float day = dot(n, sun);
      float lit = seam(day - 0.02, 0.02) * (1.0 - 0.85 * k.x);
      vec3 moon = m * (uShade * 1.4 + vec3(1.0, 0.96, 0.88) * lit * (0.8 + 0.2 * k.y));
      // (By dusk it is pale in the sky, its dark side the sky's own.)
      c = mix(moon, m * vec3(1.15, 1.1, 1.05), dusk);
    }
    // ---- Dusk, the mountains standing in it one behind another; and the cloud ----
    if (dusk > 0.001) {
      vec3 d = atmoSky(rd);
      float a = atan(rd.z, rd.x) / 6.28319;
      for (int i = 0; i < 3; i++) {
        float k = float(i), h = 0.02 + 0.05 * (2.0 - k) * 0.5 + 0.13 * (nz(vec2(a * (3.0 + k * 2.0), 0.13 + k * 0.3)).r - 0.42) + 0.035 * (nz(vec2(a * (17.0 + 6.0 * k), 0.4 + k * 0.2)).r - 0.5);
        vec3 far = mix(fogAtmo[4].xyz, vec3(0.13, 0.1, 0.27), 0.32 + 0.24 * k);
        float g = fwidth(rd.y);
        d = mix(d, far, smoothstep(h - 0.05 * k + g, h - 0.05 * k - g, rd.y));
      }
      float in1 = b.w > 0.5 ? step(0.12, rd.y) : 0.0;
      c = mix(c, mix(d, c, 0.62 * in1), dusk);
    }
    // ---- The moon's own far hills, along the horizon, and the ground before them ----
    float hk = fogAtmo[7].w;
    if (hk > 0.0 && rd.y < 0.09) {
      float a = atan(rd.z, rd.x) / 6.28319, side = sign(rd.x * sun.z - rd.z * sun.x);
      for (int i = 0; i < 2; i++) {
        float k = float(i), F = 4.0 + 5.0 * k;
        float e = 0.016 / F * 2.0;
        #define HILL(q) ((0.052 - 0.03 * k) * smoothstep(0.38, 0.78, nz(vec2((q) * F, 0.21 + 0.4 * k)).r) + 0.012 * nz(vec2((q) * F * 4.0, 0.6)).r + 0.004 - 0.02 * (1.0 - hk) * 4.0)
        float h = HILL(a), h1 = HILL(a + e), g = fwidth(rd.y);
        // Lit on the slopes that face the sun: spurs run down from the ridge, each with its shaded side.
        float w = a + side * (h - rd.y) * 0.13;
        float spur = nz(vec2(w * F * 7.0, 0.35 + 0.3 * k)).r * 0.7 + nz(vec2(w * F * 23.0, 0.8)).r * 0.3;
        float lit = seam(spur - 0.45 + (h1 - h) * side * -20.0, 0.02);
        vec3 m = uHills * (0.86 + 0.12 * k) * mix(vec3(0.17, 0.16, 0.33), vec3(1.0), lit);
        c = mix(c, m, smoothstep(h + g, h - g, rd.y));
      }
      c = mix(c, uHills * 0.98, smoothstep(0.004, -0.004, rd.y + 0.004));
    }
    if (fogAtmo[3].z > 0.0) c = mix(c, fogAtmo[6].xyz, fogAtmo[3].z);
    gl_FragColor = vec4(c, 1.0);
  }`;

export interface MoonMats {
  solid: THREE.ShaderMaterial;
  shade: THREE.ShaderMaterial;
  glass: THREE.ShaderMaterial;
  glow: THREE.ShaderMaterial;
  sky: THREE.ShaderMaterial;
}
let made: MoonMats | null = null;
/** The materials, made once. */
export function moonMats(): MoonMats {
  if (made) return made;
  tripNoise();
  const mat = (name: string, vertexShader: string, fragmentShader: string, o: THREE.ShaderMaterialParameters = {}) =>
    new THREE.ShaderMaterial({ name: `moon-${name}`, uniforms: U({ ...MOON_U }), vertexShader, fragmentShader, fog: true, side: THREE.DoubleSide, ...o });
  made = {
    solid: mat('solid', VERT, FRAG),
    shade: mat('shade', SHADE_VERT, SHADE_FRAG, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MinEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }),
    glass: mat('glass', GLASS_VERT, GLASS_FRAG, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    glow: glowMat(),
    sky: mat('sky', SKY_VERT, SKY_FRAG, { depthWrite: false }),
  };
  made.glow.name = 'moon-glow';
  return made;
}
export { BEND, TRIP };
