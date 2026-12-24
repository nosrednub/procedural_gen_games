// What the sea is painted with: one material for everything solid (sand, rock, coral, kelp, stone, wood: flat
// tones, stippled seams and ink, as the arm and the cabin are drawn), one for the surface seen from both sides,
// and one for the far water behind it all. What sways, beats or closes does so in the vertex shader. The water
// between, and the net of light over everything, are the air's (trip-sea-air.ts).
import * as THREE from 'three';
import './trip-sea-air';
import { SEAM_GLSL, TRIP, U, glowMat, tripNoise } from './trip-mat';

/** What a corner that isn't a built face is (Solid.vert's `h` where `w` is 0): how it is drawn and how it moves. */
export const KIND = { SAND: 0, ROCK: 1, SWAY: 2, SOFT: 3, CORAL: 4, FLAP: 5, SWIM: 6, FAN: 7 } as const;

export const SEA_U = {
  /** The hand's fingertips (scene), and how far round them soft things give way (m; 0: the hand is in). */
  uHand: { value: new THREE.Vector4(0, -99, 0, 0) },
  /** The water's drift (m/s along x, z), eased: which way everything leans. */
  uDrift: { value: new THREE.Vector2(0.5, 0.2) },
};

const VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  attribute vec4 aCol;
  attribute vec4 aLit;
  attribute vec4 aFace;
  uniform float uTime;
  uniform vec4 uHand;
  uniform vec2 uDrift;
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
    float kind = aFace.z > 0.0 ? 0.0 : aFace.w;
    vec3 wp0 = (modelMatrix * vec4(p, 1.0)).xyz;
    if ((kind > 1.5 && kind < 3.5) || kind > 6.5) {
      // Rooted things: they lean with the slow water, the more the higher up (aFace.x: how many metres their
      // tips give), each a little after its neighbour (y), and bend aside from the hand and from the car.
      float t = uTime * 0.55 + aFace.y;
      float g = aFace.x;
      vec2 s = uDrift * (0.55 + 0.45 * sin(t)) + vec2(sin(t * 1.7 + g * 1.3), cos(t * 1.3 + g)) * 0.35;
      p.xz += s * g;
      p.y -= dot(s, s) * g * 0.16;
      vec3 q = wp0 + p - position;
      vec3 a = q - uHand.xyz;
      float r = uHand.w * (kind > 2.5 ? 0.7 : 1.0);
      float k = r > 0.0 ? 1.0 - smoothstep(0.0, r, length(a)) : 0.0;
      // (An anemone draws its fingers in; anything else swings aside.)
      if (kind > 2.5 && kind < 3.5) p.y -= k * g * 1.6;
      p += normalize(a * vec3(1.0, 0.3, 1.0) + 1e-3) * k * min(g, 1.0) * (kind < 2.5 ? 0.5 : 0.0);
    } else if (kind > 4.5 && kind < 5.5) {
      // Wings and flippers: x how far out along the wing (signed), y how late its beat is. Up slowly, down with a push.
      float t = uTime * vCol.a * 6.0 + aFace.y;
      float w = sin(t - abs(aFace.x) * 1.1) + 0.25 * sin(2.0 * t);
      p.y += abs(aFace.x) * w * 0.55;
      n.z -= sign(aFace.x) * cos(t) * 0.35;
      vCol.a = 0.0;
    } else if (kind > 5.5) {
      // A body that swims with its tail: x metres behind the shoulders, y its beat's lateness.
      float t = uTime * vCol.a * 6.0 + aFace.y;
      float b = max(0.0, aFace.x);
      p.y += sin(t - b * 0.28) * b * b * 0.012;
      vCol.a = 0.0;
    }
    vN = mat3(modelMatrix) * n;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D uNoise;
  uniform vec3 uUp, uDown, uKey, uKeyDir;
  uniform float uNear;
  varying vec4 vCol;
  varying vec3 vLit;
  varying vec4 vFace;
  varying vec3 vN;
  varying vec3 vL;
