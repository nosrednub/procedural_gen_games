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
export const START = 0.26;
// Low, warm afternoon sun; the moon (dim, blue) at night; sunrise behind.
const KEYS: LightKey[] = [
  { t: 0.0, el: 22, az: 70, sun: [0.64, 0.52, 0.36], amb: [0.32, 0.32, 0.42], night: 0.05 },
  { t: 0.1, el: 48, az: 120, sun: [0.66, 0.62, 0.5], amb: [0.36, 0.38, 0.46], night: 0 },
  { t: 0.2, el: 40, az: 180, sun: [0.66, 0.6, 0.46], amb: [0.36, 0.37, 0.44], night: 0 },
  { t: 0.28, el: 20, az: 220, sun: [0.7, 0.52, 0.3], amb: [0.36, 0.32, 0.38], night: 0 },
  { t: 0.35, el: 6, az: 240, sun: [0.72, 0.36, 0.16], amb: [0.3, 0.24, 0.34], night: 0.12 },
  { t: 0.39, el: 2, az: 246, sun: OFF, amb: [0.16, 0.13, 0.26], night: 0.6 },
  { t: 0.43, el: 40, az: 120, sun: OFF, amb: [0.07, 0.08, 0.16], night: 1 },
  { t: 0.47, el: 42, az: 120, sun: [0.08, 0.11, 0.2], amb: [0.05, 0.06, 0.13], night: 1 },
  { t: 0.84, el: 36, az: 160, sun: [0.08, 0.11, 0.2], amb: [0.05, 0.06, 0.13], night: 1 },
  { t: 0.88, el: 30, az: 165, sun: OFF, amb: [0.1, 0.1, 0.2], night: 0.8 },
  { t: 0.9, el: 2, az: 60, sun: OFF, amb: [0.18, 0.15, 0.28], night: 0.55 },
  { t: 0.95, el: 8, az: 64, sun: [0.66, 0.38, 0.22], amb: [0.28, 0.24, 0.36], night: 0.12 },
  { t: 1.0, el: 22, az: 70, sun: [0.64, 0.52, 0.36], amb: [0.32, 0.32, 0.42], night: 0.05 },
];
/** Sky colours through the day: overhead, and at the horizon. */
const SKY: { t: number; top: number; hor: number }[] = [
  { t: 0.0, top: 0x5a88cc, hor: 0xdce4e8 },
  { t: 0.1, top: 0x4a84d4, hor: 0xd2e2ee },
  { t: 0.2, top: 0x5088cc, hor: 0xdde2e0 },
  { t: 0.28, top: 0x6088c4, hor: 0xf2dcbc },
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
  varying vec3 vDir;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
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
  apply(p: number, target: THREE.Vector3): void {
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
    // Haze: thin by day, closer in at dusk and at night.
    this.fog.color.copy(this.horizon);
    this.fog.near = lerp(260, 120, night);
    this.fog.far = lerp(4200, 2200, night);
  }

  get night(): number {
    return this.light.night;
  }
}
