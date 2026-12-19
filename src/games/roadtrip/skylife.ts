// The weather out in the world: runs the weather and season clock (weather.ts,
// which writes env), and draws the rain and snow falling around the car: one
// draw call each, animated in the vertex shader, parented to the car so the air
// streams backward at the car's speed.
import * as THREE from 'three';
import type { DecorCtx, Decor } from './decor';
import { env } from './env';
import { Weather, WeatherName, clock, airLight } from './weather';
import { RNG } from '../../engine/rng';

/** The box of air around the car the drops live in (car coordinates: x forward, y up, z right). */
const BOX_MIN = new THREE.Vector3(-30, -2, -14);
const BOX_SIZE = new THREE.Vector3(80, 24, 64);
const RAIN_N = 7000;
const SNOW_N = 9000;
/** Snow only shows near (flakes are small), so it lives in a tighter, denser box. */
const SNOW_MIN = new THREE.Vector3(-16, -2, -8);
const SNOW_SIZE = new THREE.Vector3(44, 16, 40);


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
  attribute float tail;
  varying float vA;
  void main() {
    vec3 p = placed(vec3(0.0));
    // A streak: the head, and where it was a moment ago (motion blur in the eye).
    p -= vel * tail * (0.028 + seed.w * 0.02);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float d = -mv.z;
    vA = smoothstep(1.6, 4.0, d) * (1.0 - smoothstep(22.0, 48.0, d)) * (0.55 + 0.45 * seed.w);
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
  varying float vA;
  void main() {
    float ph = seed.w * 6.283;
    // Flakes wander as they fall.
    vec3 sway = vec3(sin(time * 0.9 + ph) * 0.5, 0.0, cos(time * 0.7 + ph * 1.3) * 0.5 + wind * 0.0);
    vec3 p = placed(sway);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float d = -mv.z;
    vA = smoothstep(1.2, 2.6, d) * (1.0 - smoothstep(16.0, 30.0, d));
    // Pixel-sized: 3 near, 2 in the middle, 1 far.
    // (Render-target pixels are the picture's art pixels, so these sizes hold at any screen scale.)
    gl_PointSize = d < 5.0 ? 4.0 : d < 12.0 ? 3.0 : 2.0;
    gl_Position = projectionMatrix * mv;
  }`;
const SNOW_FRAG = /* glsl */ `
  uniform vec3 color;
  uniform float amount;
  varying float vA;
  void main() { gl_FragColor = vec4(color, vA * amount); }`;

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
    color: { value: new THREE.Color() },
    amount: { value: 0 },
  };
  const rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({ uniforms: ru, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false }));
  rain.frustumCulled = false;
  rain.renderOrder = 5;

  // Snow: points.
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SNOW_N * 3), 3));
  sg.setAttribute('seed', new THREE.BufferAttribute(seeds(rng, SNOW_N, 1), 4));
  const snowOff = new THREE.Vector3();
  const su = { ...ru, boxMin: { value: SNOW_MIN }, boxSize: { value: SNOW_SIZE }, off: { value: snowOff }, wind: { value: 0 }, color: { value: new THREE.Color() }, amount: { value: 0 } };
  const snow = new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: su, vertexShader: SNOW_VERT, fragmentShader: SNOW_FRAG, transparent: true, depthWrite: false }));
  snow.frustumCulled = false;
  snow.renderOrder = 5;

  c.car.group.add(rain, snow);
  const wrap = (v: THREE.Vector3, b = BOX_SIZE) => {
    v.x = ((v.x % b.x) + b.x) % b.x;
    v.y = ((v.y % b.y) + b.y) % b.y;
    v.z = ((v.z % b.z) + b.z) % b.z;
  };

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
    update(dt, _t, car) {
      weather.update(dt, car.s, car.speed);
      const v = car.speed;
      // Rain: falls ~9 m/s, slanted by the wind, streaming back past the car.
      const rv = ru.vel.value.set(-v, -9.5, -env.wind * 3);
      off.addScaledVector(rv, dt);
      wrap(off);
      ru.time.value = su.time.value = clock.t;
      ru.amount.value = Math.min(1, env.rain * 1.3) * 0.5;
      rain.visible = env.rain > 0.01;
      rg.setDrawRange(0, Math.ceil(RAIN_N * Math.min(1, 0.15 + env.rain)) * 2);
      ru.color.value.copy(airLight).multiply(new THREE.Color(0.78, 0.82, 0.88));
      // Snow: drifts down slowly, sideways with the wind.
      snowOff.addScaledVector(new THREE.Vector3(-v, -1.1 - env.wind * 0.4, -env.wind * 2.2), dt);
      wrap(snowOff, SNOW_SIZE);
      su.amount.value = Math.min(1, env.snow * 1.8);
      su.wind.value = env.wind;
      snow.visible = env.snow > 0.01;
      sg.setDrawRange(0, Math.ceil(SNOW_N * Math.min(1, 0.12 + env.snow)));
      su.color.value.copy(airLight);
    },
  };
}
