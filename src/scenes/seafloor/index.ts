// Shallow Reef: the sandy bottom of a warm, shallow sea seen from above. An
// endless seabed streamed in chunks (engine/chunks.ts); each chunk rolls its
// own reef, kelp, meadows, rocks and creatures (seabed.ts, the activity files).
//
// What makes it read as *underwater* lives mostly in water.ts: caustics that
// dance over everything, plants bending with a slowly turning current, and a
// haze towards the water colour. Here: the light through the day, the current,
// drifting plankton, and the big slow shadows of things passing overhead.
import * as THREE from 'three';
import { RNG, makeNoise2D, smoothstep, clamp } from '../../engine/rng';
import { PixelCamera, DayCycle, Drift, Lamps, LightKey, OFF } from '../../engine/kit';
import { Chunks, Chunk } from '../../engine/chunks';
import { trace } from '../../engine/touch';
import { World, Shared } from '../../engine/world';
import type { SceneDef, Touch } from '../../engine/scene';
import { WATER, soak } from './water';
import { initSea, Parts } from './fx';
import { buildSeabed } from './seabed';
import { installTerrain } from '../../engine/terrain';
import { POOL } from './creatures';

// Light through the water. The "sun" carries the caustics (they multiply direct
// light), so its colour is the caustic colour: teal by day, gold at dawn and
// dusk, a faint blue moon at night. Ambient is the diffuse glow of the water.
const DAY = { sun: [0.47, 0.6, 0.58] as [number, number, number], amb: [0.07, 0.2, 0.27] as [number, number, number] };
const KEYS: LightKey[] = [
  { t: 0.0, el: 72, az: -150, ...DAY, night: 0 },
  { t: 0.13, el: 52, az: -125, sun: [0.5, 0.56, 0.5], amb: [0.07, 0.18, 0.26], night: 0 },
  { t: 0.2, el: 34, az: -110, sun: [0.42, 0.28, 0.12], amb: [0.05, 0.1, 0.22], night: 0.15 },
  { t: 0.26, el: 28, az: -100, sun: OFF, amb: [0.03, 0.04, 0.12], night: 0.8 },
  { t: 0.29, el: 62, az: -160, sun: OFF, amb: [0.012, 0.02, 0.07], night: 1 },
  { t: 0.33, el: 64, az: -165, sun: [0.025, 0.04, 0.1], amb: [0.012, 0.02, 0.07], night: 1 },
  { t: 0.5, el: 60, az: -190, sun: [0.025, 0.04, 0.1], amb: [0.012, 0.02, 0.07], night: 1 },
  { t: 0.55, el: 58, az: -195, sun: OFF, amb: [0.015, 0.025, 0.08], night: 0.9 },
  { t: 0.57, el: 30, az: -250, sun: OFF, amb: [0.03, 0.05, 0.13], night: 0.7 },
  { t: 0.63, el: 34, az: -250, sun: [0.4, 0.27, 0.14], amb: [0.05, 0.1, 0.22], night: 0.15 },
  { t: 0.76, el: 72, az: -200, ...DAY, night: 0 },
  { t: 1.0, el: 72, az: -150, ...DAY, night: 0 },
];

const WATER_DAY = new THREE.Color(0x1f7896);
const WATER_NIGHT = new THREE.Color(0x0a0e2e);

// ---- Shadows from above ------------------------------------------------------------------
// A whale, a boat, a manta or a cloud of big fish crossing high overhead. Only
// the shadow should show, so the mesh never writes colour or depth: invisible
// to the camera, but still drawn into the shadow map.
const GHOST = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

