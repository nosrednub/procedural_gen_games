// Santa's Workshop: one cosy timber room seen from above, laid out fresh from
// the seed, where elves make, paint, test and wrap toys at calm stations, and
// Santa and Mrs. Claus look in. bay.ts builds the room (one chunk, the camera
// kept inside it), the stations live in make.ts, test.ts, pack.ts, life.ts and
// mrs.ts, wall and corner pieces in fixtures.ts, shared helpers in shop.ts.
//
// Lighting an interior seen from above: the roof is invisible but casts shadows
// (bay.ts), so daylight only reaches the floor through the windows and
// skylights, drawing bright patches crossed by glazing-bar and rafter shadows.
// The rest of the room lives on warm ambient light, lamps and the fire.
import * as THREE from 'three';
import { RNG, makeNoise2D } from '../../engine/rng';
import { PixelCamera, DayCycle, Drift, Lamps, LightKey, OFF } from '../../engine/kit';
import { Chunks } from '../../engine/chunks';
import { World, Shared } from '../../engine/world';
import type { SceneDef } from '../../engine/scene';
import { buildRoom, ROOM, CHUNK } from './bay';
import { Shop } from './shop';
import { MAKE } from './make';
import { TEST } from './test';
import { PACK } from './pack';
import { LIFE } from './life';
import { MRS } from './mrs';
import { MORE } from './more';
import { FLOW } from './flow';

const POOL = [...MAKE, ...TEST, ...PACK, ...LIFE, ...MRS, ...MORE, ...FLOW];

// The sun always comes from behind the far walls (azimuth 145-215, so -z):
// morning light slants in from the right, evening from the left. `amb` is the
// warm indoor fill; at night the lamps and fires carry the room.
const KEYS: LightKey[] = [
  { t: 0.0, el: 24, az: 148, sun: [0.85, 0.62, 0.38], amb: [0.38, 0.28, 0.23], night: 0.2 },
  { t: 0.12, el: 32, az: 162, sun: [0.95, 0.82, 0.6], amb: [0.44, 0.36, 0.28], night: 0 },
  { t: 0.3, el: 38, az: 182, sun: [1.0, 0.9, 0.72], amb: [0.47, 0.40, 0.32], night: 0 },
  { t: 0.46, el: 30, az: 202, sun: [0.95, 0.7, 0.42], amb: [0.42, 0.32, 0.25], night: 0.05 },
  { t: 0.55, el: 22, az: 214, sun: [0.7, 0.36, 0.2], amb: [0.32, 0.23, 0.21], night: 0.35 },
  { t: 0.6, el: 20, az: 216, sun: OFF, amb: [0.13, 0.1, 0.09], night: 0.85 },
  { t: 0.63, el: 40, az: 160, sun: OFF, amb: [0.1, 0.075, 0.07], night: 1 },
  { t: 0.68, el: 42, az: 165, sun: [0.1, 0.13, 0.24], amb: [0.1, 0.075, 0.07], night: 1 },
  { t: 0.86, el: 40, az: 195, sun: [0.1, 0.13, 0.24], amb: [0.1, 0.075, 0.07], night: 1 },
  { t: 0.9, el: 38, az: 198, sun: OFF, amb: [0.11, 0.085, 0.08], night: 0.9 },
  { t: 0.93, el: 20, az: 146, sun: OFF, amb: [0.18, 0.14, 0.12], night: 0.6 },
  { t: 0.97, el: 22, az: 147, sun: [0.6, 0.4, 0.3], amb: [0.32, 0.25, 0.21], night: 0.35 },
  { t: 1.0, el: 24, az: 148, sun: [0.85, 0.62, 0.38], amb: [0.38, 0.28, 0.23], night: 0.2 },
];

const scene: SceneDef = {
  title: "Santa's Workshop",
  mood: { scale: 'major', roots: [48, 50, 53, 55], bpm: [72, 86], lead: 'marimba', bed: 'hearth', density: 0.55, padCutoff: 1400, style: 'groove' },
  create(seed, opts) {
    const rng = new RNG(seed);
    const noise = makeNoise2D(rng.fork());
    const three = new THREE.Scene();
    three.background = new THREE.Color(0x1c1a26);
    // A steeper camera than outdoors: we look down into the room, and the back
    // wall's face is foreshortened to a band along the top.
    const cam = new PixelCamera(64);
    const shared = new Shared();
    const world = new World(three, cam, rng, noise, null, undefined, shared);
    const sky = new DayCycle(three, KEYS, 60); // follow() fits it to the view each frame
    const lamps = new Lamps(three, 6);
    const shop = new Shop(shared);

    // The camera stays in the room: it can't pan past the walls or zoom out past
    // the whole room, and starts there, the whole room filling the screen.
    cam.bounds = { x0: ROOM.x0 - 2, z0: 0.5, x1: ROOM.x1 + 2, z1: ROOM.near + 1.5 };
    cam.resize(opts.lowW, opts.lowH);
    cam.setZoom(cam.minPpu);
    cam.lookAt((ROOM.x0 + ROOM.x1) / 2, (0.5 + ROOM.near + 1.5) / 2);
    const chunks = new Chunks({
      parent: three, cam, shared, seed, noise, lamps, pool: POOL,
      size: CHUNK, only: { x0: 0, z0: 0, x1: CHUNK, z1: CHUNK },
      build: (c) => buildRoom(c, shop, noise),
    });

    // Dust motes drifting in the air: a few warm specks, brighter in daylight.
    const motes = new Drift(three, rng.fork(), { count: 160, size: 1, colors: [0xfff0c8, 0xffe0a0], yMax: 9, fall: [0.05, 0.25], sway: 0.35 });

    return {
      scene: three,
      camera: cam.camera,
      view: cam,
      world,
      resize: (w, h) => cam.resize(w, h),
      update(dt, t) {
        const p = opts.time !== undefined ? opts.time : (t / (opts.cycle ?? 420)) % 1;
        sky.apply(p);
        // Fit the shadow box to the view: a caster and its shadow share light-space
        // x/y, so only the view's footprint (plus a margin) needs covering.
        sky.follow(cam.target, Math.max(cam.hx, cam.hz) + 10);
        shared.night = sky.night;
        // The hearths are the scene's "weather": the hearth bed in the music swells with them.
        shared.gust = 0.4 + 0.2 * noise(t * 0.1, 4.2);
        lamps.update(sky.night, t, cam.target);
        chunks.update(dt, t);
        motes.setBrightness(0.6 - sky.night * 0.35);
        motes.update(dt, t, 0.15, cam);
      },
    };
  },
};

export default scene;
