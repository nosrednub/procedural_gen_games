// Points of interest in the fields: sparse, and different by region. A white
// farmhouse with its red barn, silos and hay bales on the farms; grain elevators
// and windpumps on the prairie, wind turbines turning on the ridges; stone
// cottages, chapels and old Dutch mills in European meadows; Tuscan farmhouses
// among the vines; adobe in the desert; log cabins in the woods, a boathouse by a
// lake, a lighthouse on the coast; chalets in the mountains; pagodas and tea
// houses by the paddies. Windows light up warm at night, one by one.
//
// Everything has a flow: mill sails and turbine blades turn with the wind, a
// tractor works a field up and down its rows (turning at each end, kicking up
// dust), parks for the night and for the winter. Hay bales lie in the fields
// from summer into the autumn, the scarecrow stands from spring to harvest.
//
// Sprites (scenery-poi-paint.ts) stand on cards that face the road, turning a
// little toward the car as it passes (never more), so a house never swivels.
import * as THREE from 'three';
import { RNG, hash3, smoothstep } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { TileCtx, CarView } from './land';
import { WATER, Biome } from './route';
import { env } from './env';
import { floraU, pixelTexture } from './flora-mat';
import { poiAtlas, POI_INDEX, POI_SIZE, PoiName, PCOLS, PROWS } from './scenery-poi-paint';

/** Grid (metres) over the world: at most one cluster per cell. */
const GRID = 230;
/** Near tiles hold clusters up to this far from the road; far tiles beyond. */
const NEAR_D = 300;
const FAR_D = 1700;

/** Seasons an item shows in (bitmask: 1 spring, 2 summer, 4 autumn, 8 winter). */
const ALL = 15;

const poiU = {
  uGlow: { value: 0 },
  /** 0..1 how deep the night is (the walls dim with it; the windows light earlier, at dusk). */
  uDim: { value: 0 },
};

interface Item {
  name: PoiName;
  x: number;
  y: number;
  z: number;
  /** Size multiplier on the sprite's own size. */
  k?: number;
  face: number;
  spin?: number;
  front?: number;
  show?: number;
  lit?: number;
  flip?: number;
}

