// How the ground is painted: the texture laid over the land's vertex colours.
// Owned by the scenery/surfaces work; land.ts only applies it.
import * as THREE from 'three';

export /**
 * The ground's painted look: texture fixed in the world (tufts, worn patches,
 * long bands of warm light across the fields), strong up close and fading with
 * distance so far fields stay calm.
 */
function paintedGround(m: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorld;
        float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gn(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float dd = length(vViewPosition);
          float near = 1.0 - smoothstep(18.0, 220.0, dd);
          vec2 p = vWorld.xz;
          float n1 = gn(p * 1.4), n2 = gn(p * 4.3 + 7.0), n3 = gn(p * 0.09 + 3.0);
          float band = gn(p * vec2(0.035, 0.012) + 11.0);
          diffuseColor.rgb *= 0.88 + n3 * 0.24 + (n1 - 0.5) * 0.3 * near + (n2 - 0.5) * 0.22 * near;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.24, 1.13, 0.8), smoothstep(0.52, 0.72, band) * 0.65);
        }`,
      );
  };
  return m;
}