${SEAM_GLSL}
  void main() {
    vec3 N = normalize(vN);
    vec3 V = cameraPosition - vFogW;
    float dist = length(V);
    V /= dist;
    if (dist < uNear && seam(dist / uNear - 0.75, 0.12) < 0.5) discard;
    // (Thin things, leaves and fans, are lit on the side that is seen.)
    if (dot(N, V) < 0.0) N = -N;
    bool built = vFace.z > 0.0;
    float kind = built ? 9.0 : vFace.w;
    vec3 an = abs(N);
    vec2 uv = an.y > max(an.x, an.z) ? vL.xz : an.x > an.z ? vec2(vL.z, vL.y) : vec2(vL.x, vL.y);
    vec4 big = texture2D(uNoise, uv / 64.0);
    vec4 fine = texture2D(uNoise, uv / 8.0);
    float near = 1.0 - smoothstep(18.0, 60.0, dist);
    vec3 alb = vCol.rgb;
    float ink = 0.0;
    if (kind < 0.5) {
      // Sand: broad patches of tone, and the ripples the water leaves, drawn as broken strokes: a lit side and a dark.
      alb *= 0.93 + 0.12 * step(0.5, big.r) + 0.05 * step(0.56, big.g);
      float w = (vL.x * 0.8 + vL.z * 0.6) * 0.62 + (big.g - 0.5) * 9.0 + (fine.r - 0.5) * 0.9;
      float k = fract(w), g = fwidth(w);
      float on = (1.0 - smoothstep(0.12, 0.4, g)) * step(0.44, fine.g) * step(0.42, big.r) * (1.0 - smoothstep(0.35, 0.6, 1.0 - an.y));
      ink = on * 0.34 * (smoothstep(0.0, g, k) - smoothstep(0.13, 0.13 + g, k));
      alb *= 1.0 + on * 0.12 * (smoothstep(0.13, 0.13 + g, k) - smoothstep(0.34, 0.34 + g, k));
      if (dist < 24.0) {
        // Close by: grains and small shells, each with its dark side.
        float a = texture2D(uNoise, uv / 2.3).g, b = texture2D(uNoise, (uv + vec2(0.035, 0.025)) / 2.3).g;
        float fw = fwidth(a) + 0.01, f = 1.0 - smoothstep(8.0, 24.0, dist);
        float stone = smoothstep(0.68 - fw, 0.68 + fw, a), shade = smoothstep(0.68 - fw, 0.68 + fw, b) * (1.0 - stone);
        alb *= 1.0 + f * (0.22 * stone - 0.3 * shade);
      }
    } else if (kind < 1.5) {
      // Rock: beds, a line where some of them meet, a few cracks.
      float bed = vL.y * 0.42 + big.r * 3.0;
      float k = fract(bed), g = fwidth(bed);
      alb *= 0.88 + 0.22 * step(0.5, fract(floor(bed) * 0.618));
      ink = clamp(1.2 - min(k, 1.0 - k) / max(g * 1.1, 1e-4), 0.0, 1.0) * (1.0 - smoothstep(0.25, 0.6, g)) * (1.0 - smoothstep(0.55, 0.85, an.y)) * 0.4 * step(0.45, fine.g);
      ink = max(ink, (1.0 - smoothstep(0.0, 0.14, fine.b)) * 0.4 * near);
      alb *= 0.92 + 0.16 * step(0.5, fine.r) * near;
    } else if (kind < 3.5) {
      alb *= 0.92 + 0.14 * step(0.5, fine.r) * near;
    } else if (kind < 4.5) {
      // Coral: x says how: 0 dotted with polyps, 1 the winding grooves of a brain coral, 2 plain.
      if (vFace.x < 0.5) {
        float a = texture2D(uNoise, (vL.xz + vL.y * vec2(0.7, 1.1)) / 1.6).g;
        float fw = fwidth(a) + 0.01;
        alb *= 1.0 + 0.34 * smoothstep(0.64 - fw, 0.64 + fw, a) * near - 0.12 * step(a, 0.4) * near;
      } else if (vFace.x < 1.5) {
        float a = texture2D(uNoise, (vL.xz + vL.y * vec2(0.6, -0.8)) / 5.0).r + 0.35 * texture2D(uNoise, (vL.xz - vL.y * vec2(0.5, 0.7)) / 2.1).r;
        float k = fract(a * 13.0), fw = fwidth(a * 13.0);
        ink = 0.5 * (1.0 - smoothstep(0.3, 0.3 + fw, abs(k - 0.5) * 2.0)) * (1.0 - smoothstep(0.4, 0.9, fw));
      }
      alb *= 0.94 + 0.12 * step(0.5, fine.r) * near;
    } else if (kind > 6.5 && !built) {
      // A sea fan: lace, open between its threads (far off, whole).
      if (dist < 24.0 && texture2D(uNoise, uv / 1.5).b > 0.36 + 0.02 * dist) discard;
      alb *= 0.9 + 0.2 * step(0.5, big.r);
    } else if (built) {
      // A face of something built: an ink line round it, a little under two pixels at any distance.
      vec2 e = min(vFace.xy, vFace.zw - vFace.xy);
      vec2 w = fwidth(vFace.xy);
      vec2 a = 1.0 - smoothstep(w * 0.7, w * 1.7, e);
      ink = max(a.x, a.y) * (1.0 - smoothstep(0.12, 0.45, max(w.x / vFace.z, w.y / vFace.w))) * 0.75;
      alb *= 0.9 + 0.14 * step(0.52, fine.r) * near + 0.06 * step(0.5, big.r);
      // (Years under the sea: stains running down, growth in patches.)
      float grown = smoothstep(0.6, 0.62, big.g * 0.6 + fine.r * 0.4 + 0.08 * N.y);
      alb = mix(alb, alb * vec3(0.55, 0.85, 0.62), grown * 0.6);
    }
    // Rounded edges are drawn too: where the surface turns away from us.
    float turn = abs(dot(N, V));
    if (!built && kind > 0.5) ink = max(ink, (1.0 - smoothstep(0.14, 0.3, turn)) * 0.7 * (1.0 - smoothstep(40.0, 150.0, dist)));
    // Three tones, by how the surface faces the light coming down.
    float grain = (fine.g - 0.5) * 0.26 * (1.0 - smoothstep(20.0, 70.0, dist));
    float f = dot(N, uKeyDir) + grain;
    float gf = min(fwidth(f), 0.05) + 0.004;
    float hi = seam(f - 0.5, gf);
    float mid = seam(f + 0.02, gf);
    vec3 light = mix(uDown, uUp, N.y * 0.5 + 0.5) * (0.62 + 0.38 * mid) + uKey * (0.3 * mid + 0.7 * hi);
    float l = max(vLit.r, max(vLit.g, vLit.b));
    if (l > 0.004) {
      float s = sqrt(l) * 5.0 + grain * 1.6;
      float base = floor(s);
      float step5 = base + seam(fract(s) - 0.5, fwidth(s) + 0.05);
      light += vLit / l * (step5 * step5 / 25.0);
    }
    vec3 c = alb * light;
    c = mix(c, c * vec3(0.14, 0.17, 0.26), ink);
    float em = vCol.a;
    if (em > 0.003) c = mix(c, vCol.rgb * (built ? 1.0 - 0.75 * ink : 0.75 + 0.35 * hi + 0.14 * mid - 0.5 * ink) * 2.0, em);
    gl_FragColor = vec4(c, 1.0);
    vec3 raw = gl_FragColor.rgb;
    #include <fog_fragment>
    gl_FragColor.rgb = mix(gl_FragColor.rgb, raw, em * 0.4);
  }`;

// ---- The surface: one sheet round the car, the sea from above, a ceiling of light from below ----
const TOP_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const TOP_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D uNoise;
  uniform vec4 uShore;
${SEAM_GLSL}
  void main() {
    vec3 ro = cameraPosition;
    vec3 rd = vFogW - ro;
    float L = length(rd);
    rd /= L;
    float t0;
    float wet = seaWet(ro, rd, t0);
    if (L < t0 + 0.02) discard;
    float t = fogAtmo[1].w;
    vec2 p = vFogW.xz + fogAtmo[3].xy;
    vec3 c;
    if (rd.y > 0.0) {
      if (wet <= 0.0) discard;
      // From below: wide moving cells of light, brightest straight up and toward the sun, drawn flat.
      float slow = t * 0.16;
      vec2 q = p * 0.25 + 0.4 * vec2(sin(p.y * 0.196 + t * 0.4), cos(p.x * 0.196 - t * 0.3));
      float a = seaNet(q, slow);
      float b = seaNet(p, t * 0.3);
      float w = fwidth(a) + 0.003;
      float fade = 1.0 - smoothstep(0.05, 0.3, w);
      vec2 s = normalize(fogAtmo[0].xz + 1e-5) * 0.42;
      float sun = max(0.0, 1.0 - length(rd.xz / max(rd.y, 0.05) - s / 0.9) * 0.42);
      vec3 base = fogAtmo[2].xyz;
      c = base * (0.8 + 0.14 * sun);
      vec3 lit = mix(base * 1.25 + 0.06, vec3(1.0, 0.98, 0.84), 0.16 + 0.6 * sun);
      c = mix(c, c * 0.8, (1.0 - smoothstep(0.24 - w, 0.24 + w, a)) * fade * 0.8);
      c = mix(c, lit, smoothstep(0.41 - w, 0.41 + w, a) * (0.4 + 0.6 * fade) * 0.55);
      c = mix(c, lit * 1.25, smoothstep(0.5 - w, 0.5 + w, a) * fade * 0.85);
      c = mix(c, lit * 1.3, smoothstep(0.52, 0.54, b) * 0.35 * (1.0 - smoothstep(14.0, 46.0, L)));
      c = mix(c, vec3(1.15, 1.08, 0.86), smoothstep(0.55, 1.0, sun) * 0.75);
      gl_FragColor = vec4(c, 1.0);
    } else {
      if (wet > 0.0) discard;
      // From above: shallow and clear at the edge, blue-green further out; ripples as thin gleams; foam running up the sand.
      vec2 w0 = vFogW.xz - uShore.xy;
      w0 = vec2(dot(w0, uShore.zw), dot(w0, vec2(-uShore.w, uShore.z)));
      float d = w0.x + (w0.y > 0.0 ? 34.0 * smoothstep(6.0, 120.0, w0.y) : 10.0 * smoothstep(6.0, 70.0, -w0.y));
      float n = texture2D(uNoise, p / 32.0).r, n2 = texture2D(uNoise, p / 12.0 + vec2(t * 0.008, 0.0)).g;
      float a = texture2D(uNoise, p / 32.0 + vec2(t * 0.006, 0.0)).g, b = texture2D(uNoise, p * 0.0625 - vec2(0.0, t * 0.008)).g;
      float h = a + b - 1.0, g = fwidth(h) + 0.002;
      vec3 shoal = vec3(0.28, 0.72, 0.62), deep = vec3(0.03, 0.27, 0.42);
      float o = d + (n - 0.5) * 26.0;
      c = mix(shoal, vec3(0.09, 0.5, 0.55), smoothstep(16.0, 17.5, o));
      c = mix(c, vec3(0.05, 0.38, 0.5), smoothstep(48.0, 51.0, o));
      c = mix(c, deep, smoothstep(110.0, 118.0, o));
      float far = 1.0 - smoothstep(30.0, 220.0, L);
      c = mix(c, c * 0.82, smoothstep(0.05, 0.05 + g, -h) * far);
      float gleam = smoothstep(0.09, 0.09 + g, h) * (1.0 - smoothstep(0.125, 0.125 + g, h)) * far;
      vec3 sd = normalize(vec3(-fogAtmo[0].x, fogAtmo[0].y, -fogAtmo[0].z));
      float glit = pow(max(0.0, dot(normalize(vec3(rd.x, -rd.y * 1.0, rd.z)), normalize(fogAtmo[0].xyz))), 8.0);
      c = mix(c, vec3(0.85, 0.96, 0.92), clamp(gleam * 0.7 + glit * step(0.56, n2) * 0.8, 0.0, 1.0));
      // The waves: three lines of foam running in, breaking up as they come.
      float run = t * 0.16;
      float foam = 0.0;
      for (int i = 0; i < 3; i++) {
        float u = fract(run + float(i) / 3.0);
        float at = mix(26.0, -1.6, 1.0 - (1.0 - u) * (1.0 - u) * 0.98 - 0.02);
        float x = d + (n - 0.5) * 5.0 - at;
        float wide = mix(0.5, 1.7, u) * smoothstep(0.0, 0.25, u);
        foam = max(foam, step(0.0, x) * step(x, wide * (0.6 + n2)) * (1.0 - smoothstep(0.85, 1.0, u)));
        foam = max(foam, step(0.0, x) * step(x, wide * 4.5) * step(0.6, n2) * (1.0 - u * 0.5) * 0.7);
      }
      foam = max(foam, smoothstep(1.6, 0.4, abs(d + 0.4 + 1.6 * sin(run * 18.85 + n * 5.0) + (n2 - 0.5) * 2.0)) * 0.8);
      // (Foam is bubbles: open in the middle, closed at its edge.)
      foam *= 0.45 + 0.55 * step(0.5, texture2D(uNoise, p / 5.0 + vec2(0.0, t * 0.02)).g);
      c = mix(c, vec3(0.96, 0.98, 0.95), foam);
      float edge = d + 1.8 * sin(run * 18.85 + n * 5.0) + 2.2;
      if (edge < 0.0) discard;
      gl_FragColor = vec4(c, mix(0.45, 0.97, smoothstep(0.0, 26.0, d)));
      gl_FragColor.a = max(gl_FragColor.a, foam);
      float k = L * 0.0011;
      gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogAtmo[4].xyz, fogAtmo[5].xyz, 0.12), (1.0 - exp(-k * k)) * 0.8);
      float un;
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.75, 0.93, 0.9), seaLip(vFogW, un) * 0.85);
      return;
    }
    // (The further off, the more it is one sheet of light: it must never outshine what swims under it.)
    vec4 air = atmoAir(vFogW);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, air.rgb, max(air.a, 1.0 - exp(-max(L - 5.0, 0.0) / 34.0)));
    float un;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.75, 0.93, 0.9), seaLip(vFogW, un) * 0.85);
  }`;

