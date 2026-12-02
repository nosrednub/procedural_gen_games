// Winter Clearing: an endless snowy woodland. The world is streamed in chunks
// (see engine/chunks.ts). The land (clearings, woods, lakes, creeks, trails) is
// world-space (land.ts); each chunk's layout (ponds, cabin, one rare vignette,
// trees and bushes) is in sites.ts. Characters live in core.ts, play.ts,
// life.ts, more.ts, and spots.ts (activities at the vignettes).
import * as THREE from 'three';
import { RNG, makeNoise2D, smoothstep, clamp, hash3 } from '../../engine/rng';
import { PixelCamera, DayCycle, Drift, Lamps, LightKey, OFF, box, mesh, lam, vcol } from '../../engine/kit';
import { trace } from '../../engine/touch';
import { Chunks, Chunk } from '../../engine/chunks';
import { installTerrain } from '../../engine/terrain';
import { World, Shared } from '../../engine/world';
import { coniferGeometry } from '../../engine/flora';
import type { SceneDef } from '../../engine/scene';
import { CORE } from './core';
import { PLAY } from './play';
import { LIFE, woodStock, mailbox } from './life';
import { MORE } from './more';
import { SPOTS } from './spots';
import { Land, ICE } from './land';
import { layout } from './sites';
import { Weather, Painter, Mounds, Puffs, Streaks, iceMap, IceMap, exposeWeather } from './weather';
import type { Place } from '../../engine/world';

const SNOW = 0xeef2ff;
const POOL = [...CORE, ...PLAY, ...LIFE, ...MORE, ...SPOTS];
// Dev aid: `&spot=<id prefix>` makes matching activities near-certain where they can run.
if (import.meta.env.DEV && typeof location !== 'undefined') {
  const want = (new URLSearchParams(location.search).get('spot') ?? '').split(',').filter(Boolean);
  if (want.length) for (const d of POOL) if (want.some((p) => d.id.startsWith(p))) d.weight = 1e4;
}
// Kids' play gets likelier after a storm; these are the weights to scale from.
const PLAY_WEIGHT = new Map(PLAY.map((d) => [d, d.weight ?? 1]));
const LEANERS = new Set(['person', 'child', 'elf']);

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

