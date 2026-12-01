// North Pole Village: an endless snowy village of elves, streamed in chunks.
// The lane network and squares are world-wide functions (region.ts), each
// chunk fills its own houses, stable, pond and trees; houses come from a
// generator with many independent choices (houses.ts) and the rest of the
// village furniture from landmarks.ts; the elves, reindeer and Santa live in
// the activity files (work.ts, animals.ts, play.ts), shared helpers in props.ts.
import * as THREE from 'three';
import { RNG, makeNoise2D, smoothstep } from '../../engine/rng';
import { PixelCamera, DayCycle, Drift, Lamps, LightKey, OFF } from '../../engine/kit';
import { Chunks, Chunk } from '../../engine/chunks';
import { World, Shared, type ActivityDef } from '../../engine/world';
import { installTerrain } from '../../engine/terrain';
import type { SceneDef } from '../../engine/scene';
import { makePlan, buildChunk, snowAt, HEART } from './region';
import { Aurora } from './props';
import { WORK } from './work';
import { ANIMALS } from './animals';
import { PLAY } from './play';

// When an activity finishes, it gives back the ground it reserved, so the next
// sleigh or shopper can use the same yard or stall. (The engine keeps every
// activity's reserved circle as an obstacle; this wrapper lifts it on `done`.)
const POOL: ActivityDef[] = [...WORK, ...ANIMALS, ...PLAY].map((d): ActivityDef => ({
  ...d,
  spawn(w, x, z, rng, home) {
    const act = d.spawn(w, x, z, rng, home);
    const update = act.update.bind(act);
    let freed = false;
    act.update = (dt, t) => {
      update(dt, t);
      if (act.done && !freed) {
        freed = true;
        const i = w.obstacles.indexOf(home);
        if (i >= 0) w.obstacles.splice(i, 1);
      }
    };
    return act;
  },
}));

// A polar day: the sun never climbs high, so light stays pink and shadows
// long. Then a long blue twilight with the sun gone (OFF) before the moon
// takes over, a deep night, and another slow blue dawn.
const DAY = { el: 26, az: -72, sun: [0.66, 0.52, 0.48] as [number, number, number], amb: [0.42, 0.44, 0.7] as [number, number, number], night: 0 };
const KEYS: LightKey[] = [
  { t: 0.0, ...DAY },
  { t: 0.14, el: 28, az: -88, sun: [0.7, 0.58, 0.52], amb: [0.44, 0.46, 0.72], night: 0 },
  { t: 0.28, el: 16, az: -112, sun: [0.74, 0.42, 0.44], amb: [0.4, 0.34, 0.62], night: 0.05 },
  { t: 0.35, el: 9, az: -120, sun: [0.42, 0.2, 0.34], amb: [0.26, 0.24, 0.54], night: 0.3 },
  { t: 0.39, el: 6, az: -122, sun: OFF, amb: [0.17, 0.19, 0.46], night: 0.6 }, // blue hour
  { t: 0.46, el: 5, az: -124, sun: OFF, amb: [0.12, 0.14, 0.38], night: 0.85 },
  { t: 0.48, el: 40, az: -140, sun: OFF, amb: [0.09, 0.1, 0.3], night: 0.95 },
  { t: 0.53, el: 42, az: -145, sun: [0.1, 0.13, 0.27], amb: [0.06, 0.08, 0.24], night: 1 },
  { t: 0.74, el: 38, az: -175, sun: [0.1, 0.13, 0.27], amb: [0.06, 0.08, 0.24], night: 1 },
  { t: 0.79, el: 36, az: -180, sun: OFF, amb: [0.1, 0.11, 0.32], night: 0.9 },
  { t: 0.81, el: 5, az: -62, sun: OFF, amb: [0.15, 0.17, 0.44], night: 0.7 },
  { t: 0.89, el: 6, az: -62, sun: OFF, amb: [0.2, 0.21, 0.5], night: 0.45 }, // blue dawn
  { t: 0.94, el: 14, az: -64, sun: [0.66, 0.42, 0.46], amb: [0.36, 0.34, 0.62], night: 0.12 },
  { t: 1.0, ...DAY },
];