// ---- The far water: a shell round everything, where nothing else is (over the surface it leaves the sky alone) ----
const FAR_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
    gl_Position.z = gl_Position.w * 0.999999;
  }`;
const FAR_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  void main() {
    vec3 rd = normalize(vFogW - cameraPosition);
    float t0;
    if (seaWet(cameraPosition, rd, t0) <= 0.0) discard;
    gl_FragColor = vec4(atmoSky(rd), 1.0);
    if (fogAtmo[0].w < 4.0) {
      float un;
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.75, 0.93, 0.9), seaLip(vFogW, un) * 0.85);
    }
  }`;

export interface SeaMats {
  solid: THREE.ShaderMaterial;
  glow: THREE.ShaderMaterial;
  top: THREE.ShaderMaterial;
  far: THREE.ShaderMaterial;
}
let made: SeaMats | null = null;
/** The materials, made once. */
export function seaMats(): SeaMats {
  if (made) return made;
  tripNoise();
  const mat = (name: string, vertexShader: string, fragmentShader: string, extra: Record<string, THREE.IUniform>, o: THREE.ShaderMaterialParameters = {}) =>
    new THREE.ShaderMaterial({ name: `sea-${name}`, uniforms: U({ ...SEA_U, ...extra }), vertexShader, fragmentShader, fog: true, side: THREE.DoubleSide, ...o });
  made = {
    solid: mat('solid', VERT, FRAG, {}),
    glow: glowMat(),
    // (xy where the water's edge crosses the road, scene; zw which way the road runs into the water.)
    top: mat('top', TOP_VERT, TOP_FRAG, { uShore: { value: new THREE.Vector4() } }, { transparent: true, depthWrite: false }),
    far: mat('far', FAR_VERT, FAR_FRAG, {}, { depthWrite: false }),
  };
  made.glow.name = 'sea-glow';
  // (Light far off is lost in water altogether: nothing may shine through to where the ground is no longer drawn.)
  made.glow.fragmentShader = made.glow.fragmentShader.replace('air.a * 0.72', 'air.a');
  return made;
}
export { TRIP };
