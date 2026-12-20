// The vehicles' own material (never shared with buildings): physically lit paint under
// a clear coat, dark glass that mirrors the sky, chrome, rubber, lamp lenses that glow
// at night and when braking or signalling, number plates, spoked rims that spin and
// smear with speed, and the wear of the road (grime low down and round the wheels,
// dust on top in dry weather), all keyed on the vehicle's own frame (x front, y up,
// z right) so nothing swims as it drives.
//
// The sky is reflected analytically (a horizon-to-zenith gradient, a darker ground
// and the sun) from the sky dome's own colours, so no environment map is needed.
// If the scene later gets a real one (scene.environment), set VEHICLE_ENV.useSceneEnv.
//
// Each vehicle owns one material from a pool (its paint colour, wheel turn, brake and
// indicators are uniforms); all share one compiled program.
import * as THREE from 'three';
import { SK } from './traffic-geo';

/** What every vehicle shares: the lamps' night, the sky's colours, how wet and dusty the road is. */
export const VEH_SHARED = {
  uNight: { value: 0 },
  uTop: { value: new THREE.Color(0.35, 0.5, 0.75) },
  uHor: { value: new THREE.Color(0.75, 0.8, 0.85) },
  uSunDir: { value: new THREE.Vector3(0.3, 0.6, 0.3).normalize() },
  uSunCol: { value: new THREE.Color(0.12, 0.11, 0.1) },
  uWet: { value: 0 },
  uTime: { value: 0 },
};
/** Hook for later: when the renderer gets a real environment map, the analytic sky can step aside. */
export const VEHICLE_ENV = { useSceneEnv: false };

let skyU: Record<string, { value: unknown }> | null = null;
/** Find the sky dome once (a mesh whose shader has top/hor/sunDir) and copy its colours each frame. */
export function syncSky(root: THREE.Object3D | null): void {
  if (!skyU && root) {
    let top: THREE.Object3D = root;
    while (top.parent) top = top.parent;
    top.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (!skyU && m && (m as THREE.ShaderMaterial).isShaderMaterial && m.uniforms?.top && m.uniforms?.hor && m.uniforms?.sunDir) skyU = m.uniforms as never;
    });
  }
  if (!skyU) return;
  VEH_SHARED.uTop.value.copy(skyU.top.value as THREE.Color);
  VEH_SHARED.uHor.value.copy(skyU.hor.value as THREE.Color);
  VEH_SHARED.uSunDir.value.copy(skyU.sunDir.value as THREE.Vector3);
  if (skyU.sunCol) VEH_SHARED.uSunCol.value.copy(skyU.sunCol.value as THREE.Color);
}

export interface VehU {
  uPaint: { value: THREE.Color };
  /** Distance travelled, metres (wheels turn by it), and speed m/s (the rims smear). */
  uDist: { value: number };
  uSpeed: { value: number };
  /** 0..1 brake lamps. */
  uBrake: { value: number };
  /** Indicators lit right now: x left, y right (the blink is applied by the caller). */
  uBlink: { value: THREE.Vector2 };
  /** Door and panel seams along x (side panels), w: the bonnet's back edge (top). */
  uSeams: { value: THREE.Vector4 };
  /** 0..1 how dirty, and whether the paint is metallic. */
  uDirt: { value: number };
  uMetal: { value: number };
  /** Plate colour (white, yellow, blue...) and its characters' colour. */
  uPlate: { value: THREE.Color };
  uPlateInk: { value: THREE.Color };
  /** Where the headrests sit seen through the glass (x of the front and rear rows; 0 = none). */
  uSeats: { value: THREE.Vector2 };
  /** Height of the waist line (glass starts above it). */
  uBelt: { value: number };
  /**
   * How opaque the glass is face-on (1: the traffic's dark mirror; lower: see-through, the family car's
   * glass, drawn by its own transparent material). Grazing angles go on toward 1 (Fresnel).
   */
  uGlassA: { value: number };
  /** 0..1 snow lying on its roof, bonnet and luggage (the family car's: car-body.ts sets it from env.snowCover). */
  uSnow: { value: number };
}

const VERT_PARS = /* glsl */ `
attribute float aKind;
attribute vec4 aAux;
varying float vKind;
varying vec3 vL;
varying vec3 vLN;
varying vec4 vAux;
varying vec3 vWN;
varying vec3 vWP;
`;
const VERT_MAIN = /* glsl */ `
vKind = aKind;
vL = position;
vLN = normal;
vAux = aAux;
vWN = normalize(mat3(modelMatrix) * normal);
vWP = (modelMatrix * vec4(position, 1.0)).xyz;
`;

