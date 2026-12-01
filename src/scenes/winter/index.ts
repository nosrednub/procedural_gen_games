// Winter Clearing: an endless snowy woodland. The world is streamed in chunks
// (see engine/chunks.ts). The land (clearings, woods, lakes, creeks, trails) is
// world-space (land.ts); each chunk's layout (ponds, cabin, one rare vignette,
// trees and bushes) is in sites.ts. Characters live in core.ts, play.ts,
// life.ts, more.ts, and spots.ts (activities at the vignettes).
import * as THREE from 'three';
import { RNG, makeNoise2D, fbm, smoothstep } from '../../engine/rng';
import { PixelCamera, DayCycle, Drift, Lamps, LightKey, OFF, box, mesh, lam, vcol } from '../../engine/kit';
import { Chunks, Chunk } from '../../engine/chunks';
import { installTerrain } from '../../engine/terrain';
import { World, Shared } from '../../engine/world';
import { coniferGeometry } from '../../engine/flora';
import type { SceneDef } from '../../engine/scene';
import { CORE } from './core';
import { PLAY } from './play';
import { LIFE } from './life';
import { MORE } from './more';
import { SPOTS } from './spots';
import { Land } from './land';
import { layout } from './sites';

const SNOW = 0xeef2ff;
const POOL = [...CORE, ...PLAY, ...LIFE, ...MORE, ...SPOTS];

// Afternoon, sunset, a moonlit night, dawn, midday. The moon stays off to one
// side: straight behind the camera its shadows would read as reflections.
const KEYS: LightKey[] = [
  { t: 0.0, el: 30, az: -125, sun: [0.55, 0.41, 0.17], amb: [0.33, 0.29, 0.6], night: 0 },
  { t: 0.18, el: 14, az: -105, sun: [0.62, 0.3, 0.12], amb: [0.3, 0.22, 0.5], night: 0.15 },
  { t: 0.25, el: 9, az: -98, sun: OFF, amb: [0.15, 0.13, 0.36], night: 0.8 },
  { t: 0.27, el: 45, az: -115, sun: OFF, amb: [0.1, 0.11, 0.3], night: 1 },
  { t: 0.33, el: 46, az: -120, sun: [0.1, 0.14, 0.28], amb: [0.07, 0.09, 0.24], night: 1 },
  { t: 0.5, el: 42, az: -160, sun: [0.1, 0.14, 0.28], amb: [0.07, 0.09, 0.24], night: 1 },
  { t: 0.55, el: 40, az: -165, sun: OFF, amb: [0.12, 0.12, 0.32], night: 0.8 },
  { t: 0.57, el: 9, az: -262, sun: OFF, amb: [0.18, 0.16, 0.38], night: 0.6 },
  { t: 0.63, el: 15, az: -255, sun: [0.5, 0.3, 0.25], amb: [0.26, 0.22, 0.48], night: 0.15 },
  { t: 0.82, el: 60, az: -185, sun: [0.6, 0.56, 0.42], amb: [0.36, 0.38, 0.62], night: 0 },
  { t: 1.0, el: 30, az: -125, sun: [0.55, 0.41, 0.17], amb: [0.33, 0.29, 0.6], night: 0 },
];

// Building palettes: each cabin mixes one of each.
const WALLS = [0x7d4c3b, 0x8a5a3a, 0x6a4a5a, 0x9a6a4a, 0x5a4a3a, 0xa04a3a, 0x7a6a58, 0x4a5a6a];
const ROOFS = [0x6a4033, 0x4a3a44, 0x3a4a4a, 0x7a3a30, 0x5a5048];
const DOORS = [0x3c2a2c, 0x7a2a2a, 0x2a4a3a, 0x2a3a5a, 0x8a6a3a];

/**
 * Snow colour at a world point (in texels). Only the broad drift pattern slides
 * downwind (`shift`); fine grain and sparkles stay put. Every chunk is painted
 * with this same function, so neighbours always match at their edges.
 */
