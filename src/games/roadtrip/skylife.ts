// The weather out in the world: runs the weather and season clock (weather.ts,
// which writes env), and draws the rain and snow falling around the car: one
// draw call each, animated in the vertex shader, parented to the car so the air
// streams backward at the car's speed.
//
// Rain: light rain is a few short, faint streaks; heavy rain many long ones, and
// the wheels throw up spray off the wet road. Snow: flakes of many sizes in two
// layers (near, big and soft, some close enough to blur past; and a fine far veil),
// wandering as they fall and swept along in gusts. And the driver slows for snow on
// the road and for the weather (drive.limitSpeed).
import * as THREE from 'three';
import type { DecorCtx, Decor } from './decor';
import { choices } from './choices';
import { env } from './env';
import { Weather, WeatherName, clock, airLight } from './weather';
import { limitSpeed, CRUISE } from './drive';
import { tunnelLight } from './tunnel-light';
import { RNG, clamp } from '../../engine/rng';

/** The box of air around the car the drops live in (car coordinates: x forward, y up, z right). */
const BOX_MIN = new THREE.Vector3(-30, -2, -14);
const BOX_SIZE = new THREE.Vector3(80, 24, 64);
const RAIN_N = 9000;
const SNOW_N = 9000;
/** Snow near the car: a tighter, denser box (flakes are small). */
const SNOW_MIN = new THREE.Vector3(-16, -2, -8);
const SNOW_SIZE = new THREE.Vector3(44, 16, 40);
/** And a fine veil of it further out. */
const FAR_N = 7000;
const FAR_MIN = new THREE.Vector3(-60, -4, 6);
const FAR_SIZE = new THREE.Vector3(150, 34, 90);
/** Spray off the wheels on a wet road. */
const SPRAY_N = 1600;
const RAIN_TINT = new THREE.Color(0.78, 0.82, 0.88);

const COMMON = /* glsl */ `
  uniform vec3 boxMin;
  uniform vec3 boxSize;
  uniform vec3 off;
  uniform float time;
  attribute vec4 seed;
  vec3 placed(vec3 extra) {
    vec3 p = mod(seed.xyz * boxSize + off + extra, boxSize) + boxMin;
    // Not inside the car (the windscreen and side windows look through the air around it).
    if (abs(p.z) < 1.3 && p.x > -2.6 && p.x < 2.6 && p.y < 2.2) p.y += 40.0;
    return p;
  }
`;

const RAIN_VERT = /* glsl */ `
  ${COMMON}
  uniform vec3 vel;
  uniform float len;
  attribute float tail;
  varying float vA;
  void main() {
    vec3 p = placed(vec3(0.0));
    // A streak: the head, and where it was a moment ago (motion blur in the eye); heavier rain, bigger
    // drops, longer streaks.
    p -= vel * tail * len * (0.6 + seed.w * 0.8);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float d = -mv.z;
    vA = smoothstep(1.6, 4.0, d) * (1.0 - smoothstep(22.0, 48.0, d)) * (0.45 + 0.55 * seed.w);
    gl_Position = projectionMatrix * mv;
  }`;
const RAIN_FRAG = /* glsl */ `
  uniform vec3 color;
  uniform float amount;
  varying float vA;
  void main() { gl_FragColor = vec4(color, vA * amount); }`;

const SNOW_VERT = /* glsl */ `
  ${COMMON}
  uniform float wind;
  uniform float pxScale;
  uniform float near;
  varying float vA;
  varying float vSoft;
  void main() {
    float ph = seed.w * 6.283;
    // Each flake wanders on its own (bigger ones tumble slower), more in the wind.
    float sz = seed.w * seed.w * seed.w;
    float wan = 0.35 + wind * 0.9;
    float f1 = 0.6 + fract(seed.x * 13.7) * 0.9;
    vec3 sway = vec3(sin(time * f1 + ph) * wan, sin(time * f1 * 1.7 + ph * 2.0) * 0.25 * wan, cos(time * f1 * 0.8 + ph * 1.3) * wan);
    vec3 p = placed(sway);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float d = -mv.z;
    // Size in the world (1 to 4 cm, most small), on screen by distance.
    float world = 0.012 + 0.03 * sz;
    float px = world * pxScale / max(d, 0.1);
    // Close by, a flake is out of focus: a bigger, fainter disc.
    float blur = near * (1.0 - smoothstep(0.8, 2.4, d));
    px = max(px, 1.0) * (1.0 + blur * 2.5);
    vSoft = clamp(blur + (px > 3.0 ? 0.3 : 0.0), 0.0, 1.0);
    vA = smoothstep(0.5, 1.2, d) * (1.0 - smoothstep(16.0, 30.0, d)) * (0.75 + 0.25 * seed.y) * (1.0 - 0.55 * blur) * min(1.0, px * 0.6);
    gl_PointSize = min(px, 22.0);
    gl_Position = projectionMatrix * mv;
  }`;