const FRAG_PARS = /* glsl */ `
uniform float uNight;
uniform vec3 uTop;
uniform vec3 uHor;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform float uWet;
uniform vec3 uPaint;
uniform float uDist;
uniform float uSpeed;
uniform float uBrake;
uniform vec2 uBlink;
uniform vec4 uSeams;
uniform float uDirt;
uniform float uMetal;
uniform vec3 uPlate;
uniform vec3 uPlateInk;
uniform vec2 uSeats;
uniform float uBelt;
uniform float uSnow;
uniform float uGlassA;
varying float vKind;
varying vec3 vL;
varying vec3 vLN;
varying vec4 vAux;
varying vec3 vWN;
varying vec3 vWP;
float vh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(vh(i), vh(i + vec2(1, 0)), f.x), mix(vh(i + vec2(0, 1)), vh(i + vec2(1, 1)), f.x), f.y);
}
// A thin dark line at distance d, anti-aliased by the pixel's footprint.
float seam(float d, float w) { float fw = max(fwidth(d), 1e-4); return 1.0 - smoothstep(w, w + fw * 1.2, abs(d)); }
// The sky seen in a reflection: ground below, horizon glow, zenith, and the sun.
vec3 skyEnv(vec3 r, float rough) {
  float y = r.y;
  vec3 up = mix(uHor, uTop, smoothstep(0.0, 0.55, y));
  vec3 ground = uHor * vec3(0.46, 0.43, 0.38) * 0.55;
  float edge = 0.02 + rough * 0.35;
  vec3 c = mix(ground, up, smoothstep(-edge, edge, y));
  c += uHor * 0.35 * exp(-abs(y) * mix(30.0, 4.0, rough));
  float sd = max(dot(r, uSunDir), 0.0);
  float sp = mix(1800.0, 8.0, rough);
  c += uSunCol * pow(sd, sp) * mix(60.0, 1.0, rough) * smoothstep(-0.05, 0.05, uSunDir.y);
  return c;
}
// A wheel's spokes: angle a, radius rr (0 hub .. 1 rim lip).
float spokes(float a, float rr, float n) {
  float s = smoothstep(0.55, 0.85, cos(a * n) * 0.5 + 0.5);
  float body = step(rr, 0.92) * step(0.22, rr);
  return max(s * body, step(rr, 0.24));
}
// Five lug nuts on a ring between the spokes, and the centre cap: 0..1.
float lugs(float a, float rr) {
  float an = mod(a + 0.6283, 1.2566) - 0.6283;
  float nut = 1.0 - smoothstep(0.035, 0.05, length(vec2(rr - 0.31, an * rr)));
  return nut;
}
`;

