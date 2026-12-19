// Materials for the painted plants: camera-facing billboards for trees and bushes,
// crossed cards for grass tufts and flowers. Both pick the season's row of their
// atlas in the shader (a per-plant offset, so trees turn one by one, through a
// dither so a change spreads leaf by leaf), whiten upward-facing pixels with
// snow, and sway with the wind waves that roll across the fields.
import * as THREE from 'three';

/** Shared by every plant (set each frame by scenery's update). */
export const floraU = {
  uTime: { value: 0 },
  /** 0..4 the year: 0 spring, 1 summer, 2 autumn, 3 winter. */
  uSeason: { value: 1.3 },
  uSnow: { value: 0 },
  /** The terrain's snow line (metres; land.ts sets it): plants above it are snowy too. */
  uSnowLine: { value: 700 },
  /** 0..1 wind strength, and its direction across the world (x, z). */
  uWind: { value: 0.3 },
  uWindDir: { value: new THREE.Vector2(0.8, 0.6) },
  /** How far the gusts have rolled (accumulated on the CPU, so a change in wind never jumps them). */
  uWindPhase: { value: 0 },
  /** Light on billboards (they have no normals): the sky's fill plus the sun. */
  uLight: { value: new THREE.Color(1, 1, 1) },
  /** 1 when the sun is to the right in view: sprites (painted lit from the left) flip. */
  uFlip: { value: 0 },
  /** Wrapped world offset of the scene origin (the car), for world-fixed patterns. */
  uOrigin: { value: new THREE.Vector2() },
};

/**
 * The wind waves: bright bands rolling across the fields as gusts bend the grass.
 * `p` is world xz. Returns 0..~1.3.
 */
export const WIND_GLSL = /* glsl */ `
  float windWave(vec2 p) {
    vec2 d = uWindDir;
    float along = dot(p, d);
    float across = dot(p, vec2(-d.y, d.x));
    float ph = along * 0.055 - uWindPhase + sin(across * 0.011 + along * 0.003) * 2.6 + sin(across * 0.037) * 0.8;
    float w = smoothstep(0.25, 1.0, sin(ph)) * (0.65 + 0.35 * sin(across * 0.021 + uTime * 0.2));
    return w * (0.25 + uWind);
  }`;

/** The terrain's ragged snow line at a plant's base (the same line as the ground's, land.ts): 0 below, 1 above. */
const ALT_GLSL = /* glsl */ `
  float alH(vec2 p) { p = mod(p, 4096.0); p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float alN(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(alH(i), alH(i + vec2(1, 0)), f.x), mix(alH(i + vec2(0, 1)), alH(i + vec2(1, 1)), f.x), f.y);
  }
  float aboveSnowLine(vec3 base) {
    vec2 tp = mod(base.xz, 4096.0);
    float line = uSnowLine + (alN(tp * 0.004) - 0.5) * 140.0 + (alN(tp * 0.03) - 0.5) * 40.0;
    return smoothstep(line - 20.0, line + 60.0, base.y);
  }`;

/** Season rows a and b and the blend between them, offset per instance (r 0..1). */
const SEASON_GLSL = /* glsl */ `
  vec3 seasonRows(float r) {
    float s = mod(uSeason + (r - 0.5) * 0.3, 4.0);
    float a = floor(s);
    float f = smoothstep(0.15, 0.85, fract(s));
    return vec3(a, mod(a + 1.0, 4.0), f);
  }`;

const HASH_GLSL = /* glsl */ `
  float fh(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }`;

/** Snow on a pixel whose alpha marks it as facing up (alpha below 0.9 but kept). */
const SNOW_GLSL = /* glsl */ `
  vec4 withSnow(vec4 c, float amount, float rnd) {
    float up = step(c.a, 0.9) * step(0.5, c.a);
    float lum = dot(c.rgb, vec3(0.3, 0.55, 0.15));
    vec3 snow = vec3(0.93, 0.94, 0.97) * (0.74 + lum * 0.7);
    float k = up * smoothstep(rnd * 0.5, rnd * 0.5 + 0.35, amount);
    c.rgb = mix(c.rgb, snow, k);
    // Thin snow still dusts the rest a little paler.
    c.rgb = mix(c.rgb, vec3(lum) * vec3(0.95, 0.98, 1.05) + 0.08, amount * 0.25);
    c.a = step(0.5, c.a);
    return c;
  }`;

/**
 * Billboards that face the camera with an atlas cell per instance (aCell: column
 * + band * cols), the season row picked in the shader. `rows` is rows per band
 * (4 seasons). Instances: aCell, aRnd (0..1).
 */