const SNOW_FRAG = /* glsl */ `
  uniform vec3 color;
  uniform float amount;
  varying float vA;
  varying float vSoft;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = 1.0 - smoothstep(mix(0.55, 0.0, vSoft), 1.0, r);
    if (a <= 0.01) discard;
    gl_FragColor = vec4(color, vA * amount * a);
  }`;

const FAR_VERT = /* glsl */ `
  ${COMMON}
  uniform float wind;
  varying float vA;
  void main() {
    float ph = seed.w * 6.283;
    vec3 p = placed(vec3(sin(time * 0.7 + ph) * 0.8, 0.0, cos(time * 0.5 + ph) * 0.8));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float d = -mv.z;
    vA = smoothstep(12.0, 22.0, d) * (1.0 - smoothstep(60.0, 95.0, d)) * (0.5 + 0.5 * seed.y);
    gl_PointSize = seed.w > 0.75 ? 2.0 : 1.0;
    gl_Position = projectionMatrix * mv;
  }`;

const SPRAY_VERT = /* glsl */ `
  attribute vec4 info; // age 0..1, size (m), opacity
  uniform float pxScale;
  varying float vA;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float d = max(0.3, -mv.z);
    float age = info.x;
    gl_PointSize = clamp(info.y * (0.5 + age * 1.6) * pxScale / d, 1.0, 90.0);
    vA = info.z * (1.0 - age) * smoothstep(0.0, 0.08, age);
    gl_Position = projectionMatrix * mv;
  }`;
const SPRAY_FRAG = /* glsl */ `
  uniform vec3 color;
  varying float vA;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = (1.0 - smoothstep(0.0, 1.0, r)) * vA;
    if (a <= 0.004) discard;
    gl_FragColor = vec4(color, a);
  }`;

function seeds(rng: RNG, n: number, perDrop: number): Float32Array {
  const a = new Float32Array(n * perDrop * 4);
  for (let i = 0; i < n; i++) {
    const s = [rng.next(), rng.next(), rng.next(), rng.next()];
    for (let k = 0; k < perDrop; k++) a.set(s, (i * perDrop + k) * 4);
  }
  return a;
}