const scene: SceneDef = {
  title: 'Winter Clearing',
  uses: { flora: true },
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
    const land = new Land(noise, rng.fork(), opts.flora ?? 0.5); // forests, clearings, lakes, creeks, trails
    let windShift = 0; // how far (texels) the wind has blown so far
    // The weather (weather.ts): a seeded chain of states, gust fronts, lying snow.
    const wx = new Weather(seed, noise);
    exposeWeather(wx);
    // The drift pattern every chunk is painted at. It catches up with the wind in
    // small steps, once per round of repainting, so neighbouring chunks painted
    // at different moments differ by a few texels at most (no visible seams).
    // Everything else the paint reads (fresh snow, scoured patches, snow over
    // ice) is latched per round in the same way.
    let paintShift = 0;
    const painter = new Painter(noise, wx);
    const ices = new WeakMap<Chunk, IceMap>();
    const mounds = new WeakMap<Chunk, Mounds>();
    const paintSnow = (c: Chunk, y0: number, y1: number) => {
      const g = c.ground;
      const tpu = g.tpu;
      const im = ices.get(c);
      g.reshade(y0, y1, (x, z, kind) => {
        if (kind === 0) return painter.snow(x, z, tpu);
        if (kind !== ICE || !im) return null;
        const px = Math.floor((x - c.x0) * tpu) - im.x0;
        const py = Math.floor((z - c.z0) * tpu) - im.y0;
        if (px < 0 || py < 0 || px >= im.w || py >= im.h) return null;
        return painter.ice(im, py * im.w + px, x, z, tpu);
      });
    };
    /** Ponds kept swept: the chunk's pond while someone is using it. */
    const keepClear = (c: Chunk) => {
      const clear: Place[] = (painter.clear = []);
      const p = c.world.places.pond;
      if (!p || c.world.places.rink === p) return;
      for (const a of c.acts)
        if (!a.retired && a.x !== undefined && a.z !== undefined && ((a.x - p.x) / (p.rx + 3)) ** 2 + ((a.z - p.z) / (p.rz + 3)) ** 2 < 1) {
          clear.push(p);
          return;
        }
    };

    // ---- One chunk ---------------------------------------------------------------
    // Biomes, lakes, creeks and trails are world-space (land.ts); the chunk's
    // own layout (ponds, cabin, one rare vignette, trees, bushes) is in sites.ts.
    function build(c: Chunk) {
      layout(c, land, { smoke, post, cabin, xmasTree });
      const im = iceMap(c, land); // the ice's own paint, before snow drifts over it
      if (im) ices.set(c, im);
      painter.clear = [];
      paintSnow(c, 0, c.ground.th); // the same drift paint as every other chunk
      mounds.set(c, new Mounds(c, land, wx, seed));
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
      let winX: number | null = null; // the first window, where a hauled-in tree is later seen lit
      for (let wx = -cw / 2 + 1; wx < cw / 2 - 0.6; wx += r.range(1.6, 2.4))
        if (Math.abs(wx - doorX) > 1.1) {
          box(r.range(0.8, 1.2), r.range(0.7, 1.1), 0.1, win, wx, 0.9, cd / 2 + 0.03, g).castShadow = false;
          if (winX === null) winX = wx;
        }
      if (r.chance(0.7)) {
        const hues = r.chance(0.5) ? [0xff5a4a, 0xffd24a, 0x5ad07a, 0x58a8ff] : [r.pick([0xfff0c0, 0xffd24a, 0x7ad0ff])];
        const n = Math.round(cw * 1.6);
        for (let i = 0; i < n; i++) {
          const bulb = c.glows.add(hues[i % hues.length], 0.8, hues.length > 1 ? [r.range(1.2, 2.6), r.range(0, 6)] : undefined);
          box(0.16, 0.16, 0.16, bulb, -cw / 2 + 0.3 + (i * (cw - 0.6)) / (n - 1), wallH - 0.13, cd / 2 + 0.75, g).castShadow = false;
        }
      }
      const woodpile = r.chance(0.7) ? r.range(-0.8, 0.8) : null;
      c.group.add(g);
      c.lamp(x + doorX, 1.4, z + cd / 2 + 2.2, 11, 18);
      c.world.block(x, z, cw / 2 + 1.3, cd / 2 + 1.3);
      c.world.places.door = Object.assign({ x: x + doorX, z: z + cd / 2 + 0.9, rx: 0.6, rz: 0.6 }, winX === null ? {} : { win: { x: x + winX, z: z + cd / 2 + 0.1 } });
      mailbox(c.world, x + doorX + (doorX > 0 ? -2.4 : 2.4), z + cd / 2 + 2.4, r.fork());
      if (woodpile !== null) woodStock(c.world, x + cw / 2 + 1.0, z + woodpile, r.fork());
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
    if (import.meta.env.DEV) Object.assign(globalThis, { __winterChunks: chunks, __winterCam: cam });

    // ---- Weather ---------------------------------------------------------------------
    void rng.range(0.4, 1.4); // keeps the scene's random stream as it was
    // Flakes are allocated at blizzard strength; the weather shows a share of them.
    const flakes = [
      new Drift(three, rng.fork(), { count: 3200, size: 1, colors: [0xffffff], yMax: 26, fall: [1.8, 3.6], sway: 0.8 }),
      new Drift(three, rng.fork(), { count: 700, size: 2, colors: [0xffffff], yMax: 26, fall: [1.5, 3.2], sway: 1.0 }),
    ];
    // Spindrift: snow skimming along the ground, only visible when it gusts.
    const spin = new Drift(three, rng.fork(), { count: 700, size: 1, colors: [0xf4f6ff, 0xe0e6ff], yMax: 0.6, fall: [0.05, 0.2], sway: 0.2 });
    const puffs = new Puffs(three);
    const streaks = new Streaks(three);
    const fxr = new RNG(hash3(seed, 0x51, 0x77)); // particles only
    const dens = 0.75 + wx.stormy * 0.5; // stormy seeds snow harder
    // Haze: fog made once (so materials compile once), its strength animated.
    const fog = (three.fog = new THREE.Fog(0xdde4f4, 1e5, 1e5 + 1));
    let windX = 1;
    let round: Chunk[] = [];
    let roundNo = 0;
    let row = 0;
    const painted = new WeakMap<Chunk, number>();
    let userPop = shared.population;
    let lastPop = NaN;
    let streakAcc = 0;

    const startChunk = (c: Chunk) => {
      keepClear(c);
      // Tracks fill in faster while it snows.
      const m = wx.mix;
      const st = c.ground.styles;
      st[0].decay = 0.016 * (1 + 3.5 * m.snow + m.wind);
      if (st[2]) st[2].decay = 0.03 * (1 + 3 * m.snow);
      if (st[ICE]) st[ICE].decay = 0.007 * (1 + 2 * m.snow);
    };
    /** Repaint a few rows at a time within a small time budget, visible chunks only. */
    const repaint = () => {
      const t0 = performance.now();
      for (let n = 0; n < 16; n++) {
        if (!round.length) {
          paintShift += Math.min(windShift - paintShift, 5);
          painter.latch(paintShift);
          roundNo++;
          chunks.forEach((c) => c.group.visible && round.push(c));
          if (!round.length) return;
          round.sort((a, b) => (painted.get(a) ?? 0) - (painted.get(b) ?? 0)); // stalest first
          row = 0;
          startChunk(round[0]);
        }
        const c = round[0];
        if (chunks.at(c.x, c.z) === c) paintSnow(c, row, row + 4);
        row += 4;
        if (row >= c.ground.th) {
          painted.set(c, roundNo);
          round.shift();
          row = 0;
          if (round.length) startChunk(round[0]);
        }
        if (performance.now() - t0 > 1.2) break;
      }
    };
    /** People lean into a blizzard (only when upright and not posed by their activity). */
    const lean = (c: Chunk, want: number) => {
      for (const o of c.world.scene.children) {
        const ud = o.userData;
        if (!ud.kind || !LEANERS.has(ud.kind)) continue;
        const r = o.rotation;
        const mine = ud.wl as number[] | undefined;
        if (mine) {
          if (Math.abs(r.x - mine[0]) > 1e-6 || Math.abs(r.z - mine[1]) > 1e-6) {
            ud.wl = undefined; // the activity has posed them: hands off
            continue;
          }
        } else if (r.x !== 0 || r.z !== 0 || want < 0.005) continue;
        if (want < 0.005) {
          r.set(0, r.y, 0);
          r.order = 'XYZ';
          ud.wl = undefined;
          continue;
        }
        r.order = 'YXZ';
        const lx = -want * Math.sin(r.y);
        const lz = want * Math.cos(r.y);
        r.x = lx;
        r.z = lz;
        const w = (ud.wl ??= [0, 0]) as number[];
        w[0] = lx;
        w[1] = lz;
      }
    };

    // The viewer touching the snow: draw mode presses lines in (they fill back in
    // as the ground heals, much faster while it snows); a tap kicks up powder.
    const press = (x: number, z: number, amt: number, r: number) => chunks.at(x, z)?.ground.stamp(x, z, amt, r, true);
    const kick = (x: number, z: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const a = rng.range(0, 6.28);
        const v = rng.range(0.4, 1.3);
        puffs.emit(x, rng.range(0.05, 0.25), z, Math.cos(a) * v, rng.range(0.6, 1.6), Math.sin(a) * v * 0.7, rng.range(0.6, 1.4));
      }
    };
    const draw = trace(press, { depth: 1.2, radius: 1, onStep: (x, z) => (kick(x, z, 2), world.sound('swish', x, z)) });

    return {
      scene: three,
      camera: cam.camera,
      view: cam,
      world,
      resize: (w, h) => cam.resize(w, h),
      touch(t) {
        if (t.phase !== 'tap') return draw(t);
        press(t.x, t.z, 1.5, 1);
        kick(t.x, t.z, 9);
        world.sound('snow', t.x, t.z);
      },
      update(dt, t) {
        const p = opts.time !== undefined ? opts.time : (t / (opts.cycle ?? 360)) % 1;
        sky.apply(p);
        sky.follow(cam.target, Math.max(cam.hx, cam.hz) + 18);
        shared.night = sky.night;
        lamps.update(sky.night, t, cam.target);
        // Weather: the state eases along; gust fronts sweep across.
        const dtW = wx.update(dt, cam.target.x, cam.target.z, cam.hx);
        const m = wx.mix;
        shared.gust = clamp(m.wind * 0.8 + wx.gustHere * 0.55 + (noise(t * 0.5, 9.1) - 0.5) * 0.1, 0, 1);
        windX = 0.6 + m.wind * 7 + wx.gustHere * 5;
        windShift += windX * dt * 0.6;
        // Overcast while it snows (flatter light), crisp and bright after a storm.
        const cloud = clamp(m.snow * 0.6 + m.haze * 1.2, 0, 0.85);
        sky.sun.color.multiplyScalar(1 - 0.5 * cloud + 0.12 * m.sparkle);
        sky.ambient.color.multiplyScalar(1 + 0.15 * cloud);
        if (m.haze < 0.005) fog.near = fog.far = 1e5;
        else {
          fog.near = 150 - m.haze * 400;
          fog.far = fog.near + 400;
          const k = 1 - sky.night * 0.85;
          fog.color.setRGB(0.86 * k, 0.89 * k, 0.96 * k + 0.04);
        }
        // People: fewer out in a storm, kids out after it, everyone slower and leaning in a blizzard.
        const storm = smoothstep(0.35, 0.85, m.snow * 0.45 + m.wind * 0.75);
        const blizz = smoothstep(0.45, 0.85, m.wind);
        shared.storm = storm; shared.sparkle = m.sparkle; // the music leans dark in a storm, bright after one
        if (shared.population !== lastPop) userPop = shared.population; // the viewer moved the slider
        lastPop = userPop * (1 - 0.55 * storm) * (1 + 0.2 * m.sparkle);
        if (Number.isInteger(lastPop)) lastPop += 1e-4;
        shared.population = lastPop;
        for (const [d, w] of PLAY_WEIGHT) d.weight = w * (1 + 1.6 * m.sparkle) * (1 - 0.3 * storm);
        chunks.update(dt * (1 - 0.15 * blizz), t);
        const bright = 1 - sky.night * 0.5;
        const leanBy = 0.14 * blizz + 0.04 * wx.gustHere;
        chunks.forEach((c) => {
          mounds.get(c)?.update(dtW, wx, puffs, windX, c.group.visible);
          if (c.group.visible) lean(c, leanBy);
        });
        // Falling snow: amount, flake mix and speed follow the weather.
        const k = Math.max(0.2, m.fall);
        flakes[0].points.geometry.setDrawRange(0, Math.round(3200 * Math.min(1, m.snow * dens) * (1 - m.big * 0.5)));
        flakes[1].points.geometry.setDrawRange(0, Math.round(700 * Math.min(1, m.snow * dens) * m.big));
        for (const f of flakes) {
          f.setBrightness(bright);
          f.update(dt * k, t, windX / k, cam);
        }
        spin.points.visible = shared.gust > 0.3;
        spin.points.geometry.setDrawRange(0, Math.round(700 * smoothstep(0.3, 0.8, shared.gust)));
        spin.setBrightness(bright);
        spin.update(dt, t, windX * 3.5, cam, windX * 0.3);
        // Gust fronts: streaks skim along just behind each front line in view.
        for (let i = 0; i < wx.gusts.length; i++) {
          const g = wx.gusts[i];
          if (!g.on || g.s < 0.3) continue;
          streakAcc += g.s * 70 * dt;
          for (; streakAcc >= 1; streakAcc--) {
            const z = cam.target.z + fxr.range(-cam.hz, cam.hz);
            const fx = wx.frontX(i, z);
            const x = fx - Math.pow(fxr.next(), 1.6) * 16;
            if (!cam.sees(x, z, 2)) continue;
            streaks.emit(x, fxr.range(0.05, 0.7), z, windX * fxr.range(1.4, 2.2) + 3, fxr.range(-0.3, 0.3), fxr.range(0.4, 1.0));
          }
        }
        streaks.update(dt, bright);
        puffs.update(dt, bright, windX);
        repaint();
      },
    };
  },
};

export default scene;