function overheadShape(kind: string, rng: RNG): THREE.Group {
  const g = new THREE.Group();
  const p = new Parts();
  const S = (x: number, y: number, z: number, sx: number, sz: number) => p.add(BLOB, 0, x, y, z, 0, 0, 0, sx, 0.6, sz);
  if (kind === 'whale') {
    const L = rng.range(14, 20);
    S(0, 0, 0, L * 0.16, L * 0.5);
    S(0, 0, -L * 0.42, L * 0.07, L * 0.14);
    for (const s of [-1, 1]) {
      p.add(BLOB, 0, s * L * 0.2, 0, L * 0.12, 0, s * 0.6, 0, L * 0.14, 0.4, L * 0.04); // pectoral fins
      p.add(BLOB, 0, s * L * 0.09, 0, -L * 0.56, 0, -s * 0.5, 0, L * 0.1, 0.4, L * 0.035); // flukes
    }
  } else if (kind === 'boat') {
    const L = rng.range(8, 12);
    p.add(UNIT, 0, 0, 0, 0, 0, 0, 0, L * 0.3, 0.5, L);
    p.add(BLOB, 0, 0, 0, L * 0.5, 0, 0, 0, L * 0.15, 0.5, L * 0.12); // the bow
    for (const s of [-1, 1]) p.add(UNIT, 0, s * L * 0.3, 0, 0, 0, s * 0.3, 0, L * 0.4, 0.1, 0.15); // oars
  } else if (kind === 'manta') {
    const W = rng.range(8, 12);
    for (const s of [-1, 1]) p.add(BLOB, 0, s * W * 0.25, 0, 0, 0, s * 0.5, 0, W * 0.32, 0.5, W * 0.18);
    S(0, 0, 0, W * 0.12, W * 0.22);
    p.add(UNIT, 0, 0, 0, -W * 0.45, 0, 0, 0, 0.15, 0.2, W * 0.5);
  } else {
    for (let i = 0; i < 70; i++) S(rng.range(-6, 6), rng.range(-1, 1), rng.range(-9, 9), 0.22, 0.7);
  }
  const m = new THREE.Mesh(p.build()!, GHOST);
  m.castShadow = true;
  m.frustumCulled = false;
  g.add(m);
  return g;
}
const BLOB = new THREE.IcosahedronGeometry(1, 1);
const UNIT = new THREE.BoxGeometry(1, 1, 1);