function poiMaterial(map: THREE.Texture, glow: THREE.Texture): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, floraU, poiU);
    sh.uniforms.uGlowMap = { value: glow };
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aCell, aRnd, aFace, aSpin, aFront, aShow, aLit, aFlip;
        uniform float uTime, uSeason, uFlip;
        varying vec2 vCellUv;
        varying float vRnd, vShow, vLit;
        float showW(float mask, float s) {
          float w = 0.0;
          for (int i = 0; i < 4; i++) {
            float fi = float(i);
            float d = abs(s - fi);
            d = min(d, 4.0 - d);
            float bit = mod(floor(mask / pow(2.0, fi)), 2.0);
            w += bit * max(0.0, 1.0 - d);
          }
          return clamp(w, 0.0, 1.0);
        }`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        {
          float col = mod(aCell, ${PCOLS}.0);
          float row = floor(aCell / ${PCOLS}.0);
          // aFlip 0/1: mirrored with the sun's side (buildings); 2/3: absolute (a tractor's heading).
          float fl = aFlip > 1.5 ? aFlip - 2.0 : abs(aFlip - (aSpin != 0.0 ? 0.0 : uFlip));
          float ux = fl > 0.5 ? 1.0 - uv.x : uv.x;
          vCellUv = vec2((col + ux) / ${PCOLS}.0, 1.0 - (row + 1.0 - uv.y) / ${PROWS}.0);
          vRnd = aRnd;
          vLit = aLit;
          vShow = showW(aShow, mod(uSeason + (aRnd - 0.5) * 0.25, 4.0));
        }`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wc = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float sx = length(instanceMatrix[0].xyz);
        float sy = length(instanceMatrix[1].xyz);
        // Face the road, turning toward the camera by at most ~30 degrees.
        vec2 f = vec2(cos(aFace), sin(aFace));
        vec2 toCam = normalize(cameraPosition.xz - wc.xz + 1e-4);
        float ang = atan(f.x * toCam.y - f.y * toCam.x, dot(f, toCam));
        ang = clamp(ang, -0.5, 0.5);
        vec2 N = vec2(f.x * cos(ang) - f.y * sin(ang), f.x * sin(ang) + f.y * cos(ang));
        vec2 R = vec2(N.y, -N.x);
        vec2 q = position.xy;
        if (aSpin != 0.0) {
          float a = uTime * aSpin + aRnd * 6.28;
          q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
        } else q.y += 0.5;
        vec3 pos = wc.xyz + vec3(R.x, 0.0, R.y) * q.x * sx + vec3(0.0, q.y * sy, 0.0) + vec3(N.x, 0.0, N.y) * aFront;
        vec4 mvPosition = viewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uLight;
        uniform float uSnow, uGlow, uDim, uTime;
        uniform sampler2D uGlowMap;
        varying vec2 vCellUv;
        varying float vRnd, vShow, vLit;
        float ph(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }`,
      )
      .replace(
        '#include <map_fragment>',
        `{
          vec4 c = texture2D(map, vCellUv);
          vec2 tex = floor(vCellUv * vec2(${PCOLS}.0, ${PROWS}.0) * 128.0);
          // In and out of season: dissolve pixel by pixel.
          if (ph(tex + vRnd * 37.0) >= vShow) discard;
          float up = step(c.a, 0.9) * step(0.5, c.a);
          float lum = dot(c.rgb, vec3(0.3, 0.55, 0.15));
          c.rgb = mix(c.rgb, vec3(0.86, 0.9, 0.98) * (0.75 + lum * 0.8), up * smoothstep(ph(tex) * 0.4, ph(tex) * 0.4 + 0.3, uSnow));
          c.a = step(0.5, c.a);
          // At night the painted walls (often pale) would glow against the dark land: dim them,
          // the brighter pixels most, so the lit windows (added below) carry the house.
          vec3 lit = c.rgb * uLight;
          float bl = dot(lit, vec3(0.3, 0.55, 0.15));
          lit *= 1.0 - uDim * (0.2 + 0.3 * smoothstep(0.03, 0.2, bl));
          diffuseColor = vec4(lit, c.a);
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          // Windows lit at night: each window its own, by this house's occupancy.
          vec4 g = texture2D(uGlowMap, vCellUv);
          float on = step(fract(g.g * 7.31 + vRnd * 3.7), vLit);
          float beacon = step(0.985, g.g);
          on = max(on, beacon * (0.35 + 0.65 * step(0.5, fract(uTime * 0.45 + vRnd))));
          vec3 warm = mix(vec3(1.0, 0.66, 0.3), vec3(1.0, 0.84, 0.52), fract(g.g * 13.7));
          outgoingLight += warm * g.r * on * uGlow * 1.5;
        }
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'poi-card';
  return m;
}

/** Which clusters each landscape has, and how often (per grid cell). */
type Cluster = 'farmstead' | 'barn' | 'bales' | 'scarecrow' | 'cottage' | 'mill' | 'chapel' | 'church' | 'elevator' | 'windpump' | 'adobe' | 'watertower' | 'cabin' | 'boathouse' | 'lighthouse' | 'chalet' | 'villa' | 'pagoda' | 'teahouse' | 'shed';
const CLUSTERS: Record<Biome, [Cluster, number][]> = {
  farm: [['farmstead', 4], ['barn', 2], ['bales', 3], ['scarecrow', 1], ['watertower', 0.4], ['church', 0.5], ['shed', 1]],
  pasture: [['farmstead', 3], ['barn', 2], ['bales', 2], ['windpump', 1], ['cottage', 1], ['shed', 1]],
  meadow: [['cottage', 3], ['mill', 1.5], ['chapel', 1], ['bales', 1.5], ['farmstead', 1]],
  prairie: [['elevator', 2], ['farmstead', 2], ['windpump', 2], ['bales', 2], ['shed', 1]],
  forest: [['cabin', 2]],
  pine: [['cabin', 2]],
  birch: [['cabin', 2], ['cottage', 0.5]],
  lake: [['boathouse', 2], ['cabin', 1.5], ['church', 0.4]],
  wetland: [['boathouse', 1], ['cabin', 1], ['windpump', 0.5]],
  coast: [['lighthouse', 1.5], ['cottage', 2], ['boathouse', 0.6]],
  desert: [['adobe', 2], ['windpump', 2], ['watertower', 0.5]],
  canyon: [['adobe', 1], ['windpump', 1]],
  mountain: [['chalet', 3], ['chapel', 1]],
  vineyard: [['villa', 3], ['chapel', 1], ['cottage', 1]],
  paddy: [['pagoda', 1], ['teahouse', 2]],
  bamboo: [['teahouse', 2], ['pagoda', 1]],
};
/** Chance a grid cell has anything, per landscape. */
const DENSITY: Record<Biome, number> = { farm: 0.42, pasture: 0.38, meadow: 0.32, prairie: 0.3, forest: 0.1, pine: 0.1, birch: 0.12, lake: 0.22, wetland: 0.14, coast: 0.25, desert: 0.18, canyon: 0.1, mountain: 0.22, vineyard: 0.34, paddy: 0.3, bamboo: 0.18 };

