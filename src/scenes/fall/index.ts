// Autumn Park: an endless park in late October. Gravel paths wander through
// groves of maples, oaks, birches and pines; ponds, benches, lamp posts, the
// odd gazebo or swing set. The world streams in chunks (engine/chunks.ts);
// layout.ts fills one chunk. Characters live in life.ts (grown-ups, animals)
// and play.ts (kids).
import * as THREE from 'three';
import { RNG, makeNoise2D, smoothstep, lerp } from '../../engine/rng';
import { PixelCamera, DayCycle, Lamps, LightKey, OFF } from '../../engine/kit';
import { Chunks, Chunk } from '../../engine/chunks';
import { trace } from '../../engine/touch';
import { installTerrain } from '../../engine/terrain';
import { World, Shared } from '../../engine/world';
import type { SceneDef, Touch } from '../../engine/scene';
import { Park, LANE, plotOf } from './park';
import { Env, buildChunk } from './layout';
import { Leaves, Drizzle, GroundAt } from './weather';
import { LIFE } from './life';
import { PLAY } from './play';
import { MORE } from './more';

// Golden afternoon, a long red sunset, a cool blue night under the moon, a
// pale hazy morning, a bright midday. Same timeline as the other scenes.
// The sun stays low and to the upper left, so shadows are long and fall
// toward the viewer where you can see them.
const KEYS: LightKey[] = [
  { t: 0.0, el: 24, az: -125, sun: [0.66, 0.46, 0.22], amb: [0.3, 0.27, 0.4], night: 0 },
  { t: 0.18, el: 10, az: -104, sun: [0.74, 0.32, 0.12], amb: [0.3, 0.2, 0.34], night: 0.15 },
  { t: 0.25, el: 7, az: -98, sun: OFF, amb: [0.15, 0.12, 0.28], night: 0.8 },
  { t: 0.27, el: 45, az: -115, sun: OFF, amb: [0.08, 0.09, 0.21], night: 1 },
  { t: 0.33, el: 46, az: -120, sun: [0.09, 0.12, 0.24], amb: [0.06, 0.08, 0.19], night: 1 },
  { t: 0.5, el: 42, az: -160, sun: [0.09, 0.12, 0.24], amb: [0.06, 0.08, 0.19], night: 1 },
  { t: 0.55, el: 40, az: -165, sun: OFF, amb: [0.11, 0.11, 0.24], night: 0.8 },
  { t: 0.57, el: 9, az: -262, sun: OFF, amb: [0.2, 0.18, 0.3], night: 0.6 },
  { t: 0.63, el: 14, az: -252, sun: [0.52, 0.38, 0.3], amb: [0.36, 0.32, 0.4], night: 0.1 },
  { t: 0.82, el: 52, az: -190, sun: [0.64, 0.57, 0.44], amb: [0.36, 0.36, 0.44], night: 0 },
  { t: 1.0, el: 24, az: -125, sun: [0.66, 0.46, 0.22], amb: [0.3, 0.27, 0.4], night: 0 },
];

// Haze through the day: [time, amount 0..1, colour]. Thick and pale in the
// morning, golden at sunset, a little blue mist at night.
const HAZE: [number, number, number][] = [
  [0.0, 0.2, 0xe8c890],
  [0.18, 0.45, 0xd88a5a],
  [0.27, 0.3, 0x1a2038],
  [0.55, 0.3, 0x1a2038],
  [0.62, 0.9, 0xc8c4c8],
  [0.72, 0.65, 0xd8d4cc],
  [0.82, 0.1, 0xd8d8d0],
  [1.0, 0.2, 0xe8c890],
];