const scene: SceneDef = {
  title: 'Shallow Reef',
  uses: { flora: true },
  mood: { scale: 'dorian', roots: [50, 52, 53, 55], bpm: [56, 66], lead: 'kalimba', bed: 'underwater', padCutoff: 900, density: 0.35 },
  create(seed, opts) {
    // Gentle dunes: the engine bends every vertex by a world-space height in the
    // shaders, so we keep placing things at y = 0 and they ride the sand.
    const dunes = installTerrain(seed, 1.2, 34);
    const rng = new RNG(seed);
    const noise = makeNoise2D(rng.fork());
    const three = new THREE.Scene();
    three.background = WATER_NIGHT.clone();
    const cam = new PixelCamera(64);
    cam.resize(opts.lowW, opts.lowH);
    const shared = new Shared();
    const world = new World(three, cam, rng, noise, null, undefined, shared);
    const sky = new DayCycle(three, KEYS, 110);
    const lamps = new Lamps(three, 4);
    const sea = initSea(world);
    const height = sea.height; // y offsets above the sand (0): the terrain shader adds the dunes

    // ---- One chunk: seabed, then life ------------------------------------------------
    function build(c: Chunk) {
      sea.register(c);
      buildSeabed(c, noise, height, dunes, opts.flora ?? 0.5);
      c.populate(); // the director decides how many, from the viewer's 'people' setting
      c.ground.freeze(); // after populate: activities may paint holes and burrows
      soak(c.group); // engine-built meshes (boxes, figures) get the water material too
    }
    const chunks = new Chunks({ parent: three, cam, shared, seed, noise, lamps, build, pool: POOL });

    // ---- Things drifting in the water ---------------------------------------------------
    // Marine snow by day; at night the same water is full of glowing plankton.
    const snow = new Drift(three, rng.fork(), { count: 420, size: 1, colors: [0xd8f0e8, 0xb8e0d8, 0xe8f4e0], yMax: 12, fall: [0.05, 0.3], sway: 0.3 });
    const glow = new Drift(three, rng.fork(), { count: 260, size: 1, colors: [0x60fff0, 0x80c8ff, 0x90ffb0], yMax: 8, fall: [0.02, 0.15], sway: 0.5 });

    // ---- The current: a slowly turning direction and a strength that ebbs and flows ----
    const cur = sea.current;
    // Ripples run across one seeded direction; the current only drifts them along it.
    const ra = rng.range(0, Math.PI);
    WATER.uRipDir.value.set(Math.cos(ra), Math.sin(ra));
    const curBase = rng.range(0, 6.28);

    // ---- Overhead shadows ---------------------------------------------------------------
    const kinds = ['whale', 'boat', 'manta', 'school', 'whale'];
    let soakClock = 0;
    const over = { g: null as THREE.Group | null, wait: rng.range(5, 12), x: 0, z: 0, dx: 0, dz: 0, speed: 0, life: 0, kind: '' };

    return {
      scene: three,
      camera: cam.camera,
      view: cam,
      world,
      resize: (w, h) => cam.resize(w, h),
      // The viewer can trace lines in the ground (draw mode); they heal like footprints.
      touch: (() => {
        const draw = trace((x, z, amt, r) => chunks.at(x, z)?.ground.stamp(x, z, amt, r, true), { depth: 1.2, onStep: (x, z) => world.sound('bubble', x, z) });
        return (t: Touch) => (t.phase === 'tap' ? world.sound('bubble', t.x, t.z) : draw(t));
      })(),
      update(dt, t) {
        const p = opts.time !== undefined ? opts.time : (t / (opts.cycle ?? 360)) % 1;
        sky.apply(p);
        sky.follow(cam.target);
        shared.night = sky.night;
        lamps.update(sky.night, t, cam.target);

        // Current: strength from slow noise (calm spells and surges), direction wanders.
        shared.gust = smoothstep(0.25, 0.8, noise(t * 0.05, 3.3)) * 0.8 + noise(t * 0.4, 9.1) * 0.2;
        const a = curBase + (noise(t * 0.01, 7.7) - 0.5) * 3;
        const s = 0.15 + shared.gust * 0.35;
        cur.set(Math.cos(a) * s, Math.sin(a) * s);

        // Water uniforms, shared by every material.
        WATER.uTime.value = t;
        WATER.uCur.value.copy(cur);
        WATER.uSway.value = shared.gust;
        WATER.uRipPhase.value += dt * (0.08 + shared.gust * 0.3) * 2;
        const c = sky.sun.color;
        WATER.uShaft.value = clamp(((c.r - c.b) / (c.r + 0.01)) * 2.2, 0, 1);
        WATER.uWater.value.copy(WATER_DAY).lerp(WATER_NIGHT, sky.night);
        WATER.uHaze.value = 0.1 + sky.night * 0.04;
        (three.background as THREE.Color).copy(WATER.uWater.value);
        sea.sand.setRGB(0.55, 0.62, 0.55).multiplyScalar(1 - sky.night * 0.75);

        chunks.update(dt, t);
        // Creatures the director brings in later get the water material too.
        soakClock += dt;
        if (soakClock > 0.5) {
          soakClock = 0;
          chunks.forEach((c) => soak(c.world.scene));
        }
        sea.update(dt, t, sky.night);
        snow.setBrightness(0.85 - sky.night * 0.6);
        snow.update(dt, t, cur.x * 4, cam, cur.y * 4);
        glow.setBrightness(0.05 + sky.night * 0.95);
        glow.update(dt, t, cur.x * 3, cam, cur.y * 3);

        // Something passes overhead every minute or two.
        if (!over.g) {
          over.wait -= dt;
          if (over.wait <= 0) {
            over.kind = rng.pick(kinds);
            over.g = overheadShape(over.kind, rng);
            const h = rng.range(0, 6.28);
            over.dx = Math.cos(h);
            over.dz = Math.sin(h);
            const back = Math.max(cam.hx, cam.hz) + 22;
            over.x = cam.target.x - over.dx * back + rng.range(-8, 8);
            over.z = cam.target.z - over.dz * back + rng.range(-8, 8);
            over.speed = over.kind === 'boat' ? rng.range(3, 4.5) : rng.range(1.8, 3);
            over.life = (back * 2) / over.speed;
            over.g.rotation.y = Math.atan2(over.dx, over.dz);
            three.add(over.g);
          }
        } else {
          over.x += over.dx * over.speed * dt;
          over.z += over.dz * over.speed * dt;
          // The thing is high above; its shadow lands (x, z) when it sits up the light's ray, so the
          // shadow crosses the view along the path and enters/leaves off screen at any sun height.
          const sp = sky.sun.position;
          const st = sky.sun.target.position;
          const ray = 30 / Math.max((sp.y - st.y) / 160, 0.3) / 160; // 30 up the ray, per unit of its horizontal run
          over.g.position.set(over.x + (sp.x - st.x) * ray, 30, over.z + (sp.z - st.z) * ray);
          // A gentle swimming wiggle (the boat just rocks).
          over.g.rotation.z = Math.sin(t * (over.kind === 'boat' ? 0.8 : 0.5)) * 0.08;
          over.life -= dt;
          if (over.life <= 0) {
            three.remove(over.g);
            (over.g.children[0] as THREE.Mesh).geometry.dispose();
            over.g = null;
            over.wait = rng.range(40, 110);
          }
        }
      },
    };
  },
};

export default scene;