const scene: SceneDef = {
  title: 'North Pole Village',
  mood: { scale: 'lydian', roots: [50, 52, 53, 55], bpm: [70, 82], lead: 'celesta', bed: 'village', density: 0.45, padCutoff: 1400 },
  create(seed, opts) {
    const rng = new RNG(seed);
    installTerrain(seed, rng.range(0.5, 1.8), rng.range(40, 70)); // gentle slopes; everything follows them in the shaders
    const noise = makeNoise2D(rng.fork());
    const three = new THREE.Scene();
    three.background = new THREE.Color(0x141a30);
    const cam = new PixelCamera(58);
    cam.resize(opts.lowW, opts.lowH);
    cam.lookAt(HEART.x, HEART.z); // open on Santa's square
    const shared = new Shared();
    const world = new World(three, cam, rng, noise, null, undefined, shared);
    const sky = new DayCycle(three, KEYS, 110);
    const lamps = new Lamps(three, 7);
    const plan = makePlan(seed, noise);
    const chunks = new Chunks({ parent: three, cam, shared, seed, noise, lamps, pool: POOL, build: (c: Chunk) => buildChunk(c, { plan, noise }) });

    // ---- Weather -------------------------------------------------------------------------
    const heavy = rng.range(0.3, 1.1); // light flurries; some seeds nearly still
    const flakes = [
      new Drift(three, rng.fork(), { count: Math.round(1100 * heavy), size: 1, colors: [0xffffff], yMax: 26, fall: [1.4, 2.8], sway: 0.9 }),
      new Drift(three, rng.fork(), { count: Math.round(180 * heavy), size: 2, colors: [0xffffff, 0xf4f0ff], yMax: 26, fall: [1.6, 3.2], sway: 0.9 }),
    ];
    // Spindrift: snow skimming the ground, fading in as the wind picks up.
    const spin = new Drift(three, rng.fork(), { count: 600, size: 1, colors: [0xf4f6ff, 0xe0e6ff], yMax: 0.6, fall: [0.05, 0.2], sway: 0.2 });
    const spinMat = spin.points.material as THREE.PointsMaterial;
    spinMat.transparent = true;
    const aurora = new Aurora(three, rng.fork(), rng.range(0.6, 1.2));
    let windX = 1;
    let windShift = 0; // how far (texels) the drift pattern has blown so far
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
        const p = opts.time ?? (t / (opts.cycle ?? 420)) % 1; // the app drives the clock
        sky.apply(p);
        sky.follow(cam.target);
        shared.night = sky.night;
        lamps.update(sky.night, t, cam.target);
        // Wind: long calm spells with the odd gentle gust (village air is still).
        shared.gust = smoothstep(0.35, 0.85, noise(t * 0.05, 3.3)) * 0.7 + noise(t * 0.4, 9.1) * 0.15;
        windX = 0.5 + shared.gust * 5;
        windShift += windX * dt * 0.12; // slow: neighbouring chunks are repainted a few seconds apart
        chunks.update(dt, t);
        for (const f of flakes) {
          f.setBrightness(1 - sky.night * 0.5);
          f.update(dt, t, windX, cam);
        }
        spinMat.opacity = smoothstep(0.25, 0.6, shared.gust);
        spin.points.visible = spinMat.opacity > 0.02;
        spin.setBrightness(1 - sky.night * 0.5);
        spin.update(dt, t, windX * 3.5, cam, windX * 0.3);
        aurora.update(t, sky.night, cam);

        // The wind slowly moves the drifts: every 0.25 s one band of one chunk's
        // snow is repainted from the drift pattern at its new, blown position.
        // Paths and ponds (other surface kinds) keep their paint.
        reshadeAt += dt;
        if (reshadeAt > 0.25) {
          reshadeAt = 0;
          if (!order.length) chunks.forEach((c) => order.push(c));
          const c = order[0];
          if (c) {
            const g = c.ground;
            g.reshade(reshadeRow, reshadeRow + 48, (x, z, kind) => (kind === 0 ? snowAt(noise, x * g.tpu, z * g.tpu, windShift) : null));
            reshadeRow += 48;
            if (reshadeRow >= g.th) {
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