function snowAt(noise: (x: number, y: number) => number, gx: number, gy: number, shift: number): [number, number, number] {
  const n = fbm(noise, (gx - shift) / 120, gy / 120, 2);
  const m = noise(gx / 7, gy / 7);
  // A cheap hash gives fixed sparkles and grain that don't move with the wind.
  const h = ((Math.imul(gx | 0, 73856093) ^ Math.imul(gy | 0, 19349663)) >>> 0) / 4294967296;
  if (h < 0.0012) return [255, 255, 255];
  const s = 0.88 + 0.12 * n + (m - 0.5) * 0.035 + (h - 0.5) * 0.02;
  return [236 * s, 240 * s, 252 * Math.min(1, s + 0.05)];
}

const scene: SceneDef = {
  title: 'Winter Clearing',
  mood: { scale: 'major', roots: [50, 52, 53, 55, 57], bpm: [66, 80], lead: 'bell', bed: 'wind' },
  create(seed, opts) {
    const rng = new RNG(seed);
    const noise = makeNoise2D(rng.fork());
    // Gentle rolling hills; some seeds are nearly flat, some properly hilly.
    installTerrain(seed, rng.range(0.6, 3.2), rng.range(30, 60));
    const three = new THREE.Scene();
    three.background = new THREE.Color(0x1a1c2c);
    const cam = new PixelCamera(58);
    cam.resize(opts.lowW, opts.lowH);
    const shared = new Shared();
    const world = new World(three, cam, rng, noise, null, undefined, shared);
    const sky = new DayCycle(three, KEYS, 110);
    const lamps = new Lamps(three, 6);
    const snowMat = lam(SNOW);
    const land = new Land(noise, rng.fork()); // forests, clearings, lakes, creeks, trails
    let windShift = 0; // how far (texels) the wind has blown so far
    // The drift pattern every chunk is painted at. It catches up with the wind in
    // small steps, once per round of repainting, so neighbouring chunks painted
    // at different moments differ by a few texels at most (no visible seams).
    let paintShift = 0;
    const paintSnow = (c: Chunk, y0: number, y1: number) => {
      const g = c.ground;
      g.reshade(y0, y1, (x, z, kind) => (kind === 0 ? snowAt(noise, x * g.tpu, z * g.tpu, paintShift) : null));
    };

    // ---- One chunk ---------------------------------------------------------------
    // Biomes, lakes, creeks and trails are world-space (land.ts); the chunk's
    // own layout (ponds, cabin, one rare vignette, trees, bushes) is in sites.ts.
    function build(c: Chunk) {
      layout(c, land, { smoke, post, cabin, xmasTree });
      paintSnow(c, 0, c.ground.th); // the same drift paint as every other chunk
      // Life: busier in open ground, quieter deep in the woods.
      const open = 1 - land.density(c.x, c.z);
      c.populate(Math.round(chunks.director.perChunk(c.size, c.rng) * (0.25 + 0.8 * open)));
    }

    /** A lamp post with a snow cap; its light comes from the shared pool. */
    function post(c: Chunk, x: number, z: number) {
      box(0.18, 3.5, 0.18, 0x2a2a3a, x, 0, z, c.group);
      box(0.42, 0.42, 0.42, c.glows.add(0xffcf7a, 0.4), x, 3.4, z, c.group).castShadow = false;
      box(0.6, 0.14, 0.6, SNOW, x, 3.82, z, c.group);
      c.lamp(x, 3.2, z + 0.4, 20, 24);
      c.world.block(x, z, 0.5);
    }

    function cabin(c: Chunk, x: number, z: number) {
      const r = c.rng;
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const cw = r.range(5, 8.5);
      const cd = r.range(4, 6);
      const wallH = r.range(2.4, 3.4);
      const pitch = r.range(1.4, 3.0);
      box(cw, wallH, cd, r.pick(WALLS), 0, 0, 0, g);
      // Roof: a triangle pushed along the cabin. Gable ends one colour, slopes snow.
      const tri = new THREE.Shape();
      tri.moveTo(-cd / 2 - 0.7, 0);
      tri.lineTo(cd / 2 + 0.7, 0);
      tri.lineTo(0, pitch);
      tri.closePath();
      const roofG = new THREE.ExtrudeGeometry(tri, { depth: cw + 1, bevelEnabled: false });
      roofG.translate(0, 0, -(cw + 1) / 2);
      roofG.rotateY(Math.PI / 2);
      mesh(roofG, [lam(r.pick(ROOFS)), lam(SNOW)], 0, wallH, 0, g);
      const chx = r.range(-cw / 2 + 0.8, cw / 2 - 0.8);
      const chH = pitch + r.range(0.6, 1.4);
      box(0.8, chH, 0.8, r.pick([0x6b4044, 0x5a5a62, 0x7a5040]), chx, wallH, -0.6, g);
      box(1.0, 0.2, 1.0, SNOW, chx, wallH + chH, -0.6, g);
      const doorX = r.range(-cw / 2 + 1, cw / 2 - 1);
      box(0.95, 1.8, 0.1, r.pick(DOORS), doorX, 0, cd / 2 + 0.03, g);
      const win = c.glows.add(r.pick([0xffc46a, 0xffb050, 0xffd890]), 0.45);
      for (let wx = -cw / 2 + 1; wx < cw / 2 - 0.6; wx += r.range(1.6, 2.4))
        if (Math.abs(wx - doorX) > 1.1) box(r.range(0.8, 1.2), r.range(0.7, 1.1), 0.1, win, wx, 0.9, cd / 2 + 0.03, g).castShadow = false;
      if (r.chance(0.7)) {
        const hues = r.chance(0.5) ? [0xff5a4a, 0xffd24a, 0x5ad07a, 0x58a8ff] : [r.pick([0xfff0c0, 0xffd24a, 0x7ad0ff])];
        const n = Math.round(cw * 1.6);
        for (let i = 0; i < n; i++) {
          const bulb = c.glows.add(hues[i % hues.length], 0.8, hues.length > 1 ? [r.range(1.2, 2.6), r.range(0, 6)] : undefined);
          box(0.16, 0.16, 0.16, bulb, -cw / 2 + 0.3 + (i * (cw - 0.6)) / (n - 1), wallH - 0.13, cd / 2 + 0.75, g).castShadow = false;
        }
      }
      if (r.chance(0.5)) box(r.range(1, 2), r.range(0.6, 1), 0.8, r.pick([0x6a4a3a, 0x5a3a2c]), cw / 2 + 0.6, 0, r.range(-1, 1), g); // woodpile
      c.group.add(g);
      c.lamp(x + doorX, 1.4, z + cd / 2 + 2.2, 11, 18);
      c.world.block(x, z, cw / 2 + 1.3, cd / 2 + 1.3);
      c.world.places.door = { x: x + doorX, z: z + cd / 2 + 0.9, rx: 0.6, rz: 0.6 };
      smoke(c, new THREE.Vector3(x + chx, wallH + chH + 0.2, z - 0.6));
      if (r.chance(0.6)) post(c, x + r.pick([-1, 1]) * (cw / 2 + 2.5), z + cd / 2 + 2.5);
    }

    function xmasTree(c: Chunk, x: number, z: number) {
      const r = c.rng;
      const h = r.range(6.5, 9.5);
      const { geometry, baseRadius } = coniferGeometry(r.fork(), h);
      mesh(geometry, vcol, x, 0, z, c.group);
      const hues = r.pick([[0xff4a3a, 0xffd23a, 0x4ad07a, 0x4aa8ff, 0xff7ad0], [0xfff0c0], [0xff4a3a, 0xfff0c0], [0x7ad0ff, 0xffffff]]);
      for (let i = 0; i < 26; i++) {
        const f = r.range(0.06, 0.88);
        const rad = baseRadius * (1 - f) * 0.86 + 0.18;
        const a = r.range(-0.5, Math.PI + 0.5); // mostly the side facing us
        box(0.19, 0.19, 0.19, c.glows.add(r.pick(hues), 0.85, [r.range(1, 3), r.range(0, 6)]), x + Math.cos(a) * rad, 1.3 + f * (h - 1.6), z + Math.sin(a) * rad, c.group).castShadow = false;
      }
      box(0.4, 0.4, 0.4, c.glows.add(0xfff0a0, 0.9), x, h + 0.25, z, c.group).rotation.y = Math.PI / 4;
      c.lamp(x, 3.5, z + 3, 7, 14);
      c.world.block(x, z, baseRadius + 0.6);
      c.world.places.tree = { x, z, rx: baseRadius + 0.6, rz: baseRadius + 0.6 };
    }

    /** Chimney smoke: puffs rise, drift downwind and fade (transparent points). */
    function smoke(c: Chunk, top: THREE.Vector3) {
      const N = 24;
      const pos = new Float32Array(N * 3);
      const col = new Float32Array(N * 4);
      const life = Float32Array.from({ length: N }, (_, i) => i / N);
      const ph = Float32Array.from({ length: N }, () => c.rng.range(0, 6.28));
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
      pts.frustumCulled = false;
      c.group.add(pts);
      c.acts.push({
        update(dt) {
          const s = 0.62 - shared.night * 0.42;
          for (let i = 0; i < N; i++) {
            const l = (life[i] = (life[i] + dt / 6) % 1);
            pos.set([top.x + windX * l * l * 2.2 + Math.sin(l * 9 + ph[i]) * 0.35 * l, top.y + l * 5.5, top.z + Math.cos(l * 7 + ph[i]) * 0.35 * l], i * 3);
            col.set([s, s, s + 0.1, (1 - l) * 0.75], i * 4);
          }
          geo.attributes.position.needsUpdate = true;
          geo.attributes.color.needsUpdate = true;
        },
      });
    }

    const chunks = new Chunks({ parent: three, cam, shared, seed, noise, lamps, build, pool: POOL });

    // ---- Weather ---------------------------------------------------------------------
    const heavy = rng.range(0.4, 1.4); // some seeds are a flurry, some a near-calm
    const flakes = [
      new Drift(three, rng.fork(), { count: Math.round(1500 * heavy), size: 1, colors: [0xffffff], yMax: 26, fall: [1.8, 3.6], sway: 0.8 }),
      new Drift(three, rng.fork(), { count: Math.round(260 * heavy), size: 2, colors: [0xffffff], yMax: 26, fall: [2.2, 4.5], sway: 0.8 }),
    ];
    // Spindrift: snow skimming along the ground, only visible when it gusts.
    const spin = new Drift(three, rng.fork(), { count: 700, size: 1, colors: [0xf4f6ff, 0xe0e6ff], yMax: 0.6, fall: [0.05, 0.2], sway: 0.2 });
    let windX = 1;
    let reshadeAt = 0;
    let reshadeRow = 0;
    const order: Chunk[] = [];

    return {
      scene: three,
      camera: cam.camera,
      view: cam,
      world,
      resize: (w, h) => cam.resize(w, h),
      update(dt, t) {
        const p = opts.time !== undefined ? opts.time : (t / (opts.cycle ?? 360)) % 1;
        sky.apply(p);
        sky.follow(cam.target, Math.max(cam.hx, cam.hz) + 18);
        shared.night = sky.night;
        lamps.update(sky.night, t, cam.target);
        // Wind: slow noise gives calm spells and gusts.
        shared.gust = smoothstep(0.25, 0.8, noise(t * 0.07, 3.3)) * 0.8 + noise(t * 0.5, 9.1) * 0.2;
        windX = 0.8 + shared.gust * 6;
        windShift += windX * dt * 0.6;
        chunks.update(dt, t);
        for (const f of flakes) {
          f.setBrightness(1 - sky.night * 0.5);
          f.update(dt, t, windX, cam);
        }
        spin.points.visible = shared.gust > 0.35;
        spin.setBrightness(1 - sky.night * 0.5);
        spin.update(dt, t, windX * 3.5, cam, windX * 0.3);

        // The wind slowly moves the drifts: every 0.25 s one band of one chunk's
        // snow is repainted from the drift pattern at its new, blown position.
        reshadeAt += dt;
        if (reshadeAt > 0.25) {
          reshadeAt = 0;
          if (!order.length) {
            // A new round: every chunk will be repainted at the same, slightly advanced drift.
            paintShift += Math.min(windShift - paintShift, 4);
            chunks.forEach((c) => order.push(c));
          }
          const c = order[0];
          if (c) {
            paintSnow(c, reshadeRow, reshadeRow + 48);
            reshadeRow += 48;
            if (reshadeRow >= c.ground.th) {
              reshadeRow = 0;
              order.shift();
            }
          }
        }
      },
    };
  },
};

export default scene;