const scene: SceneDef = {
  title: 'Autumn Park',
  uses: { flora: true },
  mood: { scale: 'mixolydian', roots: [50, 52, 53, 55], bpm: [64, 74], lead: 'kalimba', bed: 'breeze', density: 0.42, padCutoff: 1000 },
  create(seed, opts) {
    const rng = new RNG(seed);
    // Gentle hills (a park, not a mountain): bends every vertex in the shaders.
    installTerrain(seed, rng.range(0.4, 1.8), rng.range(36, 64));
    const noise = makeNoise2D(rng.fork());
    const three = new THREE.Scene();
    three.background = new THREE.Color(0x202430);
    // Depth haze. Fog is created once (adding it later would recompile every
    // material); only its distances and colour change through the day. The
    // camera is tilted, so "farther" means further up the screen.
    const fog = new THREE.Fog(0xe8c890, 400, 500);
    three.fog = fog;
    const cam = new PixelCamera(58);
    cam.resize(opts.lowW, opts.lowH);
    const shared = new Shared();
    const world = new World(three, cam, rng, noise, null, undefined, shared);
    const sky = new DayCycle(three, KEYS, 110);
    const lamps = new Lamps(three, 6);

    // The park as a whole: where the path lanes run (the view starts near
    // one), whether it drizzles, and how far into autumn we are.
    const park = new Park(noise, rng.range(-10, 10) + (rng.chance(0.25) ? LANE / 2 : 0));
    park.rain = rng.chance(0.15);
    const season = rng.next();
    const env: Env = { park, seed, noise, season, fall: lerp(0.8, 1.25, season), flora: opts.flora ?? 0.5 };
    const grassOf = new WeakMap<Chunk, (x: number, z: number) => [number, number, number]>();
    const pool = [...LIFE, ...PLAY, ...MORE];
    const chunks = new Chunks({ parent: three, cam, shared, seed, noise, lamps, pool, build: (c) => grassOf.set(c, buildChunk(env, c).grass) });

    // Leaves in the air land in whichever chunk's ground lies under them.
    const groundAt: GroundAt = (x, z) => {
      const c = chunks.at(x, z);
      const grass = c && grassOf.get(c);
      return c && grass ? { ground: c.ground, grass } : null;
    };
    const leaves = new Leaves(three, rng.fork(), groundAt, cam, lerp(0.6, 1.4, rng.next()));
    park.leaves = leaves;
    const drizzle = park.rain ? new Drizzle(three, rng.fork()) : null;
    const hazeA = new THREE.Color();
    const hazeB = new THREE.Color();
    let treesAt = 0;

    return {
      scene: three,
      camera: cam.camera,
      view: cam,
      world,
      resize: (w, h) => cam.resize(w, h),
      // The viewer can trace lines in the ground (draw mode); they heal like footprints.
      touch: (() => {
        const draw = trace((x, z, amt, r) => chunks.at(x, z)?.ground.stamp(x, z, amt, r, true), { depth: 1.2, onStep: (x, z) => world.sound('leaf', x, z) });
        return (t: Touch) => (t.phase === 'tap' ? world.sound('leaf', t.x, t.z) : draw(t));
      })(),
      update(dt, t) {
        const p = opts.time ?? 0; // the app drives the clock
        sky.apply(p);
        sky.follow(cam.target);
        shared.night = sky.night;
        lamps.update(sky.night, t, cam.target);
        // Haze: blend the two keys around p.
        let i = 0;
        while (i < HAZE.length - 2 && p >= HAZE[i + 1][0]) i++;
        const f = smoothstep(HAZE[i][0], HAZE[i + 1][0], p);
        const amt = Math.min(1, lerp(HAZE[i][1], HAZE[i + 1][1], f) + (park.rain ? 0.3 : 0));
        fog.color.copy(hazeA.set(HAZE[i][2])).lerp(hazeB.set(HAZE[i + 1][2]), f);
        fog.near = lerp(400, 118, amt);
        fog.far = lerp(520, 215, amt);
        // Wind: slow noise gives calm spells and the occasional gust.
        shared.gust = smoothstep(0.3, 0.8, noise(t * 0.06, 3.3)) * 0.85 + noise(t * 0.5, 9.1) * 0.15;
        park.flip();
        chunks.update(dt, t);
        // Every half second, note which trees are near the view (leaves drop from them).
        if ((treesAt -= dt) <= 0) {
          treesAt = 0.5;
          leaves.trees.length = 0;
          chunks.forEach((c) => {
            if (cam.sees(c.x, c.z, c.size)) for (const tr of plotOf(c.world).trees) if (cam.sees(tr.x, tr.z, 8)) leaves.trees.push(tr);
          });
        }
        const windX = 0.4 + shared.gust * 4;
        leaves.update(dt, t, windX, shared.gust, sky.night);
        drizzle?.update(dt, t, windX, cam, sky.night);
      },
    };
  },
};

export default scene;
