// What grows and stands in the land. First: grass. Thousands of painted tufts
// along the verge and out into the fields (tall and dense by the road, sparser
// further out), with wildflowers in the meadows, all swaying in the wind. Each
// tuft is two crossed cards with a painted sprite, lit by the sun.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import type { DecorCtx, Decor } from './decor';
import type { TileCtx } from './land';
import { WATER } from './route';

const VARIANTS = 6;
const SPR = 128;

/** Paint the tuft sprites: blades from a dark base to sunlit tips, in several grass colours. */
function grassAtlas(seed: number): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = SPR * VARIANTS;
  cv.height = SPR;
  const c = cv.getContext('2d')!;
  const rng = new RNG(seed);
  const palettes = [
    ['#4a5a24', '#7a8a34', '#a8ae4a', '#d6cc74'], // green going gold
    ['#3e5020', '#68802e', '#94a440', '#c4c464'], // fresh green
    ['#5a5424', '#8a7e3a', '#b8a456', '#e2cc86'], // dry, golden
    ['#465a28', '#71883a', '#9cb04e', '#cfd47a'],
    ['#54502a', '#857a40', '#ad9e58', '#d8c890'], // seed heads
    ['#3c4a22', '#5e7230', '#86983e', '#b4bc5c'],
  ];
  for (let v = 0; v < VARIANTS; v++) {
    const pal = palettes[v];
    const ox = v * SPR;
    const blades = 70 + rng.int(0, 40);
    for (let b = 0; b < blades; b++) {
      // A blade: from the base near the middle, curving up and out.
      const x0 = ox + SPR / 2 + rng.range(-26, 26) * rng.next();
      const lean = rng.range(-1, 1);
      const h = rng.range(0.45, 1) * (SPR - 4);
      const x1 = x0 + lean * h * 0.5;
      const y1 = SPR - h;
      const tone = Math.min(3, Math.floor(rng.next() * 3.4) + (h > SPR * 0.75 ? 1 : 0));
      c.strokeStyle = pal[tone];
      c.lineWidth = rng.range(1, 2.4);
      c.beginPath();
      c.moveTo(x0, SPR);
      c.quadraticCurveTo(x0 + lean * h * 0.1, SPR - h * 0.6, x1, y1);
      c.stroke();
      // Seed heads on the dry kinds.
      if (v === 4 && rng.chance(0.3)) {
        c.fillStyle = pal[3];
        c.fillRect(x1 - 1, y1 - 3, 2, 5);
      }
    }
    // The dark base where the blades crowd together.
    c.fillStyle = pal[0];
    c.globalAlpha = 0.8;
    c.beginPath();
    c.ellipse(ox + SPR / 2, SPR - 3, 26, 7, 0, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Wildflowers: little clusters of coloured dots on short stems. */
function flowerAtlas(seed: number): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 32 * 4;
  cv.height = 32;
  const c = cv.getContext('2d')!;
  const rng = new RNG(seed + 1);
  const colours = ['#f2d24a', '#f4f0e0', '#b28ad8', '#e8884a'];
  colours.forEach((col, v) => {
    const ox = v * 32;
    for (let k = 0; k < 7; k++) {
      const x = ox + 16 + rng.range(-10, 10);
      const y = rng.range(6, 20);
      c.strokeStyle = '#5a7a30';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x, 32);
      c.lineTo(x + rng.range(-2, 2), y);
      c.stroke();
      c.fillStyle = col;
      c.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Two crossed cards, base at y = 0, with the atlas cell chosen per instance (aCell). */
function tuftGeometry(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const g = new THREE.BufferGeometry();
  const merge = (list: THREE.BufferGeometry[]) => {
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let off = 0;
    for (const m of list) {
      const p = m.attributes.position.array;
      const u = m.attributes.uv.array;
      for (let i = 0; i < p.length; i += 3) {
        pos.push(p[i], p[i + 1], p[i + 2]);
        nor.push(0, 1, 0); // lit like the ground under it, so tufts never go dark edge-on
      }
      for (let i = 0; i < u.length; i++) uv.push(u[i]);
      for (const i of Array.from(m.index!.array)) idx.push(i + off);
      off += p.length / 3;
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
  };
  merge([a, b]);
  return g;
}

/** Shared wind for every tuft. */
const wind = { value: 0 };
const ORIGIN = { value: new THREE.Vector2() };

function tuftMaterial(map: THREE.Texture, cells: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = wind;
    sh.uniforms.uOrigin = ORIGIN;
    sh.uniforms.uCells = { value: cells };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;\nuniform float uWind;\nuniform vec2 uOrigin;\nuniform float uCells;')
      .replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = vec2((uv.x + aCell) / uCells, uv.y);\n#endif',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Sway: the tips move, the base stays; each tuft a little out of step.
        vec4 wp0 = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec2 w = wp0.xz; // instance positions are already in world coordinates
        float sway = sin(uWind * 1.7 + w.x * 0.35 + w.y * 0.21) * 0.6 + sin(uWind * 3.1 + w.x * 0.9) * 0.25;
        transformed.x += sway * 0.09 * uv.y * uv.y;
        transformed.z += sway * 0.05 * uv.y * uv.y;`,
      );
  };
  return m;
}

/** Painted tree clumps: round crowns built from overlapping leaf blobs, lit warm from one side. */
function treeAtlas(seed: number): THREE.CanvasTexture {
  const N = 6;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = S * N;
  cv.height = S;
  const c = cv.getContext('2d')!;
  const rng = new RNG(seed + 7);
  const pals = [
    ['#2e3a22', '#45562c', '#647638', '#96a052'],
    ['#2c3820', '#3e5028', '#5a6e34', '#8a9a4c'],
    ['#33402a', '#4a5a34', '#6a7a44', '#a0a464'], // olive
    ['#26341e', '#36482a', '#4e6232', '#748846'], // dark
    ['#3a3e26', '#556032', '#7a8240', '#b4ac60'], // sun-touched
    ['#203020', '#2e4228', '#405a30', '#5e7a3e'], // conifer
  ];
  for (let v = 0; v < N; v++) {
    const ox = v * S;
    const pal = pals[v];
    if (v === 5) {
      // A pointed conifer: stacked tiers.
      for (let k = 0; k < 7; k++) {
        const y = 18 + k * 14;
        const w = 10 + k * 7;
        c.fillStyle = pal[k % 2 ? 1 : 2];
        c.beginPath();
        c.moveTo(ox + 64, y - 10);
        c.lineTo(ox + 64 + w, y + 14);
        c.lineTo(ox + 64 - w, y + 14);
        c.fill();
      }
      c.fillStyle = '#3a2e22';
      c.fillRect(ox + 61, 112, 6, 16);
      continue;
    }
    // Trunk, then the crown: many blobs, dark underneath, lighter toward the top-left sun.
    c.fillStyle = '#4a3a2a';
    c.fillRect(ox + 60, 92, 8, 36);
    const blobs = 26 + rng.int(0, 10);
    for (let layer = 0; layer < 4; layer++)
      for (let k = 0; k < blobs / 2; k++) {
        const a = rng.next() * Math.PI * 2;
        const rr = rng.next() * 34 * (1 - layer * 0.18);
        const x = ox + 64 + Math.cos(a) * rr * 1.2 - layer * 4;
        const y = 58 + Math.sin(a) * rr * 0.9 - layer * 6;
        const r = rng.range(9, 17) * (1 - layer * 0.15);
        c.fillStyle = pal[layer];
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fill();
      }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Light on the trees for the time of day (set each frame). */
const treeLight = { value: new THREE.Color(1, 1, 1) };

/** Billboards that always face the camera, with an atlas cell per instance; fog applies. */
function billboardMaterial(map: THREE.Texture, cells: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCells = { value: cells };
    sh.uniforms.uLight = treeLight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;\nuniform float uCells;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = vec2((uv.x + aCell) / uCells, uv.y);\n#endif')
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec2 scl = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        mvPosition.xy += position.xy * scl;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uLight;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= uLight;');
  };
  return m;
}

export default function scenery(c: DecorCtx): Decor {
  const seed = c.route.seed;
  const geo = tuftGeometry();
  const grassMat = tuftMaterial(grassAtlas(seed), VARIANTS);
  const flowerMat = tuftMaterial(flowerAtlas(seed), 4);
  const r = c.route;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const tint = new THREE.Color();

  // ---- Trees: clumps and lines near the road (near tiles), and out to the horizon (far tiles) ----
  const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const treeMat = billboardMaterial(treeAtlas(seed), 6);
  const trees = (t: TileCtx, far: boolean) => {
    const rng = t.rng;
    const list: { x: number; y: number; z: number; h: number; cell: number }[] = [];
    const clumps = far ? rng.int(1, 6) : rng.chance(0.5) ? 1 : 0;
    for (let k = 0; k < clumps; k++) {
      const cx = t.x0 + rng.next() * t.size;
      const cz = t.z0 + rng.next() * t.size;
      const n0 = r.near(cx, cz);
      const dist = n0.dist;
      // Near tiles plant within 140 m of the road, far tiles beyond it: no tree is planted twice.
      if (far ? dist < 140 : dist >= 140 || dist < 70) continue;
      const s = Math.max(0, n0.s);
      const forest = n0.dist < Infinity ? r.amount(s, 'forest') : 0.2;
      const desert = n0.dist < Infinity ? r.amount(s, 'desert') : 0;
      if (desert > 0.5 && rng.chance(0.85)) continue;
      // A clump, or a long hedgerow of trees along a field edge.
      const row = rng.chance(0.4);
      const ang = rng.next() * Math.PI;
      const count = far ? rng.int(4, 18) : rng.int(3, 12) + Math.round(forest * 10);
      for (let i = 0; i < count; i++) {
        const along = row ? (i - count / 2) * rng.range(5, 9) * (far ? 2 : 1) : rng.range(-1, 1) * (far ? 40 : 18);
        const side = row ? rng.range(-2, 2) : rng.range(-1, 1) * (far ? 30 : 14);
        const x = cx + Math.cos(ang) * along - Math.sin(ang) * side;
        const z = cz + Math.sin(ang) * along + Math.cos(ang) * side;
        const y = r.ground(x, z);
        if (y < WATER + 0.6) continue;
        const conifer = forest > 0.5 ? rng.chance(0.6) : rng.chance(0.08);
        list.push({ x, y, z, h: rng.range(7, 15) * (far ? 1.3 : 1), cell: conifer ? 5 : rng.int(0, 4) });
      }
    }
    if (!list.length) return;
    const im = new THREE.InstancedMesh(card, treeMat, list.length);
    const cells = new Float32Array(list.length);
    list.forEach((tr, i) => {
      m4.compose(v.set(tr.x, tr.y - tr.h * 0.04, tr.z), q.identity(), sc.set(tr.h * (tr.cell === 5 ? 0.7 : 1.05), tr.h, 1));
      im.setMatrixAt(i, m4);
      cells[i] = tr.cell;
    });
    const own = card.clone();
    own.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
    im.geometry = own;
    im.computeBoundingSphere();
    if (im.boundingSphere) im.boundingSphere.radius += 20;
    im.userData.dynamic = true;
    t.group.add(im);
  };
  c.land.decorate((t) => trees(t, false));
  c.land.decorateFar((t) => trees(t, true));

  c.land.decorate((t: TileCtx) => {
    const rng = t.rng;
    const tries = 4200;
    const grass: { x: number; y: number; z: number; s: number; cell: number; k: number }[] = [];
    const flowers: typeof grass = [];
    for (let i = 0; i < tries; i++) {
      const x = t.x0 + rng.next() * t.size;
      const z = t.z0 + rng.next() * t.size;
      const n = r.near(x, z);
      const dist = n.dist;
      if (dist < 1.6) continue;
      const s = Math.max(0, n.s);
      // Tall and thick along the verge, thinning out across the fields.
      const p = dist < 1.9 ? 0 : dist < 8 ? 0.75 : dist < 14 ? 0.25 : dist < 60 ? 0.08 : 0.025;
      if (rng.next() > p) continue;
      const y = r.ground(x, z);
      if (y < WATER + 0.4) continue;
      const desert = r.amount(s, 'desert');
      const meadow = r.amount(s, 'meadow') + r.amount(s, 'pasture') * 0.5;
      if (desert > 0.5 && rng.chance(0.75)) continue;
      const big = dist < 8 ? rng.range(0.4, 0.8) : rng.range(0.35, 0.7);
      const dry = desert > 0.3 || r.amount(s, 'farm') > 0.5;
      const cell = dry ? rng.pick([2, 4, 0]) : rng.pick([0, 1, 3, 5, 0, 1]);
      grass.push({ x, y, z, s: big, cell, k: rng.next() });
      if (meadow > 0.3 && dist > 3 && rng.chance(0.12 * meadow)) flowers.push({ x: x + rng.range(-0.4, 0.4), y, z: z + rng.range(-0.4, 0.4), s: rng.range(0.35, 0.6), cell: rng.int(0, 3), k: rng.next() });
    }
    const build = (list: typeof grass, mat: THREE.Material, wide: number) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      const cells = new Float32Array(list.length);
      list.forEach((g, i) => {
        e.set(0, g.k * Math.PI, 0);
        q.setFromEuler(e);
        m4.compose(v.set(g.x, g.y - 0.04, g.z), q, sc.set(g.s * wide, g.s, g.s * wide));
        im.setMatrixAt(i, m4);
        cells[i] = g.cell;
        im.setColorAt(i, tint.setScalar(0.85 + g.k * 0.3));
      });
      // Each mesh needs its own aCell, so it gets its own copy of the (tiny) card geometry.
      const own = geo.clone();
      own.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
      im.geometry = own;
      im.receiveShadow = true;
      im.castShadow = false;
      im.computeBoundingSphere();
      im.userData.dynamic = true;
      t.group.add(im);
    };
    build(grass, grassMat, 1.3);
    build(flowers, flowerMat, 1);
  });

  return {
    update(_dt, t, car) {
      wind.value = t;
      // Trees take the day's light: full by day, warm at sunset, dark blue at night.
      const n = car.night;
      treeLight.value.setRGB(1.0 - n * 0.82, 0.96 - n * 0.8, 0.9 - n * 0.7);
      ORIGIN.value.set(car.x, car.z);
    },
  };
}