export default function skylife(c: DecorCtx): Decor {
  const q = new URLSearchParams(location.search);
  const seed = parseInt(q.get('seed') ?? '1', 10) || 1;
  const weather = new Weather(seed, c.route, parseFloat(q.get('s') ?? '') || 30);
  const rng = new RNG((seed ^ 0x9a1e) >>> 0);
  const off = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  // Rain: line segments, two vertices a drop.
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RAIN_N * 2 * 3), 3));
  rg.setAttribute('seed', new THREE.BufferAttribute(seeds(rng, RAIN_N, 2), 4));
  const tail = new Float32Array(RAIN_N * 2);
  for (let i = 0; i < RAIN_N; i++) tail[i * 2 + 1] = 1;
  rg.setAttribute('tail', new THREE.BufferAttribute(tail, 1));
  const ru = {
    boxMin: { value: BOX_MIN },
    boxSize: { value: BOX_SIZE },
    off: { value: off },
    time: { value: 0 },
    vel: { value: new THREE.Vector3() },
    len: { value: 0.03 },
    color: { value: new THREE.Color() },
    amount: { value: 0 },
  };
  const rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({ uniforms: ru, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false }));
  rain.frustumCulled = false;
  rain.renderOrder = 5;

  // Snow: points, near and far.
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SNOW_N * 3), 3));
  sg.setAttribute('seed', new THREE.BufferAttribute(seeds(rng, SNOW_N, 1), 4));
  const snowOff = new THREE.Vector3();
  const su = {
    boxMin: { value: SNOW_MIN },
    boxSize: { value: SNOW_SIZE },
    off: { value: snowOff },
    time: { value: 0 },
    wind: { value: 0 },
    pxScale: { value: 800 },
    near: { value: 1 },
    color: { value: new THREE.Color() },
    amount: { value: 0 },
  };
  const snow = new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: su, vertexShader: SNOW_VERT, fragmentShader: SNOW_FRAG, transparent: true, depthWrite: false }));
  snow.frustumCulled = false;
  snow.renderOrder = 5;
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FAR_N * 3), 3));
  fg.setAttribute('seed', new THREE.BufferAttribute(seeds(rng, FAR_N, 1), 4));
  const farOff = new THREE.Vector3();
  const fu = { ...su, boxMin: { value: FAR_MIN }, boxSize: { value: FAR_SIZE }, off: { value: farOff }, amount: { value: 0 } };
  const far = new THREE.Points(fg, new THREE.ShaderMaterial({ uniforms: fu, vertexShader: FAR_VERT, fragmentShader: SNOW_FRAG.replace('varying float vSoft;', 'float vSoft = 0.6;'), transparent: true, depthWrite: false }));
  far.frustumCulled = false;
  far.renderOrder = 4;

  // Spray: particles thrown up off the road by the right-hand wheels (car coordinates).
  const spPos = new Float32Array(SPRAY_N * 3);
  const spInfo = new Float32Array(SPRAY_N * 4);
  const spVel = new Float32Array(SPRAY_N * 3);
  const spLife = new Float32Array(SPRAY_N);
  const spAge = new Float32Array(SPRAY_N).fill(1);
  const spg = new THREE.BufferGeometry();
  spg.setAttribute('position', new THREE.BufferAttribute(spPos, 3).setUsage(THREE.DynamicDrawUsage));
  spg.setAttribute('info', new THREE.BufferAttribute(spInfo, 4).setUsage(THREE.DynamicDrawUsage));
  const spu = { pxScale: su.pxScale, color: { value: new THREE.Color() } };
  const spray = new THREE.Points(spg, new THREE.ShaderMaterial({ uniforms: spu, vertexShader: SPRAY_VERT, fragmentShader: SPRAY_FRAG, transparent: true, depthWrite: false }));
  spray.frustumCulled = false;
  spray.renderOrder = 6;
  let spNext = 0;
  let spAcc = 0;

  c.car.group.add(rain, snow, far, spray);
  const wrap = (v: THREE.Vector3, b = BOX_SIZE) => {
    v.x = ((v.x % b.x) + b.x) % b.x;
    v.y = ((v.y % b.y) + b.y) % b.y;
    v.z = ((v.z % b.z) + b.z) % b.z;
  };
  let gust = 0;
  let gustV = 0;
  let limitT = 0;

  // Another weather or season chosen (choices.ts): it starts to come over the land.
  choices.on((k) => (k === 'weather' || k === 'season') && weather.chosen());

  Object.assign(window, {
    __wx: {
      env,
      weather,
      clock,
      /** Testing: __wx.set('rain') eases into rain; __wx.set('rain', true) is there at once; 'auto' resumes. */
      set: (name: WeatherName | 'auto', now = false) => weather.set(name, now),
    },
  });

  return {
    glide(dt, car) {
      const was = weather.coming;
      weather.glide(dt, car.s);
      return was;
    },
    update(dt, _t, car) {
      weather.update(dt, car.s, car.speed);
      const v = car.speed;
      // Screen pixels a metre at one metre (for sizes on screen).
      const cv = document.getElementById('view') as HTMLCanvasElement | null;
      su.pxScale.value = ((cv?.height ?? 900) * c.car.camera.projectionMatrix.elements[5]) / 2;
      // Gusts: the wind comes and goes in swells, now and then a sudden push.
      const w = env.wind;
      gustV += (Math.sin(clock.t * 0.37) * 0.6 + Math.sin(clock.t * 1.13 + 2) * 0.4 + (rng.next() - 0.5) * 2.5) * dt * (0.5 + w);
      gustV *= Math.exp(-dt * 1.2);
      gust = clamp(gust + gustV * dt - gust * dt * 0.4, -0.6, 1.2);
      const blow = w * (1 + gust * 0.9);
      // Rain: falls ~9 m/s, slanted by the wind, streaming back past the car. Heavy rain: more, bigger,
      // longer streaks; light rain: a few short faint ones.
      // (Under a tunnel's roof nothing falls.)
      const open = 1 - tunnelLight.roof;
      const r = env.rain * open;
      const rv = ru.vel.value.set(-v, -9.5 - r * 2, -blow * 3.5);
      off.addScaledVector(rv, dt);
      wrap(off);
      ru.time.value = su.time.value = fu.time.value = clock.t;
      ru.len.value = 0.012 + 0.04 * r ** 1.3;
      ru.amount.value = Math.min(1, 0.18 + r * 0.55);
      rain.visible = r > 0.01;
      rg.setDrawRange(0, Math.ceil(RAIN_N * Math.min(1, 0.06 + 0.94 * r ** 1.6)) * 2);
      ru.color.value.copy(airLight).multiply(RAIN_TINT);
      // Snow: drifts down slowly, swept sideways and along in the gusts.
      const s = env.snow * open;
      snowOff.addScaledVector(tmp.set(-v * (1 + blow * 0.1), -1.0 - blow * 0.5, -blow * 2.6), dt);
      wrap(snowOff, SNOW_SIZE);
      su.amount.value = Math.min(1, s * 1.8);
      su.wind.value = blow;
      su.near.value = 1;
      snow.visible = s > 0.01;
      sg.setDrawRange(0, Math.ceil(SNOW_N * Math.min(1, 0.1 + s)));
      su.color.value.copy(airLight);
      farOff.addScaledVector(tmp.set(-v, -1.0 - blow * 0.5, -blow * 2.6), dt);
      wrap(farOff, FAR_SIZE);
      fu.amount.value = Math.min(1, s * 1.2) * 0.55;
      far.visible = s > 0.05;
      fg.setDrawRange(0, Math.ceil(FAR_N * Math.min(1, s * 1.2)));

      // Spray off the wet road, behind each of the four tyres (car-body.ts: wheels at x 2.4 and
      // -1.5, tracks at z +-0.92, radius 0.34): thrown back off the tread low and wide, then caught by
      // the air (which, seen from the car, streams back at the car's own speed) and left trailing
      // behind. The rears throw the big plumes; the fronts' mostly hits the arch and the sill.
      const wetK = clamp(env.wet * 1.1 - 0.15, 0, 1) * clamp((v - 4) / 10, 0, 1) * (1 - env.roadSnow) * open;
      spAcc += wetK * (160 + 420 * r) * dt;
      while (spAcc >= 1) {
        spAcc -= 1;
        const i = spNext;
        spNext = (spNext + 1) % SPRAY_N;
        const front = rng.next() < 0.3;
        const side = rng.next() < 0.5 ? 1 : -1;
        spPos[i * 3] = (front ? 2.4 : -1.5) - 0.3 - rng.next() * 0.12;
        spPos[i * 3 + 1] = 0.04 + rng.next() * 0.12;
        spPos[i * 3 + 2] = side * (0.82 + rng.next() * 0.2);
        spVel[i * 3] = -v * (0.15 + rng.next() * 0.2);
        spVel[i * 3 + 1] = (front ? 0.3 : 0.6) + rng.next() * (front ? 0.6 : 1.4);
        spVel[i * 3 + 2] = side * (front ? 0.1 + rng.next() * 0.4 : 0.2 + rng.next() * 0.9);
        spLife[i] = (front ? 0.35 : 0.6) + rng.next() * (front ? 0.4 : 0.9);
        spAge[i] = 0;
        spInfo[i * 4 + 1] = (front ? 0.18 : 0.25) + rng.next() * 0.35;
        spInfo[i * 4 + 2] = (0.08 + 0.1 * r) * (0.6 + rng.next() * 0.4) * (front ? 0.7 : 1);
      }
      let live = 0;
      // (The air takes a droplet's speed in about a third of a second.)
      const drag = 1 - Math.exp(-dt * 3);
      for (let i = 0; i < SPRAY_N; i++) {
        if (spAge[i] >= 1) {
          spInfo[i * 4] = 1;
          continue;
        }
        live++;
        spAge[i] = Math.min(1, spAge[i] + dt / spLife[i]);
        spVel[i * 3 + 1] -= 3 * dt;
        spVel[i * 3] += (-v - spVel[i * 3]) * drag;
        spVel[i * 3 + 2] *= 1 - drag * 0.5;
        spPos[i * 3] += spVel[i * 3] * dt;
        spPos[i * 3 + 1] = Math.max(0.05, spPos[i * 3 + 1] + spVel[i * 3 + 1] * dt);
        spPos[i * 3 + 2] += spVel[i * 3 + 2] * dt;
        // (Nothing inside the body: a droplet thrown in under the sill is pushed back out to the side.)
        const az = Math.abs(spPos[i * 3 + 2]);
        if (spPos[i * 3] > -2.6 && spPos[i * 3] < 3.4 && az < 0.8 && spPos[i * 3 + 1] > 0.25) spPos[i * 3 + 2] = Math.sign(spPos[i * 3 + 2]) * 0.8;
        spInfo[i * 4] = spAge[i];
      }
      spray.visible = live > 0;
      if (live) (spg.attributes.position.needsUpdate = true), (spg.attributes.info.needsUpdate = true);
      spu.color.value.copy(airLight).multiplyScalar(0.85);

      // The driver: slower on a snowy road (and slower still while it is coming down hard and the road
      // ahead is hard to see), refreshed every second or so.
      if ((limitT -= dt) <= 0) {
        limitT = 1;
        // (A dusting left by the ploughs doesn't slow it: only snow lying on the road, above that.)
        const rs = clamp((env.roadSnow - 0.12) / 0.88, 0, 1);
        if (rs > 0.01 || s > 0.2) {
          const vis = clamp(1 - s * 0.45 - Math.max(0, env.fog - 0.3) * 0.5, 0.3, 1);
          limitSpeed('snow', CRUISE * (1 - 0.5 * rs) * (0.7 + 0.3 * vis), 1.6);
        }
      }
    },
  };
}
