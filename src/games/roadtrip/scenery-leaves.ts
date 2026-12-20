// Autumn leaves falling from the trees by the road: each leaf lets go of a real
// crown near the car (the deciduous trees the tiles planted), tumbles and
// drifts downwind, lands on the grass and lies there a while, fading into it.
// Gusts lift a few and carry them across the road. Only in autumn (and a little
// either side of it), and only where there are leafy trees.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { CarView } from './land';
import { floraU } from './flora-mat';
import { env } from './env';

/** A tree crown that can drop leaves: centre (world) and radius. */
export interface Crown {
  x: number;
  y: number;
  z: number;
  r: number;
  /** Its leaves' colour (0 red, 1 orange, 2 gold, 3 brown); any if not given. */
  col?: number;
}

const N = 320;
/** Painted leaves: 4 colours × 2 frames (face on, edge on). */
function leafTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 8 * 8;
  cv.height = 8;
  const c = cv.getContext('2d')!;
  const cols = [
    ['#c8402a', '#e06a3a', '#8a2a20'],
    ['#d88a2a', '#f0b040', '#9a5a20'],
    ['#d8b030', '#f0d060', '#9a7a20'],
    ['#9a6a34', '#c08a48', '#6a4a26'],
  ];
  cols.forEach(([mid, lit, dark], k) => {
    // Face on: a small leaf with a lit edge and a dark vein.
    const ox = k * 16;
    c.fillStyle = mid;
    c.fillRect(ox + 2, 2, 4, 4);
    c.fillRect(ox + 3, 1, 2, 6);
    c.fillRect(ox + 1, 3, 6, 2);
    c.fillStyle = lit;
    c.fillRect(ox + 2, 2, 2, 1);
    c.fillRect(ox + 1, 3, 1, 1);
    c.fillStyle = dark;
    c.fillRect(ox + 4, 4, 1, 3);
    // Edge on: a sliver.
    c.fillStyle = mid;
    c.fillRect(ox + 8 + 1, 4, 6, 1);
    c.fillStyle = dark;
    c.fillRect(ox + 8 + 2, 5, 4, 1);
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface Leaf {
  on: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ground: number;
  /** Seconds lying on the ground (then it fades). */
  lie: number;
  spin: number;
  phase: number;
  col: number;
}

export function fallingLeaves(c: DecorCtx, crowns: () => Crown[]) {
  const rng = new RNG(c.route.seed * 7 + 99);
  const mat = new THREE.MeshBasicMaterial({ map: leafTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLight = floraU.uLight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aCell;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = vec2((uv.x + aCell.x) / 8.0, uv.y);\n#endif')
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float sx = length(instanceMatrix[0].xyz);
        float a = aCell.y;
        mvPosition.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * (position.xy * sx);
        gl_Position = projectionMatrix * mvPosition;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uLight;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= uLight;');
  };
  mat.customProgramCacheKey = () => 'falling-leaf';
  const geo = new THREE.PlaneGeometry(1, 1);
  const cells = new Float32Array(N * 2);
  const cellAttr = new THREE.InstancedBufferAttribute(cells, 2);
  cellAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aCell', cellAttr);
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.frustumCulled = false;
  mesh.count = 0;
  c.world.add(mesh);
  const leaves: Leaf[] = Array.from({ length: N }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ground: 0, lie: 0, spin: 0, phase: 0, col: 0 }));
  const m4 = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  let near: Crown[] = [];
  let lookT = 0;
  let spawnAcc = 0;

  return {
    update(dt: number, t: number, car: CarView) {
      const s = ((env.season % 4) + 4) % 4;
      // Mostly in autumn; a few at the turn of summer, and the last ones into early winter.
      const autumn = Math.max(0, 1 - Math.abs(s - 2.1) / 0.95);
      lookT -= dt;
      if (lookT <= 0) {
        lookT = 0.5;
        near = crowns().filter((k) => Math.hypot(k.x - car.x, k.z - car.z) < 80);
      }
      // Where the child will be looking in a moment: a little ahead of the car, by the road.
      const ax = car.x + Math.cos(car.h) * 22;
      const az = car.z + Math.sin(car.h) * 22;
      const wind = floraU.uWindDir.value;
      const strength = 0.6 + env.wind * 3;
      // Let go of new leaves.
      spawnAcc += dt * autumn * Math.min(1, near.length / 4) * (22 + env.wind * 55);
      while (spawnAcc >= 1) {
        spawnAcc -= 1;
        const leaf = leaves.find((l) => !l.on);
        if (!leaf || !near.length) break;
        // The crowns ahead of the car shed most (the best of a few picks), so the leaves fall where they're seen.
        let k = near[Math.floor(rng.next() * near.length)];
        for (let tries = 0; tries < 2; tries++) {
          const k2 = near[Math.floor(rng.next() * near.length)];
          if (Math.hypot(k2.x - ax, k2.z - az) < Math.hypot(k.x - ax, k.z - az)) k = k2;
        }
        const a = rng.next() * Math.PI * 2;
        const rr = Math.sqrt(rng.next()) * k.r;
        leaf.on = true;
        leaf.x = k.x + Math.cos(a) * rr;
        leaf.z = k.z + Math.sin(a) * rr;
        leaf.y = k.y + rng.range(-0.4, 0.6) * k.r;
        leaf.ground = c.route.ground(leaf.x, leaf.z);
        leaf.vx = wind.x * strength * rng.range(0.4, 1);
        leaf.vz = wind.y * strength * rng.range(0.4, 1);
        leaf.vy = -rng.range(0.6, 1.2);
        leaf.lie = 0;
        leaf.spin = rng.range(2, 6) * (rng.chance(0.5) ? 1 : -1);
        leaf.phase = rng.next() * 6.28;
        leaf.col = k.col === undefined || rng.chance(0.15) ? rng.int(0, 3) : k.col;
      }
      let n = 0;
      const gustBase = 0.5 + 0.5 * Math.sin(t * 0.7);
      for (const l of leaves) {
        if (!l.on) continue;
        if (l.y > l.ground + 0.05) {
          // Tumbling down: a flutter side to side as it falls, carried downwind.
          const flutter = Math.sin(t * 3 + l.phase);
          l.x += (l.vx + Math.cos(l.phase) * flutter * 0.8) * dt;
          l.z += (l.vz + Math.sin(l.phase) * flutter * 0.8) * dt;
          l.y += (l.vy * (0.7 + 0.3 * Math.abs(flutter)) + (gustBase > 0.85 ? 0.8 * env.wind : 0)) * dt;
          if (l.y <= l.ground + 0.05) l.y = l.ground + 0.04;
        } else {
          l.lie += dt;
          // A gust may lift it and roll it along the road.
          if (env.wind > 0.5 && gustBase > 0.9 && l.lie < 6) {
            l.x += wind.x * strength * 0.6 * dt;
            l.z += wind.y * strength * 0.6 * dt;
          }
        }
        // Gone after lying a while, or once the car has left it far behind.
        const far = Math.hypot(l.x - car.x, l.z - car.z) > 110;
        if (l.lie > 9 || far || l.y < l.ground - 1) {
          l.on = false;
          continue;
        }
        const size = 0.3 * (l.lie > 7 ? Math.max(0, (9 - l.lie) / 2) : 1);
        const flat = l.lie > 0;
        const turn = Math.sin(t * l.spin + l.phase);
        m4.compose(v.set(l.x, l.y, l.z), q.identity(), sc.set(size, size, size));
        mesh.setMatrixAt(n, m4);
        cells[n * 2] = l.col * 2 + (flat ? 0 : Math.abs(turn) < 0.35 ? 1 : 0);
        cells[n * 2 + 1] = flat ? l.phase : t * l.spin * 0.5 + l.phase;
        n++;
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      cellAttr.needsUpdate = true;
    },
  };
}