export function floraMaterial(map: THREE.Texture, cols: number, bands: number, cellPx = 128): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, floraU);
    sh.uniforms.uCols = { value: cols };
    sh.uniforms.uRows = { value: bands * 4 };
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aCell;
        attribute float aRnd;
        uniform float uCols, uRows, uTime, uSeason, uWind, uFlip, uWindPhase, uSnowLine;
        uniform vec2 uWindDir;
        varying vec2 vUvA, vUvB;
        varying float vF, vRnd, vAlt;
        ${ALT_GLSL}
        ${SEASON_GLSL}
        ${WIND_GLSL}`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        {
          vec3 sr = seasonRows(aRnd);
          float col = mod(aCell, uCols);
          float band = floor(aCell / uCols);
          float ux = uFlip > 0.5 ? 1.0 - uv.x : uv.x;
          vUvA = vec2((col + ux) / uCols, 1.0 - (band * 4.0 + sr.x + 1.0 - uv.y) / uRows);
          vUvB = vec2((col + ux) / uCols, 1.0 - (band * 4.0 + sr.y + 1.0 - uv.y) / uRows);
          vF = sr.z;
          vRnd = aRnd;
          // Above the snow line the plant is snowy too, whatever the season's cover.
          vAlt = aboveSnowLine(instanceMatrix[3].xyz);
        }`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wc = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 mvPosition = modelViewMatrix * wc;
        vec2 scl = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        // The crown sways, more in the gusts; the base stays put.
        float gust = windWave(wc.xz);
        float sway = (sin(uTime * 1.3 + aRnd * 6.28 + wc.x * 0.05) * 0.5 + gust * 0.8) * (0.15 + uWind) * 0.035;
        vec2 q = position.xy;
        q.x += sway * q.y * q.y;
        mvPosition.xy += q * scl;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uLight;
        uniform float uSnow, uRows, uCols;
        varying vec2 vUvA, vUvB;
        varying float vF, vRnd, vAlt;
        ${HASH_GLSL}
        ${SNOW_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `{
          // Which season's pixel: a stable dither per texel, so the change spreads leaf by leaf.
          vec2 tex = floor(vUvA * vec2(uCols, uRows) * ${cellPx.toFixed(1)});
          vec4 ca = texture2D(map, vUvA);
          vec4 cb = texture2D(map, vUvB);
          vec4 c = fh(tex + vRnd * 91.0) < vF ? cb : ca;
          c = withSnow(c, max(uSnow, vAlt), fh(tex * 0.37 + 3.1));
          diffuseColor = vec4(c.rgb * uLight * (0.92 + vRnd * 0.16), c.a);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'flora-billboard';
  return m;
}

/**
 * Crossed-card tufts (grass, flowers), Lambert-lit like the ground under them.
 * Atlas: `kinds` columns × 4 season rows. Instances: aCell (kind), aRnd.
 */
export function tuftMaterial(map: THREE.Texture, kinds: number, key: string): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, floraU);
    sh.uniforms.uKinds = { value: kinds };
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aCell;
        attribute float aRnd;
        uniform float uKinds, uTime, uSeason, uWind, uWindPhase, uSnowLine;
        uniform vec2 uWindDir;
        varying vec2 vUvA, vUvB;
        varying float vF, vRnd, vGust, vAlt;
        ${ALT_GLSL}
        ${SEASON_GLSL}
        ${WIND_GLSL}`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        {
          vec3 sr = seasonRows(aRnd * 0.6);
          vUvA = vec2((uv.x + aCell) / uKinds, 1.0 - (sr.x + 1.0 - uv.y) / 4.0);
          vUvB = vec2((uv.x + aCell) / uKinds, 1.0 - (sr.y + 1.0 - uv.y) / 4.0);
          vF = sr.z;
          vRnd = aRnd;
          // Above the snow line the plant is snowy too, whatever the season's cover.
          vAlt = aboveSnowLine(instanceMatrix[3].xyz);
        }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          // Sway: the tips move, the base stays; a gust bends the whole field the same way.
          vec4 wp0 = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec2 w = wp0.xz;
          float gust = windWave(w);
          vGust = gust;
          float sway = sin(uTime * 1.7 + w.x * 0.35 + w.y * 0.21) * 0.6 + sin(uTime * 3.1 + w.x * 0.9) * 0.25;
          float k = (0.4 + uWind) * uv.y * uv.y;
          transformed.x += (sway * 0.09 + gust * uWindDir.x * 0.35) * k;
          transformed.z += (sway * 0.05 + gust * uWindDir.y * 0.35) * k;
          transformed.y -= gust * 0.12 * k;
        }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSnow, uKinds;
        varying vec2 vUvA, vUvB;
        varying float vF, vRnd, vGust, vAlt;
        ${HASH_GLSL}
        ${SNOW_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `{
          vec2 tex = floor(vUvA * vec2(uKinds, 4.0) * 96.0);
          vec4 ca = texture2D(map, vUvA);
          vec4 cb = texture2D(map, vUvB);
          vec4 c = fh(tex + vRnd * 53.0) < vF ? cb : ca;
          c = withSnow(c, max(uSnow, vAlt), fh(tex * 0.41 + 1.7));
          // Bent grass shows its paler side in a gust.
          c.rgb *= 1.0 + vGust * 0.16;
          diffuseColor *= c;
        }`,
      );
  };
  m.customProgramCacheKey = () => `flora-tuft-${key}`;
  return m;
}

/** Make a canvas into a crisp pixel-art texture. */
export function pixelTexture(cv: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  return tex;
}
