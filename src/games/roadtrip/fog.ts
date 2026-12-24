// The air between the car and everything else: aerial perspective for every
// material in the scene, installed once by replacing three's fog chunks.
//
// What it does, per pixel: distance haze that keeps the near world clear and
// closes in on the far one (exp², not a linear ramp), plus height fog that pools
// low (valleys and water fill with haze, peaks stand clear), and a fog colour
// that is the sky itself in that direction: warm and bright toward the sun,
// cool away from it, with the dusk glow and the twilight belt where the dome
// has them. So a mesa at sunset fades into the very colour of the sky behind
// it instead of a flat orange cut-out.
//
// How it reaches every material: three clones each material's uniforms from
// ShaderLib (built-ins) or from UniformsLib.fog (our ShaderMaterials), and the
// clone copies three.js objects and plain arrays but passes typed arrays by
// reference. So one Float32Array (`fogAtmo`, 8 vec4s) added to those uniform
// libraries at import time is shared by every material compiled afterwards,
// and sky.ts writes it each frame. A material that somehow misses it reads all
// zeros, and the chunk then falls back to three's own linear fog (fogColor,
// fogNear, fogFar, which three always feeds), so nothing goes unfogged.
//
// Import this module before any material is made (land.ts, water.ts and sky.ts
// import it; it installs on import). `auditFog(scene)` lists ShaderMaterials
// with fog: true that lack the uniform.
import * as THREE from 'three';

/**
 * The atmosphere, 8 vec4s (sky.ts fills it):
 * - 0: xyz sun direction (world, toward the sun)
 * - 1: xyz the sky's sun-glow colour (the dome's `sunCol`)
 * - 2: xyz twilight glow colour, w glow amount
 * - 3: xy glow direction (xz), z height-fog density at y0 (per metre), w height falloff (per metre)
 * - 4: xyz horizon colour, w y0 (scene metres)
 * - 5: xyz overhead colour
 * - 6: xyz twilight belt colour, w pull toward the plain fog colour (fog weather)
 * - 7: x clear distance (metres), y exp² haze per metre, z linear haze per metre, w most fog a pixel can take
 */
export const ATMO = new Float32Array(32);
const shared = { value: ATMO };

export const ATMO_GLSL = /* glsl */ `
  uniform vec4 fogAtmo[8];
  // The sky's colour in direction rd, at or above the horizon: the same terms as the dome (sky.ts).
  vec3 atmoSky(vec3 rd) {
    float h = clamp(rd.y, 0.0, 1.0);
    vec3 c = mix(fogAtmo[4].xyz, fogAtmo[5].xyz, pow(h, 0.55));
    vec2 hd = normalize(rd.xz + 1e-5);
    float toward = dot(hd, fogAtmo[3].xy);
    float glow = fogAtmo[2].w;
    c = mix(c, fogAtmo[2].xyz, glow * pow(max(toward, 0.0), 3.0) * exp(-h * 7.0) * 0.62);
    c = mix(c, fogAtmo[2].xyz * 0.9 + vec3(0.05), glow * pow(max(toward, 0.0), 12.0) * exp(-h * 22.0) * 0.6);
    float belt = smoothstep(0.02, 0.07, h) * (1.0 - smoothstep(0.1, 0.24, h));
    c = mix(c, fogAtmo[6].xyz, glow * pow(max(-toward, 0.0), 1.5) * belt * 0.45);
    float s = max(dot(rd, fogAtmo[0].xyz), 0.0);
    c += fogAtmo[1].xyz * (pow(s, 6.0) * 0.35 + pow(s, 60.0) * 0.6);
    return c;
  }
  // How much air lies between the eye and world point wp (0..1), and its colour.
  vec4 atmoAir(vec3 wp) {
    vec3 ro = cameraPosition;
    vec3 d = wp - ro;
    float L = max(length(d), 1e-3);
    vec3 rd = d / L;
    float Ld = max(L - fogAtmo[7].x, 0.0);
    float kh = fogAtmo[7].y * Ld;
    float tau = kh * kh + fogAtmo[7].z * Ld;
    // Height fog, integrated along the ray in closed form.
    float fall = fogAtmo[3].w;
    float kk = fall * d.y;
    float along = abs(kk) > 1e-4 ? (1.0 - exp(-kk)) / kk : 1.0;
    tau += fogAtmo[3].z * exp(-fall * (ro.y - fogAtmo[4].w)) * Ld * along;
    float a = min(1.0 - exp(-tau), fogAtmo[7].w);
    vec3 fc = atmoSky(vec3(rd.x, max(rd.y, 0.0), rd.z));
    fc = mix(fc, fogColor, fogAtmo[6].w);
    return vec4(fc, a);
  }`;

const PARS_V = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogW;
#endif`;

const VERT = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  // World position from the view-space one (the view matrix is rigid): works for instancing and skinning alike.
  vFogW = transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz);
#endif`;

const PARS_F = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogW;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  ${ATMO_GLSL}
#endif`;

const FRAG = /* glsl */ `
#ifdef USE_FOG
  if (fogAtmo[7].y + fogAtmo[7].z > 0.0) {
    vec4 air = atmoAir(vFogW);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, air.rgb, air.a);
  } else {
    #ifdef FOG_EXP2
      float fogFactor = 1.0 - exp(- fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
  }
#endif`;

function install(): void {
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  C.fog_pars_vertex = PARS_V;
  C.fog_vertex = VERT;
  C.fog_pars_fragment = PARS_F;
  C.fog_fragment = FRAG;
  const lib = THREE.ShaderLib as unknown as Record<string, { uniforms: Record<string, THREE.IUniform> }>;
  for (const k of Object.keys(lib)) if (lib[k].uniforms) lib[k].uniforms.fogAtmo = shared;
  (THREE.UniformsLib.fog as Record<string, THREE.IUniform>).fogAtmo = shared;
}
install();

/**
 * An air of its own for a special trip (the sea's water): `pars` stands in for ATMO_GLSL (it must give the
 * same two functions, atmoSky and atmoAir), `end` for the last step of every material. It is told what it
 * needs through the same eight vec4s, which the trip then fills. Before any material is compiled.
 * `vert`, if given, is the last step of every vertex: it may move gl_Position (the moon curves away close by).
 */
export function ownAir(pars: string, end: string, vert = ''): void {
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  if (vert) {
    C.fog_pars_vertex = PARS_V.replace('#endif', () => '  uniform vec4 fogAtmo[8];\n#endif');
    C.fog_vertex = VERT.replace('#endif', () => `${vert}\n#endif`);
  }
  C.fog_pars_fragment = PARS_F.replace(ATMO_GLSL, () => pars);
  C.fog_fragment = `#ifdef USE_FOG\n${end}\n#endif`;
}

/** ShaderMaterials in the scene that have fog on but no atmosphere uniform (they fall back to plain linear fog). */
export function auditFog(scene: THREE.Object3D): string[] {
  const out = new Set<string>();
  scene.traverse((o) => {
    const ms = (o as THREE.Mesh).material;
    for (const m of Array.isArray(ms) ? ms : ms ? [ms] : []) {
      const sm = m as THREE.ShaderMaterial;
      if (sm.isShaderMaterial && sm.fog && !sm.uniforms.fogAtmo) out.add(`${o.name || o.type}:${sm.name || sm.uuid.slice(0, 8)}`);
    }
  });
  return [...out];
}

/** Add the shared atmosphere uniform to a ShaderMaterial made before this module was imported. */
export function withAtmo<M extends THREE.ShaderMaterial>(m: M): M {
  m.uniforms.fogAtmo = shared;
  m.needsUpdate = true;
  return m;
}
