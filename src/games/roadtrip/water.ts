// The water: one sheet at the water line that shows wherever the land dips under it
// (lakes, rivers, the sea). Owned by the scenery/surfaces work; land.ts places it.
import * as THREE from 'three';

/** The water's material. Animate through the returned material's uniforms if needed. */
export function makeWater(): THREE.Material {
  return new THREE.MeshLambertMaterial({ color: 0x4a7a9a });
}