// Surface kind numbers used in the shader, kept in step with SK (traffic-geo.ts).
const K = SK as Record<string, number>;
const COLOR = /* glsl */ `
#include <color_fragment>
float vk = floor(vKind + 0.5);
float vRough = 0.5;
float vMet = 0.0;
float vCoat = 0.0;
vec3 vEmit = vec3(0.0);
float vSpecBoost = 0.0;
{
  vec3 c = diffuseColor.rgb;
  float wetK = uWet;
  // Ground grime: low on the body, round the wheel arches; dust on top when dry.
  float low = smoothstep(0.62, 0.12, vL.y);
  float dirtN = vn(vL.xz * vec2(3.0, 8.0) + vL.y * 5.0) * 0.6 + vn(vL.xy * 21.0) * 0.4;
  vec3 dirtC = vec3(0.36, 0.31, 0.24);
  if (vk == ${K.paint}.0) {
    // White vertex colour means "the body colour"; any other colour is a fixed paint (a stripe, a cream box).
    c = mix(c, uPaint, step(0.995, min(c.r, min(c.g, c.b))));
    // Metallic flake shimmer.
    c *= 1.0 + uMetal * (vh(floor(vL.xy * 140.0) + floor(vL.z * 140.0)) - 0.5) * 0.08;
    // Panel seams on the sides (doors), and the bonnet's back edge on top.
    float side = smoothstep(0.55, 0.8, abs(vLN.z));
    float inBody = step(0.32, vL.y) * step(vL.y, uBelt - 0.02);
    float sl = max(max(seam(vL.x - uSeams.x, 0.004), seam(vL.x - uSeams.y, 0.004)), seam(vL.x - uSeams.z, 0.004)) * side * inBody;
    float top = smoothstep(0.6, 0.85, vLN.y);
    sl = max(sl, seam(vL.x - uSeams.w, 0.004) * top * step(0.0, uSeams.w + 9.0));
    c *= 1.0 - 0.6 * sl;
    // A faint shoulder highlight line just under the waist.
    c *= 1.0 + 0.05 * seam(vL.y - (uBelt - 0.11), 0.006) * side;
    float g = clamp(low * (0.55 + 0.6 * dirtN) * (0.35 + uDirt), 0.0, 1.0);
    c = mix(c, dirtC * (0.75 + 0.3 * dirtN), g * 0.75);
    float dust = smoothstep(0.7, 0.95, vLN.y) * uDirt * (1.0 - wetK) * (0.4 + 0.6 * dirtN);
    c = mix(c, vec3(0.62, 0.56, 0.47), dust * 0.35);
    // Wet: the paint a shade deeper, the grime darker and run into streaks.
    c *= 1.0 - 0.07 * wetK;
    c = mix(c, c * (0.8 + 0.2 * vn(vec2(vL.x * 14.0, vL.y * 1.5))), wetK * g);
    vRough = 0.3 + 0.2 * vn(vL.xz * 2.0) + g * 0.5 + dust * 0.4 - wetK * 0.15;
    vMet = uMetal * (1.0 - g);
    vCoat = (1.0 - g) * (1.0 - dust * 0.7);
    // Snow lying on the flat tops (roof, bonnet), thinning to the edges.
    float snowT = smoothstep(0.6, 0.9, vLN.y) * smoothstep(0.15, 0.45, uSnow * (0.7 + 0.6 * vn(vL.xz * 5.0)));
    c = mix(c, vec3(0.9, 0.92, 0.95) * (0.94 + 0.06 * vn(vL.xz * 23.0)), snowT);
    vRough = mix(vRough, 0.85, snowT);
    vMet *= 1.0 - snowT;
    vCoat *= 1.0 - snowT;
  } else if (vk == ${K.glass}.0) {
    c = uGlassA < 0.999 ? vec3(0.035, 0.045, 0.045) : vec3(0.018, 0.022, 0.026);
    // Seats and heads seen through the glass: dark shapes just a little lighter than the cabin.
    float side = step(0.5, abs(vLN.z));
    float hr = 0.0;
    if (uSeats.x != 0.0) hr = max(hr, 1.0 - smoothstep(0.1, 0.16, length((vL.xy - vec2(uSeats.x, uBelt + 0.32)) * vec2(1.0, 0.8))));
    if (uSeats.y != 0.0) hr = max(hr, 1.0 - smoothstep(0.1, 0.16, length((vL.xy - vec2(uSeats.y, uBelt + 0.3)) * vec2(1.0, 0.8))));
    c += vec3(0.03, 0.028, 0.026) * hr * side;
    c += vec3(0.02) * smoothstep(uBelt + 0.15, uBelt, vL.y) * side;
    vRough = 0.03 + 0.05 * dirtN * low;
    vSpecBoost = 1.0;
  } else if (vk == ${K.tyre}.0) {
    c = vec3(0.032, 0.032, 0.034);
    // Sidewall: lettering as a broken band; tread: grooves that turn (blur with speed).
    vec2 d = vL.xy - vAux.xy;
    float a = atan(d.y, d.x) + uDist / max(0.1, vAux.w);
    float rr = length(d) / max(0.05, vAux.w);
    float sideW = step(0.6, abs(vLN.z));
    float band = step(0.8, rr) * step(rr, 0.9) * step(0.55, vh(vec2(floor(a * 30.0), 1.0))) * sideW;
    float blur = clamp(uSpeed * 0.06, 0.0, 1.0);
    c += vec3(0.05) * band * (1.0 - blur);
    float tread = step(0.5, fract(a * 40.0 / 6.2832)) * (1.0 - sideW);
    c *= 1.0 - 0.35 * tread * (1.0 - blur);
    c = mix(c, dirtC * 0.4, low * 0.4 * uDirt);
    vRough = 0.88;
  } else if (vk == ${K.chrome}.0) {
    c = vec3(0.8, 0.82, 0.84) * diffuseColor.rgb;
    vRough = 0.16 + 0.3 * low * uDirt;
    vMet = 1.0;
  } else if (vk == ${K.head}.0) {
    // A lens over a reflector: fine facets.
    float facets = vh(floor(vL.zy * 60.0));
    c = vec3(0.75, 0.76, 0.78) * (0.85 + 0.15 * facets);
    vRough = 0.08;
    vMet = 0.6;
    vEmit = vec3(1.0, 0.93, 0.78) * (0.05 + 3.2 * uNight);
  } else if (vk == ${K.tail}.0) {
    c = vec3(0.5, 0.03, 0.02);
    vRough = 0.12;
    float f = vh(floor(vL.zy * 40.0));
    vEmit = vec3(1.0, 0.05, 0.02) * ((0.05 + 0.9 * uNight) * (0.85 + 0.15 * f) + uBrake * 2.6);
  } else if (vk == ${K.ind}.0) {
    c = vec3(0.7, 0.36, 0.05);
    vRough = 0.12;
    float on = vL.z < 0.0 ? uBlink.x : uBlink.y;
    vEmit = vec3(1.0, 0.45, 0.05) * on * 3.0;
  } else if (vk == ${K.plate}.0) {
    // Characters: a row of blocks with gaps, across the plate.
    float u = vL.z;
    float v = vL.y;
    float cell = floor(u / 0.052);
    float inChar = step(0.012, fract(u / 0.052) * 0.052) * step(fract(u / 0.052) * 0.052, 0.04);
    float bits = step(0.45, vh(vec2(cell, floor(v / 0.018))));
    float body = step(abs(fract((v + 0.009) / 0.11) - 0.5), 0.3);
    c = mix(uPlate, uPlateInk, inChar * mix(0.6, 1.0, bits) * body * 0.9);
    c = mix(c, dirtC, uDirt * 0.25);
    vRough = 0.4;
    vEmit = uPlate * uNight * 0.25;
  } else if (vk == ${K.rim}.0) {
    vec2 d = vL.xy - vAux.xy;
    float rr = length(d) / max(0.05, vAux.z);
    float a0 = atan(d.y, d.x);
    float spin = uDist / max(0.1, vAux.w);
    // Motion blur: average the spoke pattern over the angle turned in a 1/30 s shutter.
    float sweep = min(uSpeed / max(0.1, vAux.w) / 30.0, 1.3);
    float n = 5.0;
    float acc = 0.0;
    for (int i = 0; i < 6; i++) acc += spokes(a0 + spin + sweep * (float(i) / 5.0 - 0.5), rr, n);
    acc /= 6.0;
    vec3 metal = c * vec3(0.85, 0.86, 0.88);
    c = mix(vec3(0.05, 0.05, 0.055), metal, acc);
    // Lug nuts and the centre cap: sharp standing still, lost in the blur at speed.
    float still = 1.0 - clamp(sweep * 1.6, 0.0, 1.0);
    float nut = lugs(a0 + spin, rr) * still;
    c = mix(c, metal * 0.55, nut);
    c = mix(c, metal * 1.12, (1.0 - smoothstep(0.1, 0.13, rr)));
    c *= 1.0 - 0.45 * seam(rr - 0.13, 0.012);
    c *= 1.0 - 0.5 * seam(rr - 0.93, 0.02);
    c = mix(c, dirtC * 0.6, uDirt * 0.5 * smoothstep(0.5, 1.0, rr));
    vRough = 0.3;
    vMet = 0.8 * acc;
  } else if (vk == ${K.grille}.0) {
    float sl = step(0.5, fract(vL.y / 0.032));
    c = mix(c * 0.25, c * 0.9, sl);
    vRough = 0.45;
    vMet = 0.3;
  } else if (vk == ${K.rubber}.0) {
    // Window rubber, black plastic: always near black (hull trim carries the body's white).
    c = min(c, vec3(0.07)) * 0.8 + vec3(0.012);
    vRough = 0.62;
  } else if (vk == ${K.interior}.0) {
    c = c * 0.6;
    vRough = 0.9;
  } else if (vk == ${K.board}.0) {
    float f = vn(vec2(vL.x * 0.8, vL.y * 30.0 + vL.z * 30.0));
    c *= 0.82 + 0.25 * f;
    vRough = 0.85;
  } else if (vk == ${K.plain}.0) {
    c = c * (0.94 + 0.08 * vn(vL.xz * 9.0));
    c = mix(c, dirtC * 0.5, low * uDirt * 0.5);
    vRough = 0.55;
    float snowP = smoothstep(0.6, 0.9, vLN.y) * smoothstep(0.15, 0.45, uSnow * (0.7 + 0.6 * vn(vL.xz * 5.0)));
    c = mix(c, vec3(0.9, 0.92, 0.95), snowP);
    vRough = mix(vRough, 0.85, snowP);
  } else {
    vRough = 0.7;
  }
  vRough = clamp(vRough - wetK * 0.12 * step(0.5, vLN.y), 0.04, 1.0);
  diffuseColor.rgb = c;
}
`;