export function pointsOfInterest(c: DecorCtx) {
  const r = c.route;
  const seed = r.seed;
  const { colour, glow } = poiAtlas(seed);
  Object.assign(window, { __poi: { colour, glow } });
  const gtex = new THREE.CanvasTexture(glow);
  gtex.magFilter = THREE.NearestFilter;
  gtex.minFilter = THREE.NearestFilter;
  gtex.generateMipmaps = false;
  const mat = poiMaterial(pixelTexture(colour), gtex);
  const card = new THREE.PlaneGeometry(1, 1);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();

  const ATTRS = ['aCell', 'aRnd', 'aFace', 'aSpin', 'aFront', 'aShow', 'aLit', 'aFlip'] as const;
  const build = (group: THREE.Group, items: Item[], rng: RNG, dynamic = false): THREE.InstancedMesh | null => {
    if (!items.length) return null;
    const im = new THREE.InstancedMesh(card, mat, items.length);
    const A: Record<string, Float32Array> = {};
    for (const a of ATTRS) A[a] = new Float32Array(items.length);
    items.forEach((it, i) => {
      const s = POI_SIZE[it.name] * (it.k ?? 1);
      m4.compose(v.set(it.x, it.y - (it.spin ? 0 : s * 0.02), it.z), q.identity(), sc.set(s, s, 1));
      im.setMatrixAt(i, m4);
      A.aCell[i] = POI_INDEX[it.name];
      A.aRnd[i] = rng.next();
      A.aFace[i] = it.face;
      A.aSpin[i] = it.spin ?? 0;
      A.aFront[i] = it.front ?? 0;
      A.aShow[i] = it.show ?? ALL;
      A.aLit[i] = it.lit ?? 0;
      A.aFlip[i] = it.flip ?? 0;
    });
    const own = card.clone();
    for (const a of ATTRS) {
      const attr = new THREE.InstancedBufferAttribute(A[a], 1);
      if (dynamic) attr.setUsage(THREE.DynamicDrawUsage);
      own.setAttribute(a, attr);
    }
    im.geometry = own;
    im.computeBoundingSphere();
    if (im.boundingSphere) im.boundingSphere.radius += 60;
    im.userData.dynamic = true;
    group.add(im);
    return im;
  };

  /**
   * The cluster for grid cell (gx, gz), if any: where it stands and what it is. Fixed
   * by the world, so near and far tiles agree on it.
   */
  const clusterAt = (gx: number, gz: number) => {
    const h = hash3(seed, gx * 7 + 3, gz * 13 + 5);
    const rng = new RNG(h);
    const x = (gx + 0.15 + rng.next() * 0.7) * GRID;
    const z = (gz + 0.15 + rng.next() * 0.7) * GRID;
    const n = r.near(x, z);
    if (n.dist === Infinity || n.dist < 50 || n.dist > FAR_D) return null;
    const s = Math.max(0, n.s);
    const d = n.d;
    const dist = n.dist;
    const { a, b, w } = r.biomeAt(s);
    const biome = rng.next() < w ? b : a;
    if (rng.next() > DENSITY[biome] * (dist > NEAR_D ? 0.7 : 1)) return null;
    const kind = pickC(rng, CLUSTERS[biome]);
    // Facing the road: toward the road's point nearest this place.
    const p = r.at(s);
    const side = d > 0 ? 1 : -1;
    const face = Math.atan2(-Math.cos(p.h) * side, Math.sin(p.h) * side);
    return { x, z, s, d, dist, biome, kind, face, h: p.h, side, rng };
  };

  const items = (cl: NonNullable<ReturnType<typeof clusterAt>>, far: boolean): { list: Item[]; tractor: { x: number; z: number; ax: number; az: number } | null } => {
    const { rng, face, h, side } = cl;
    const fx = Math.cos(h), fz = Math.sin(h); // along the road
    const ax = -Math.sin(h) * side, az = Math.cos(h) * side; // away from the road
    const list: Item[] = [];
    let tractor: { x: number; z: number; ax: number; az: number } | null = null;
    const put = (name: PoiName, along: number, away: number, o: Partial<Item> = {}) => {
      const x = cl.x + fx * along + ax * away;
      const z = cl.z + fz * along + az * away;
      const y = r.ground(x, z);
      if (y < WATER + 0.3 && name !== 'boathouse') return null;
      const it: Item = { name, x, y, z, face, lit: 0.55 + rng.next() * 0.4, ...o };
      list.push(it);
      return it;
    };
    const bales = (n: number, spread: number, away0: number) => {
      for (let k = 0; k < n; k++) put(rng.chance(0.75) ? 'bale' : 'stack', rng.range(-spread, spread), away0 + rng.range(-spread * 0.4, spread * 0.4), { show: 2 | 4, k: rng.range(0.9, 1.1), lit: 0, flip: rng.chance(0.5) ? 1 : 0 });
    };
    switch (cl.kind) {
      case 'farmstead':
        put('farmhouse', 0, 0);
        put('barn', 24, 14);
        if (rng.chance(0.7)) put('silo', 42, 20, { lit: 0 });
        if (rng.chance(0.5)) put('shed', -20, 12);
        if (rng.chance(0.4) && cl.biome !== 'meadow') {
          const wp = put('windpump', -34, 4, { lit: 0 });
          if (wp) list.push({ ...wp, name: 'wheel', y: wp.y + POI_SIZE.windpump * 0.85, spin: -1.4, front: 0.3, lit: 0 });
        }
        if (!far && rng.chance(0.6)) bales(rng.int(3, 8), 26, 50);
        if (!far && rng.chance(0.5) && cl.biome !== 'pasture') tractor = { x: cl.x + ax * 70, z: cl.z + az * 70, ax, az };
        break;
      case 'barn':
        put('barn', 0, 0);
        if (rng.chance(0.6)) put('silo', 18, 6, { lit: 0 });
        if (!far && rng.chance(0.5)) bales(rng.int(3, 6), 20, 30);
        break;
      case 'bales':
        if (far) break;
        bales(rng.int(6, 14), 40, 20);
        if (rng.chance(0.5)) tractor = { x: cl.x, z: cl.z, ax, az };
        break;
      case 'scarecrow':
        if (far) break;
        put('scarecrow', 0, 0, { show: 1 | 2 | 4, lit: 0 });
        if (rng.chance(0.6)) tractor = { x: cl.x + ax * 30, z: cl.z + az * 30, ax, az };
        break;
      case 'cottage':
        put('cottage', 0, 0, { k: rng.range(0.9, 1.15) });
        if (rng.chance(0.4)) put('shed', 18, 8);
        break;
      case 'mill': {
        const it = put('mill', 0, 0, { lit: 0.8 });
        // The sails' hub sits high on the cap, a little toward us.
        if (it) list.push({ ...it, name: 'sails', y: it.y + POI_SIZE.mill * 0.73, spin: 0.5 + env.wind * 0.8, front: 1.2, lit: 0 });
        break;
      }
      case 'chapel':
        put('chapel', 0, 0, { lit: 0.6 });
        break;
      case 'church':
        put('church', 0, 0, { lit: 0.5 });
        break;
      case 'elevator':
        put('elevator', 0, 0, { lit: 0.3 });
        if (rng.chance(0.6)) put('shed', 22, 6);
        break;
      case 'windpump': {
        const it = put('windpump', 0, 0, { lit: 0 });
        if (it) list.push({ ...it, name: 'wheel', y: it.y + POI_SIZE.windpump * 0.85, spin: -1.4, front: 0.3, lit: 0 });
        break;
      }
      case 'adobe':
        put('adobe', 0, 0);
        if (rng.chance(0.5)) put('adobe', 20, 10, { k: 0.8 });
        break;
      case 'watertower':
        put('watertower', 0, 0, { lit: 0 });
        break;
      case 'cabin':
        put('cabin', 0, 0, { lit: 0.8 });
        break;
      case 'boathouse': {
        // Find the shore near the cell's point.
        for (let k = 0; k < 14; k++) {
          const along = rng.range(-60, 60);
          const away = rng.range(-30, 90);
          const x = cl.x + fx * along + ax * away;
          const z = cl.z + fz * along + az * away;
          const y = r.ground(x, z);
          if (y > WATER - 0.2 && y < WATER + 1.2 && r.near(x, z).dist > 20) {
            list.push({ name: 'boathouse', x, y: Math.max(y, WATER), z, face, lit: 0.6 });
            break;
          }
        }
        break;
      }
      case 'lighthouse': {
        // On the highest point near the water.
        let best: Item | null = null;
        for (let k = 0; k < 14; k++) {
          const along = rng.range(-80, 80);
          const away = rng.range(0, 120);
          const x = cl.x + fx * along + ax * away;
          const z = cl.z + fz * along + az * away;
          const y = r.ground(x, z);
          if (y > WATER + 0.8 && (!best || y > best.y) && r.ground(x + ax * 30, z + az * 30) < WATER + 0.5) best = { name: 'lighthouse', x, y, z, face, lit: 0.9 };
        }
        if (best) list.push(best);
        else put('cottage', 0, 0);
        break;
      }
      case 'chalet':
        put('chalet', 0, 0, { k: rng.range(0.85, 1.1) });
        if (rng.chance(0.3)) put('chalet', 22, 14, { k: 0.75 });
        break;
      case 'villa':
        put('villa', 0, 0);
        break;
      case 'pagoda':
        put('pagoda', 0, 0, { lit: 0.7 });
        break;
      case 'teahouse':
        put('teahouse', 0, 0);
        break;
      case 'shed':
        put('shed', 0, 0, { lit: 0.2 });
        if (!far && rng.chance(0.4)) bales(rng.int(2, 5), 14, 16);
        break;
    }
    return { list, tractor };
  };

  /** Wind turbines in rows along a ridge, on the prairie and big farms: their own coarse grid. */
  const TGRID = 1100;
  const turbines = (t: TileCtx, far: boolean, out: Item[]) => {
    const gx0 = Math.floor(t.x0 / TGRID), gx1 = Math.floor((t.x0 + t.size) / TGRID);
    const gz0 = Math.floor(t.z0 / TGRID), gz1 = Math.floor((t.z0 + t.size) / TGRID);
    for (let gx = gx0; gx <= gx1; gx++)
      for (let gz = gz0; gz <= gz1; gz++) {
        const rng = new RNG(hash3(seed, gx * 31 + 1, gz * 17 + 2));
        const cx = (gx + 0.2 + rng.next() * 0.6) * TGRID;
        const cz = (gz + 0.2 + rng.next() * 0.6) * TGRID;
        const n = r.near(cx, cz);
        if (n.dist === Infinity || n.dist < 180) continue;
        const s = Math.max(0, n.s);
        const p = r.amount(s, 'prairie') + r.amount(s, 'farm') * 0.6 + r.amount(s, 'coast') * 0.5 + r.amount(s, 'pasture') * 0.3;
        if (rng.next() > p * 0.55) continue;
        const ang = rng.next() * Math.PI;
        const count = rng.int(3, 7);
        const ph = rng.next() * 6.28;
        for (let k = 0; k < count; k++) {
          const x = cx + Math.cos(ang) * (k - count / 2) * 170;
          const z = cz + Math.sin(ang) * (k - count / 2) * 170;
          if (x < t.x0 || x >= t.x0 + t.size || z < t.z0 || z >= t.z0 + t.size) continue;
          const nn = r.near(x, z);
          const dist = nn.dist;
          if (far ? dist < NEAR_D : dist >= NEAR_D) continue;
          if (dist < 120) continue;
          const y = r.ground(x, z);
          if (y < WATER + 1) continue;
          const pp = r.at(Math.max(0, nn.s));
          const side = nn.d > 0 ? 1 : -1;
          const face = Math.atan2(-Math.cos(pp.h) * side, Math.sin(pp.h) * side);
          out.push({ name: 'tower', x, y, z, face, lit: 1 });
          out.push({ name: 'blades', x, y: y + POI_SIZE.tower * 0.86, z, face, spin: 1.1 + (k % 2) * 0.1 + ph * 0.01, front: 2.5, lit: 0 });
        }
      }
  };

  const dress = (t: TileCtx, far: boolean) => {
    const list: Item[] = [];
    const tractors: { x: number; z: number; ax: number; az: number }[] = [];
    const gx0 = Math.floor(t.x0 / GRID), gx1 = Math.floor((t.x0 + t.size - 1) / GRID);
    const gz0 = Math.floor(t.z0 / GRID), gz1 = Math.floor((t.z0 + t.size - 1) / GRID);
    for (let gx = gx0; gx <= gx1; gx++)
      for (let gz = gz0; gz <= gz1; gz++) {
        // A cluster belongs to the tile its centre falls in (so it's built once).
        const h = hash3(seed, gx * 7 + 3, gz * 13 + 5);
        const pre = new RNG(h);
        const x = (gx + 0.15 + pre.next() * 0.7) * GRID;
        const z = (gz + 0.15 + pre.next() * 0.7) * GRID;
        if (x < t.x0 || x >= t.x0 + t.size || z < t.z0 || z >= t.z0 + t.size) continue;
        const cl = clusterAt(gx, gz);
        if (!cl) continue;
        if (far ? cl.dist < NEAR_D : cl.dist >= NEAR_D) continue;
        const { list: l, tractor } = items(cl, far);
        list.push(...l);
        if (tractor) tractors.push(tractor);
      }
    turbines(t, far, list);
    build(t.group, list, new RNG(hash3(seed, t.x0, t.z0)));
    for (const tr of tractors) tractorFlow(t, tr);
  };

  /**
   * A tractor working a field: up a row, a turn at the headland, back down the
   * next row over, kicking up dust. It parks at night and through the winter.
   */
  const tractorFlow = (t: TileCtx, at: { x: number; z: number; ax: number; az: number }) => {
    const rng = new RNG(hash3(seed, Math.round(at.x), Math.round(at.z)));
    // Rows run along the road (so the tractor crosses the view), lanes step away from it.
    const fx = at.az, fz = -at.ax;
    const L = rng.range(50, 110);
    const lane = 4.5;
    const lanes = rng.int(6, 12);
    const speed = rng.range(2.6, 3.6);
    const turnLen = Math.PI * lane * 0.5;
    const lap = (L + turnLen) * lanes * 2;
    let u = rng.next() * lap;
    const items: Item[] = [{ name: 'tractorA', x: at.x, y: r.ground(at.x, at.z), z: at.z, face: 0, lit: 0, show: 1 | 2 | 4 }];
    const PUFFS = 8;
    for (let k = 0; k < PUFFS; k++) items.push({ name: 'dust', x: at.x, y: -999, z: at.z, face: 0, lit: 0, show: 2 | 4 | 1 });
    const im = build(t.group, items, rng, true);
    if (!im) return;
    im.frustumCulled = false;
    const g = im.geometry;
    const cellA = g.getAttribute('aCell') as THREE.InstancedBufferAttribute;
    const faceA = g.getAttribute('aFace') as THREE.InstancedBufferAttribute;
    const flipA = g.getAttribute('aFlip') as THREE.InstancedBufferAttribute;
    const puffs = Array.from({ length: PUFFS }, () => ({ x: 0, y: -999, z: 0, age: 9 }));
    let puffT = 0;
    let pk = 0;
    let wheel = 0;
    // Rows out across the field and back again: lane 0, 1 .. n-1, n-1 .. 1, 0, and round (no jump).
    const laneOf = (k: number) => {
      const m = ((k % (2 * lanes)) + 2 * lanes) % (2 * lanes);
      return m < lanes ? m : 2 * lanes - 1 - m;
    };
    const pos = (uu: number) => {
      // Where along the lap: a straight row, then a half-turn at the headland onto the next row.
      const per = L + turnLen;
      const k = Math.floor(uu / per);
      const w = uu - k * per;
      const dir = k % 2 === 0 ? 1 : -1;
      const base = laneOf(k) * lane;
      const next = laneOf(k + 1) * lane;
      if (w < L) {
        const along = dir > 0 ? w - L / 2 : L / 2 - w;
        return { along, away: base, vx: dir, va: 0 };
      }
      const a = ((w - L) / turnLen) * Math.PI;
      const along = dir * (L / 2 + Math.sin(a) * lane * 0.5);
      const side = Math.sign(next - base) || 1;
      return { along, away: base + (next - base) * (1 - Math.cos(a)) * 0.5, vx: dir * Math.cos(a), va: Math.sin(a) * side };
    };
    t.tick((dt, time, car) => {
      const s4 = ((env.season % 4) + 4) % 4;
      const working = car.night < 0.4 && Math.abs(s4 - 3) > 0.6;
      if (working) u = (u + dt * speed) % lap;
      const p = pos(u);
      // Back and forth from lane 0 out to the far lane, then back the same way (lanes wrap).
      const x = at.x + fx * p.along + at.ax * p.away;
      const z = at.z + fz * p.along + at.az * p.away;
      const y = r.ground(x, z);
      m4.compose(v.set(x, y - 0.1, z), q.identity(), sc.set(POI_SIZE.tractorA, POI_SIZE.tractorA, 1));
      im.setMatrixAt(0, m4);
      // Which way it's heading on screen: compare with the camera's right (from the car's view).
      const vx = fx * p.vx + at.ax * p.va;
      const vz = fz * p.vx + at.az * p.va;
      const tx = car.x - x, tz = car.z - z;
      const tl = Math.hypot(tx, tz) || 1;
      // The card's right is (N.z, -N.x) with N toward the car.
      const right = (vx * (tz / tl) - vz * (tx / tl));
      flipA.array[0] = right > 0 ? 2 : 3;
      faceA.array[0] = Math.atan2(tz, tx);
      if (working) wheel += dt * speed * 1.2;
      cellA.array[0] = POI_INDEX[Math.floor(wheel) % 2 ? 'tractorB' : 'tractorA'];
      // Dust behind it, rising and spreading, in the dry seasons.
      const dusty = working && s4 > 0.6 && s4 < 2.6 && env.wet < 0.3;
      puffT -= dt;
      if (dusty && puffT <= 0) {
        puffT = 0.35;
        const pf = puffs[pk++ % PUFFS];
        pf.x = x - vx * 2.4;
        pf.z = z - vz * 2.4;
        pf.y = y;
        pf.age = 0;
      }
      puffs.forEach((pf, k) => {
        pf.age += dt;
        const life = 2.6;
        const a = pf.age / life;
        const sz = a < 1 ? (0.5 + a * 1.4) * POI_SIZE.dust * 0.5 : 0;
        m4.compose(v.set(pf.x + 0.3 * pf.age, pf.y + pf.age * 0.4 - sz * 0.25, pf.z), q.identity(), sc.set(sz, sz * (1 - a * 0.3), 1));
        im.setMatrixAt(k + 1, m4);
        faceA.array[k + 1] = Math.atan2(tz, tx);
      });
      im.instanceMatrix.needsUpdate = true;
      cellA.needsUpdate = true;
      faceA.needsUpdate = true;
      flipA.needsUpdate = true;
      void time;
    });
  };

  c.land.decorate((t) => dress(t, false));
  c.land.decorateFar((t) => dress(t, true));

  return {
    update(_dt: number, _t: number, car: CarView) {
      // Lights come on at dusk and go out at dawn.
      poiU.uGlow.value = Math.min(1, Math.max(0, (car.night - 0.08) / 0.4));
      poiU.uDim.value = smoothstep(0.55, 0.95, car.night);
    },
  };
}

function pickC(rng: RNG, w: [Cluster, number][]): Cluster {
  let tot = 0;
  for (const [, v] of w) tot += v;
  let x = rng.next() * tot;
  for (const [n, v] of w) if ((x -= v) <= 0) return n;
  return w[0][0];
}
