// Rolling hills without touching any scene code: every vertex of every
// material is lifted by a smooth height function of its WORLD position, inside
// three.js's own vertex shader chunks. Ground, trees, houses, characters,
// particles and the shadow map all bend together, so everything stays on the
// ground. Flat-shaded materials work out their normals per pixel, so the
// slopes catch the light and the hills read as gentle low-poly facets.
import * as THREE from 'three';
import { RNG } from './rng';

const original = {
  project: THREE.ShaderChunk.project_vertex,
  worldpos: THREE.ShaderChunk.worldpos_vertex,
  common: THREE.ShaderChunk.common,
};

/**
 * Install hills for this page (call before the first render). `amp` is the
 * height of the tallest rises in world units (0 = flat); `scale` is the rough
 * distance between hilltops. Returns the same height function on the CPU.
 */
export function installTerrain(seed: number, amp = 2, scale = 40): (x: number, z: number) => number {
  const r = new RNG(seed ^ 0x7e11a);
  // Three tilted sine waves at unrelated angles and lengths add up to rolling
  // hills that never visibly repeat.
  const waves = [1, 0.62, 0.37].map((k) => {
    const a = r.range(0, Math.PI);
    const f = (Math.PI * 2) / (scale * (0.6 + k));
    return { dx: Math.cos(a) * f, dz: Math.sin(a) * f, p: r.range(0, 6.28), w: k };
  });
  const total = waves.reduce((s, w) => s + w.w, 0);
  const n = (v: number) => v.toFixed(6);
  const glsl = waves.map((w) => `${n(w.w / total)} * sin(p.x * ${n(w.dx)} + p.y * ${n(w.dz)} + ${n(w.p)})`).join(' + ');

  THREE.ShaderChunk.common = original.common + `
float terrainH(vec2 p) { return ${n(amp)} * (${glsl}); }
`;
  THREE.ShaderChunk.project_vertex = original.project.replace(
    'mvPosition = modelViewMatrix * mvPosition;',
    `vec4 terrainW = modelMatrix * mvPosition;
terrainW.y += terrainH(terrainW.xz);
mvPosition = viewMatrix * terrainW;`,
  );
  THREE.ShaderChunk.worldpos_vertex = original.worldpos.replace(
    'worldPosition = modelMatrix * worldPosition;',
    'worldPosition = modelMatrix * worldPosition;\n\tworldPosition.y += terrainH(worldPosition.xz);',
  );
  return (x, z) => amp * waves.reduce((s, w) => s + (w.w / total) * Math.sin(x * w.dx + z * w.dz + w.p), 0);
}

/** Put the shaders back to flat ground (for scenes like interiors). */
export function flatTerrain(): void {
  THREE.ShaderChunk.common = original.common;
  THREE.ShaderChunk.project_vertex = original.project;
  THREE.ShaderChunk.worldpos_vertex = original.worldpos;
}