const BASE_MAT = { vertexColors: true, clearcoat: 1, clearcoatRoughness: 0.07, roughness: 0.45, metalness: 0 } as const;
const pool: THREE.MeshPhysicalMaterial[] = [];

function patch(m: THREE.MeshPhysicalMaterial, u: VehU): void {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, VEH_SHARED, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_MAIN);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vMet;')
      .replace(
        '#include <opaque_fragment>',
        `if (vk == ${K.glass}.0 && uGlassA < 0.999) {
          float fr = pow(1.0 - clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0), 3.0);
          // Privacy glass behind the front doors (past the B-pillar's seam): darker, less to see through.
          float ga = mix(uGlassA, 1.0, 0.45 * step(vL.x, uSeams.y));
          diffuseColor.a = mix(ga, 1.0, fr);
        }
        #include <opaque_fragment>`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vEmit;')
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        material.clearcoat = vCoat;
        if (vSpecBoost > 0.5) material.specularColorBlended = vec3(0.07);`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
        {
          vec3 rW = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
          // The sky in the paint, held a little below the sky's own brightness so grazing
          // reflections don't wash a body out to white against the painted world.
          radiance += skyEnv(rW, material.roughness) * 0.62 * (1.0 - 0.45 * uNight);
          #ifdef USE_CLEARCOAT
          clearcoatRadiance += skyEnv(rW, 0.06) * 0.5 * (1.0 - 0.45 * uNight);
          #endif
          vec3 nW = inverseTransformDirection(geometryNormal, viewMatrix);
          // Sky light from above, less from below (forms read even in shade).
          irradiance *= 0.72 + 0.45 * (nW.y * 0.5 + 0.5);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'vehicle-v2';
}

/** A vehicle material from the pool, with its own uniforms. */
export function vehicleMaterial(paint: number | THREE.Color = 0xffffff): THREE.MeshPhysicalMaterial {
  let m = pool.pop();
  if (!m) {
    m = new THREE.MeshPhysicalMaterial({ ...BASE_MAT });
    const u: VehU = {
      uPaint: { value: new THREE.Color() },
      uDist: { value: 0 },
      uSpeed: { value: 0 },
      uBrake: { value: 0 },
      uBlink: { value: new THREE.Vector2() },
      uSeams: { value: new THREE.Vector4(99, 99, 99, -99) },
      uDirt: { value: 0.3 },
      uMetal: { value: 0 },
      uPlate: { value: new THREE.Color(0.9, 0.9, 0.86) },
      uPlateInk: { value: new THREE.Color(0.08, 0.08, 0.1) },
      uSeats: { value: new THREE.Vector2() },
      uBelt: { value: 0.95 },
      uGlassA: { value: 1 },
      uSnow: { value: 0 },
    };
    m.userData.u = u;
    m.userData.vehicle = true;
    patch(m, u);
  }
  const u = m.userData.u as VehU;
  // Paint is a proper sRGB colour (deeper and richer than the raw vertex colours of trim).
  if (typeof paint === 'number') u.uPaint.value.setHex(paint);
  else u.uPaint.value.copy(paint);
  u.uDist.value = 0;
  u.uSpeed.value = 0;
  u.uBrake.value = 0;
  u.uBlink.value.set(0, 0);
  u.uGlassA.value = 1;
  u.uSnow.value = 0;
  return m;
}
export const vehU = (m: THREE.Material): VehU => m.userData.u as VehU;

/** Give a material back to the pool (keeps its compiled program alive for the next vehicle). */
export function releaseVehicleMaterial(m: THREE.Material): void {
  if (m.userData.vehicle && !pool.includes(m as THREE.MeshPhysicalMaterial)) pool.push(m as THREE.MeshPhysicalMaterial);
}
