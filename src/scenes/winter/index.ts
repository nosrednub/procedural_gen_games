// Winter Clearing: a snowy forest clearing with a cabin, a frozen pond and a
// handful of seeded activities. Layout here; characters live in the activity
// files (core.ts, play.ts, life.ts).
import * as THREE from 'three';
import { RNG, makeNoise2D, smoothstep } from '../../engine/rng';
import { PixelCamera, DayCycle, Drift, Glows, Lamps, LightKey, OFF, box, mesh, lam, vcol } from '../../engine/kit';
import { Ground } from '../../engine/ground';
import { World, populate, Activity } from '../../engine/world';
import { bareTreeGeometry, coniferGeometry, rockGeometry } from '../../engine/flora';
import type { SceneDef } from '../../engine/scene';
import { CORE } from './core';
import { PLAY } from './play';
import { LIFE } from './life';

const W = 160;
const D = 80;
const SNOW = 0xeef2ff;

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

const scene: SceneDef = {
  title: 'Winter Clearing',
  mood: { scale: 'major', roots: [50, 52, 53, 55, 57], bpm: [66, 80], lead: 'bell', bed: 'wind' },
  create(seed, opts) {
    const rng = new RNG(seed);
    const noise = makeNoise2D(rng.fork());
    const three = new THREE.Scene();
    three.background = new THREE.Color(0x1a1c2c);
    const cam = new PixelCamera(58);
    cam.resize(opts.lowW, opts.lowH);
    const ground = new Ground(three, W, D);
    const world = new World(three, cam, rng, noise, ground);
    const sky = new DayCycle(three, KEYS);
    const glows = new Glows();
    const lamps = new Lamps(three);
    const snowMat = lam(SNOW);

    // ---- Layout: the cabin and pond swap sides by seed ---------------------------
    const flip = rng.chance(0.5) ? 1 : -1;
    const cabin = { x: flip * rng.range(-17, -11), z: rng.range(-10, -6) };
    const hasPond = rng.chance(0.85);
    const pond = { x: flip * rng.range(9, 15), z: rng.range(5, 9), rx: rng.range(7.5, 9.5), rz: rng.range(4.8, 6.2) };
    const wob = [rng.range(0, 6.28), rng.range(0, 6.28), rng.range(0, 6.28)];
    const pondR = (th: number) => 1 + 0.12 * Math.sin(2 * th + wob[0]) + 0.08 * Math.sin(3 * th + wob[1]) + 0.05 * Math.sin(5 * th + wob[2]);
    const pondPts = Array.from({ length: 48 }, (_, i) => {
      const th = (i / 48) * Math.PI * 2;
      return { x: pond.x + Math.cos(th) * pond.rx * pondR(th), z: pond.z + Math.sin(th) * pond.rz * pondR(th) };
    });
    world.block(cabin.x, cabin.z, 4.8, 3.8);
    world.places.door = { x: cabin.x, z: cabin.z + 3.4, rx: 0.6, rz: 0.6 };
    if (hasPond) {
      world.places.pond = { ...pond };
      world.block(pond.x, pond.z, pond.rx * 1.18, pond.rz * 1.18);
    }

    // ---- Ground: snow drifts painted from noise, the pond with canvas paths ----------
    ground.fillNoise(noise, rng.fork(), [236, 240, 252], { speck: 0.0012 });
    if (hasPond) {
      ground.styles[1] = { add: [60, 46, 30], decay: 0.007 }; // skate marks are pale scratches
      ground.markSurface(1, pondPts);
      const c = ground.ctx;
      const px = ground.tx(pond.x);
      const py = ground.ty(pond.z);
      c.save();
      ground.outline(pondPts);
      const grad = c.createRadialGradient(px, py, 4, px, py, pond.rx * 9.6);
      grad.addColorStop(0, '#b4cfe6');
      grad.addColorStop(1, '#8fb0d2');
      c.fillStyle = grad;
      c.fill();
      c.clip();
      c.strokeStyle = 'rgba(255,255,255,0.28)';
      for (let i = 0; i < 26; i++) {
        const x0 = px + rng.range(-1, 1) * pond.rx * 8;
        const y0 = py + rng.range(-1, 1) * pond.rz * 8;
        const a = rng.range(0, Math.PI);
        const len = rng.range(8, 40);
        c.beginPath();
        c.moveTo(x0, y0);
        c.lineTo(x0 + Math.cos(a) * len, y0 + Math.sin(a) * len * 0.6);
        c.stroke();
      }
      c.restore();
      ground.outline(pondPts);
      c.strokeStyle = 'rgba(246,249,255,0.9)';
      c.lineWidth = 3;
      c.stroke();
    }
    ground.freeze();

    // ---- Cabin -----------------------------------------------------------------
    const chimney = new THREE.Vector3(cabin.x + 1.8, 5.6, cabin.z - 0.6);
    {
      const g = new THREE.Group();
      g.position.set(cabin.x, 0, cabin.z);
      const cw = 7;
      const cd = 5;
      const wallH = 2.8;
      box(cw, wallH, cd, 0x7d4c3b, 0, 0, 0, g);
      // Roof: a triangle pushed along the cabin. Gable ends wood, slopes snow.
      const tri = new THREE.Shape();
      tri.moveTo(-cd / 2 - 0.7, 0);
      tri.lineTo(cd / 2 + 0.7, 0);
      tri.lineTo(0, 2.3);
      tri.closePath();
      const roofG = new THREE.ExtrudeGeometry(tri, { depth: cw + 1, bevelEnabled: false });
      roofG.translate(0, 0, -(cw + 1) / 2);
      roofG.rotateY(Math.PI / 2);
      mesh(roofG, [lam(0x6a4033), snowMat], 0, wallH, 0, g);
      box(0.8, 2.0, 0.8, 0x6b4044, 1.8, wallH + 0.6, -0.6, g);
      box(1.0, 0.2, 1.0, SNOW, 1.8, wallH + 2.6, -0.6, g);
      box(0.95, 1.8, 0.1, 0x3c2a2c, 0, 0, cd / 2 + 0.03, g);
      const win = glows.add(0xffc46a, 0.45);
      for (const wx of [-2.1, 2.1]) box(1.15, 1.0, 0.1, win, wx, 0.95, cd / 2 + 0.03, g).castShadow = false;
      const hues = [0xff5a4a, 0xffd24a, 0x5ad07a, 0x58a8ff];
      for (let i = 0; i < 12; i++) {
        const bulb = glows.add(hues[i % 4], 0.8, [rng.range(1.2, 2.6), rng.range(0, 6)]);
        box(0.16, 0.16, 0.16, bulb, -cw / 2 + 0.3 + (i * (cw - 0.6)) / 11, wallH - 0.13, cd / 2 + 0.75, g).castShadow = false;
      }
      three.add(g);
      lamps.add(cabin.x, 1.4, cabin.z + cd / 2 + 2.2, 11, 18);
    }

    // ---- Lamp posts, bench, decorated tree ---------------------------------------
    const post = (x: number, z: number) => {
      box(0.18, 3.5, 0.18, 0x2a2a3a, x, 0, z, three);
      box(0.42, 0.42, 0.42, glows.add(0xffcf7a, 0.4), x, 3.4, z, three).castShadow = false;
      box(0.6, 0.14, 0.6, SNOW, x, 3.82, z, three);
      lamps.add(x, 3.2, z + 0.4, 20, 24);
      world.block(x, z, 0.5);
    };
    post(cabin.x + flip * -5.4, cabin.z + 5.6);
    if (hasPond) {
      post(pond.x - pond.rx * 0.45, pond.z - pond.rz * 1.25 - 1.6);
      const g = new THREE.Group();
      const bx = pond.x + pond.rx * 0.3;
      const bz = pond.z - pond.rz * 1.25 - 1.6;
      g.position.set(bx, 0, bz);
      g.rotation.y = rng.range(-0.15, 0.15);
      box(2.2, 0.14, 0.7, 0x5a3a2c, 0, 0.55, 0, g);
      box(2.2, 0.6, 0.12, 0x5a3a2c, 0, 0.7, -0.34, g);
      box(0.14, 0.55, 0.6, 0x5a3a2c, -0.9, 0, 0, g);
      box(0.14, 0.55, 0.6, 0x5a3a2c, 0.9, 0, 0, g);
      box(2.0, 0.1, 0.5, SNOW, 0, 0.69, 0.05, g);
      three.add(g);
      world.block(bx, bz, 1.5, 1.0);
      world.places.bench = { x: bx, z: bz + 0.8, rx: 1, rz: 0.4 };
    }
    {
      const tx = cabin.x + flip * -9.5;
      const tz = cabin.z + 2.5;
      const h = 8.5;
      const { geometry, baseRadius } = coniferGeometry(rng.fork(), h);
      mesh(geometry, vcol, tx, 0, tz, three);
      const hues = [0xff4a3a, 0xffd23a, 0x4ad07a, 0x4aa8ff, 0xff7ad0];
      for (let i = 0; i < 26; i++) {
        const f = rng.range(0.06, 0.88);
        const r = baseRadius * (1 - f) * 0.86 + 0.18;
        const a = rng.range(-0.5, Math.PI + 0.5); // mostly the side facing us
        const m = box(0.19, 0.19, 0.19, glows.add(rng.pick(hues), 0.85, [rng.range(1, 3), rng.range(0, 6)]), tx + Math.cos(a) * r, 1.3 + f * (h - 1.6), tz + Math.sin(a) * r, three);
        m.castShadow = false;
      }
      box(0.4, 0.4, 0.4, glows.add(0xfff0a0, 0.9), tx, h + 0.25, tz, three).rotation.y = Math.PI / 4;
      lamps.add(tx, 3.5, tz + 3, 7, 14);
      world.block(tx, tz, 2.2);
      world.places.tree = { x: tx, z: tz, rx: 2.2, rz: 2.2 };
    }

    // ---- Scatter trees, rocks and drifts -------------------------------------------
    // Rejection sampling: throw a dart, keep it if nothing is too close. Odds rise
    // away from the centre, which leaves a natural clearing.
    const placed: { x: number; z: number; r: number }[] = [];
    const scatter = (count: number, spacing: number, centreOdds: number, make: (x: number, z: number) => number) => {
      for (let tries = 0, made = 0; tries < count * 40 && made < count; tries++) {
        const x = rng.range(-W / 2 + 3, W / 2 - 3);
        const z = rng.range(-D / 2 + 3, D / 2 - 3);
        if (rng.next() > centreOdds + (1 - centreOdds) * smoothstep(0.3, 0.9, Math.hypot(x / 34, z / 20))) continue;
        if (!world.isFree(x, z, spacing * 0.5) || placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + spacing)) continue;
        const r = make(x, z);
        placed.push({ x, z, r: spacing });
        if (r > 0) world.block(x, z, r);
        made++;
      }
    };
    const density = rng.range(0.7, 1.3);
    scatter(34 * density, 2.6, 0.1, (x, z) => {
      mesh(bareTreeGeometry(rng.fork(), rng.range(7, 11.5)), 0x4b3640, x, 0, z, three).rotation.y = rng.range(0, 6.28);
      return 0.7;
    });
    scatter(46 * density, 1.8, 0.08, (x, z) => {
      const { geometry, baseRadius } = coniferGeometry(rng.fork(), rng.range(3.6, 7.5));
      mesh(geometry, vcol, x, 0, z, three);
      return baseRadius * 0.8;
    });
    scatter(40, 1.2, 0.3, (x, z) => {
      const r = rng.range(0.6, 1.5);
      mesh(rockGeometry(rng.fork(), noise, r), vcol, x, 0, z, three).rotation.y = rng.range(0, 6.28);
      return r * 1.1;
    });
    scatter(36, 1.0, 0.5, (x, z) => {
      mesh(rockGeometry(rng.fork(), noise, rng.range(1, 2.2), true), vcol, x, 0, z, three).rotation.y = rng.range(0, 6.28);
      return 0;
    });

    // ---- Weather and smoke ------------------------------------------------------------
    const heavy = rng.range(0.4, 1.4); // some seeds are a flurry, some a near-calm
    const flakes = [
      new Drift(three, rng.fork(), { count: Math.round(1500 * heavy), size: 1, colors: [0xffffff], yMax: 26, fall: [1.8, 3.6], sway: 0.8 }),
      new Drift(three, rng.fork(), { count: Math.round(260 * heavy), size: 2, colors: [0xffffff], yMax: 26, fall: [2.2, 4.5], sway: 0.8 }),
    ];
    // Chimney smoke: puffs rise, drift downwind and fade (transparent points).
    const SMOKE = 26;
    const smokePos = new Float32Array(SMOKE * 3);
    const smokeCol = new Float32Array(SMOKE * 4);
    const smokeLife = Float32Array.from({ length: SMOKE }, (_, i) => i / SMOKE);
    const smokeSeed = Float32Array.from({ length: SMOKE }, () => rng.range(0, 6.28));
    const smokeG = new THREE.BufferGeometry();
    smokeG.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
    smokeG.setAttribute('color', new THREE.BufferAttribute(smokeCol, 4));
    const smokePts = new THREE.Points(smokeG, new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
    smokePts.frustumCulled = false;
    three.add(smokePts);

    // ---- Characters: a seeded handful from the activity pool ---------------------------
    const acts: Activity[] = populate(world, [...CORE, ...PLAY, ...LIFE], rng.int(8, 12), rng.fork());
    let p = 0;

    return {
      scene: three,
      camera: cam.camera,
      world,
      resize: (w, h) => cam.resize(w, h),
      update(dt, t) {
        const cycle = opts.cycle ?? 360;
        p = opts.time !== undefined ? opts.time : (t / cycle) % 1;
        sky.apply(p);
        world.night = sky.night;
        glows.update(sky.night, t);
        lamps.update(sky.night);
        // Wind: slow noise gives calm spells and gusts.
        world.gust = smoothstep(0.25, 0.8, noise(t * 0.07, 3.3)) * 0.8 + noise(t * 0.5, 9.1) * 0.2;
        const windX = 0.8 + world.gust * 6;
        for (const a of acts) a.update(dt, t);
        ground.update(dt);
        for (const f of flakes) {
          f.setBrightness(1 - sky.night * 0.5);
          f.update(dt, t, windX, cam);
        }
        const s = 0.62 - sky.night * 0.42;
        for (let i = 0; i < SMOKE; i++) {
          smokeLife[i] = (smokeLife[i] + dt / 6) % 1;
          const l = smokeLife[i];
          smokePos.set([chimney.x + windX * l * l * 2.2 + Math.sin(l * 9 + smokeSeed[i]) * 0.35 * l, chimney.y + l * 5.5, chimney.z + Math.cos(l * 7 + smokeSeed[i]) * 0.35 * l], i * 3);
          smokeCol.set([s, s, s + 0.1, (1 - l) * 0.75], i * 4);
        }
        smokeG.attributes.position.needsUpdate = true;
        smokeG.attributes.color.needsUpdate = true;
      },
    };
  },
};

export default scene;
