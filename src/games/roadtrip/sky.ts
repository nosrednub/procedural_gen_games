// The sky over the drive: a dome with a gradient, a glow around the sun, stars at
// night, the sun's light through the day, and haze that melts distance into the
// sky's colour at the horizon.
import * as THREE from 'three';
import { DayCycle, LightKey, OFF } from '../../engine/kit';
import { smoothstep, lerp } from '../../engine/rng';

/**
 * The day, 0..1. A drive starts in the late afternoon (golden light, like the
 * pictures), goes through sunset and a starry night, and on into the next morning.
 */
export const START = 0.3;
// Low, warm afternoon sun; the moon (dim, blue) at night; sunrise behind.
const KEYS: LightKey[] = [
  { t: 0.0, el: 22, az: 70, sun: [0.64, 0.52, 0.36], amb: [0.32, 0.32, 0.42], night: 0.05 },
  { t: 0.1, el: 48, az: 120, sun: [0.66, 0.62, 0.5], amb: [0.36, 0.38, 0.46], night: 0 },
  { t: 0.2, el: 40, az: 180, sun: [0.66, 0.6, 0.46], amb: [0.36, 0.37, 0.44], night: 0 },
  { t: 0.28, el: 20, az: 220, sun: [0.7, 0.52, 0.3], amb: [0.36, 0.32, 0.38], night: 0 },
  { t: 0.32, el: 11, az: 232, sun: [0.74, 0.46, 0.24], amb: [0.36, 0.3, 0.34], night: 0.02 },
  { t: 0.35, el: 6, az: 240, sun: [0.72, 0.36, 0.16], amb: [0.3, 0.24, 0.34], night: 0.12 },
  { t: 0.39, el: 2, az: 246, sun: OFF, amb: [0.16, 0.13, 0.26], night: 0.6 },
  { t: 0.43, el: 40, az: 120, sun: OFF, amb: [0.07, 0.08, 0.16], night: 1 },
  { t: 0.47, el: 42, az: 120, sun: [0.045, 0.06, 0.12], amb: [0.05, 0.06, 0.13], night: 1 },
  { t: 0.84, el: 36, az: 160, sun: [0.045, 0.06, 0.12], amb: [0.05, 0.06, 0.13], night: 1 },
  { t: 0.88, el: 30, az: 165, sun: OFF, amb: [0.1, 0.1, 0.2], night: 0.8 },
  { t: 0.9, el: 2, az: 60, sun: OFF, amb: [0.18, 0.15, 0.28], night: 0.55 },
  { t: 0.95, el: 8, az: 64, sun: [0.66, 0.38, 0.22], amb: [0.28, 0.24, 0.36], night: 0.12 },
  { t: 1.0, el: 22, az: 70, sun: [0.64, 0.52, 0.36], amb: [0.32, 0.32, 0.42], night: 0.05 },
];
/** Sky colours through the day: overhead, and at the horizon. */
const SKY: { t: number; top: number; hor: number }[] = [
  { t: 0.0, top: 0x5a88cc, hor: 0xdce4e8 },
  { t: 0.1, top: 0x4a84d4, hor: 0xd2e2ee },
  { t: 0.2, top: 0x7c9cc4, hor: 0xdadcd2 },
  { t: 0.28, top: 0x8aa4c4, hor: 0xeed6b6 },
  { t: 0.32, top: 0x92a8c4, hor: 0xf6cfa0 },
  { t: 0.35, top: 0x5866a4, hor: 0xf8b47a },
  { t: 0.39, top: 0x34386e, hor: 0xc07a72 },
  { t: 0.44, top: 0x0c1028, hor: 0x1c2244 },
  { t: 0.84, top: 0x0c1028, hor: 0x1c2244 },
  { t: 0.9, top: 0x2a3262, hor: 0x8a7090 },
  { t: 0.95, top: 0x5274b4, hor: 0xf0c294 },
  { t: 1.0, top: 0x5a88cc, hor: 0xdce4e8 },
];

const VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position.z = gl_Position.w; // always at the very back
  }`;
const FRAG = /* glsl */ `
  uniform vec3 top;
  uniform vec3 hor;
  uniform vec3 sunDir;
  uniform vec3 sunCol;
  uniform float night;
  uniform float moon;
  uniform float time;
  uniform float cover;
  uniform vec3 lit;
  uniform vec3 dim;
  varying vec3 vDir;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int k = 0; k < 5; k++) { s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
    return s;
  }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 c = mix(hor, top, pow(clamp(h, 0.0, 1.0), 0.55));
    // Below the horizon: the haze colour, a little darker (it's hidden by land anyway).
    c = mix(c, hor * 0.85, smoothstep(0.0, -0.08, h));
    // The sun's glow and disc (or the moon's).
    float s = max(dot(d, sunDir), 0.0);
    c += sunCol * (pow(s, 6.0) * 0.35 + pow(s, 60.0) * 0.6);
    c = mix(c, sunCol * 3.0 + vec3(0.4), smoothstep(0.9993, 0.9996, s) * (1.0 - moon));
    c = mix(c, vec3(0.85, 0.88, 0.95), smoothstep(0.9995, 0.9997, s) * moon);
    // Clouds on a plane high above: soft cumulus heaps and long thin streaks, lit from the sun's side.
    if (h > 0.0) {
      vec2 p = d.xz / (h + 0.06) * 1.6 + vec2(time * 0.004, time * 0.0015);
      float cu = fbm(p * 0.9);
      float heap = smoothstep(0.58 - cover * 0.22, 0.8 - cover * 0.2, cu);
      // Which side of a heap faces the sun: compare with a sample nudged toward it.
      vec2 toSun = normalize(sunDir.xz + 1e-4) * 0.08;
      float side = clamp((cu - fbm((p + toSun) * 0.9)) * 9.0 + 0.5, 0.0, 1.0);
      vec3 cc = mix(dim, lit, side);
      float fade = smoothstep(0.0, 0.08, h) * (1.0 - smoothstep(0.55, 0.95, h) * 0.6);
      c = mix(c, cc, heap * fade * 0.92);
      // Cirrus: long streaks drawn out along one direction.
      vec2 q = vec2(p.x * 0.25 + p.y * 0.08, p.y * 3.2 - p.x * 0.3);
      float st = smoothstep(0.62, 0.86, fbm(q * 1.3 + 4.0)) * smoothstep(0.03, 0.25, h);
      c = mix(c, lit, st * 0.55 * (1.0 - heap));
    }
    // Stars: sparse fixed points, fading in with the night, twinkling a little.
    vec3 q = floor(d * 380.0);
    float st = step(0.9965, hash(q)) * smoothstep(0.05, 0.3, h);
    c += vec3(st * night * (0.5 + 0.5 * hash(q + 1.0)));
    gl_FragColor = vec4(c, 1.0);
  }`;

export class Sky {
  readonly light: DayCycle;
  readonly dome: THREE.Mesh;
  readonly fog: THREE.Fog;
  private u = {
    top: { value: new THREE.Color() },
    hor: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(0, 1, 0) },
    sunCol: { value: new THREE.Color() },
    night: { value: 0 },
    moon: { value: 0 },
    time: { value: 0 },
    cover: { value: 0.35 },
    lit: { value: new THREE.Color() },
    dim: { value: new THREE.Color() },
  };
  private a = new THREE.Color();
  private b = new THREE.Color();
  /** The horizon colour right now (things far away fade to it). */
  readonly horizon = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.light = new DayCycle(scene, KEYS, 36, 2048);
    this.light.sun.shadow.camera.far = 400;
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(5000, 32, 16),
      new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, fog: false }),
    );
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1;
    scene.add(this.dome);
    this.fog = new THREE.Fog(0xdde4ee, 250, 4200);
    scene.fog = this.fog;
  }

  /** p: 0..1 through the day; `target` is where the shadows matter (the car). */
  apply(p: number, target: THREE.Vector3, t = 0): void {
    this.u.time.value = t;
    this.light.apply(p);
    this.light.follow(target);
    let i = 0;
    while (i < SKY.length - 2 && p >= SKY[i + 1].t) i++;
    const f = smoothstep(SKY[i].t, SKY[i + 1].t, p);
    this.u.top.value.copy(this.a.setHex(SKY[i].top)).lerp(this.b.setHex(SKY[i + 1].top), f);
    this.u.hor.value.copy(this.a.setHex(SKY[i].hor)).lerp(this.b.setHex(SKY[i + 1].hor), f);
    this.horizon.copy(this.u.hor.value);
    // The glow is the light's colour; the disc follows the light (the moon at night).
    const sun = this.light.sun;
    this.u.sunDir.value.copy(sun.position).sub(sun.target.position).normalize();
    const night = this.light.night;
    this.u.night.value = night;
    this.u.moon.value = smoothstep(0.5, 0.9, night);
    const glow = sun.color.clone().multiplyScalar(0.12);
    this.u.sunCol.value.copy(glow);
    // Cloud colours: sunlit sides take the light's colour over white; shaded sides lean to the sky.
    const warmth = this.b.copy(sun.color).multiplyScalar(0.16);
    this.u.lit.value.setRGB(0.92, 0.9, 0.88).multiplyScalar(1 - night * 0.85).add(warmth);
    this.u.dim.value.copy(this.u.top.value).lerp(this.u.hor.value, 0.5).multiplyScalar(0.95);
    // Haze: thin by day, closer in at dusk and at night.
    this.fog.color.copy(this.horizon);
    this.fog.near = lerp(260, 120, night);
    this.fog.far = lerp(4200, 2200, night);
  }

  get night(): number {
    return this.light.night;
  }
}
