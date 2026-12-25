// The sky over the drive: a dome with a gradient, a glow around the sun, stars at
// night, the sun's light through the day, and haze that melts distance into the
// sky's colour at the horizon. It reads the weather from env (weather.ts writes
// it): cloud cover and a low grey deck under overcast, rain shafts on the horizon,
// soft distant lightning, a rainbow after rain, fog that closes in. Each day picks
// its own dawn and dusk palette and turns the sun's path a little, so the light
// falls from different sides of the winding road.
import { tunnelLight, outsideLight } from './tunnel-light';
import * as THREE from 'three';
import { DayCycle, LightKey, OFF } from '../../engine/kit';
import { RNG, smoothstep, lerp, clamp } from '../../engine/rng';
import { env } from './env';
import { summerness, airLight, skyTint } from './weather';
import { ATMO, auditFog } from './fog';

/**
 * The day, 0..1. A drive starts in the late afternoon (golden light, like the
 * pictures), goes through sunset and a starry night, and on into the next morning.
 */
export const START = 0.3;
type V3 = [number, number, number];

/** Base light keys. Day keys (t <= 0.39 and >= 0.9) are turned by the day's azimuth offset; dawn keys take the day's palette. */
const BASE: LightKey[] = [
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
  { t: 0.9, el: 1, az: 58, sun: OFF, amb: [0.18, 0.15, 0.28], night: 0.55 },
  { t: 0.93, el: 4, az: 61, sun: [0.7, 0.42, 0.36], amb: [0.3, 0.24, 0.36], night: 0.16 },
  { t: 0.96, el: 11, az: 65, sun: [0.7, 0.54, 0.4], amb: [0.32, 0.29, 0.4], night: 0.03 },
  { t: 1.0, el: 22, az: 70, sun: [0.64, 0.52, 0.36], amb: [0.32, 0.32, 0.42], night: 0.05 },
];
const isDayKey = (t: number) => t <= 0.39 || t >= 0.9;

interface SkyStop {
  t: number;
  top: number;
  hor: number;
}
/** Sky colours through the day: overhead, and at the horizon. Dawn and dusk stops come from the day's palette. */
const DAY: SkyStop[] = [
  { t: 0.0, top: 0x5a88cc, hor: 0xdce4e8 },
  { t: 0.1, top: 0x4a84d4, hor: 0xd2e2ee },
  { t: 0.2, top: 0x7c9cc4, hor: 0xdadcd2 },
  { t: 0.28, top: 0x8aa4c4, hor: 0xeed6b6 },
];
const NIGHT: SkyStop[] = [
  { t: 0.44, top: 0x0c1028, hor: 0x1c2244 },
  { t: 0.84, top: 0x0c1028, hor: 0x1c2244 },
  { t: 0.88, top: 0x141a3c, hor: 0x2c2c50 },
];

interface Palette {
  name: string;
  stops: SkyStop[];
  /** The glow low over the horizon on the sun's side, and the pink belt opposite. */
  glow: number;
  belt: number;
  sun?: [V3, V3];
}
/** Dawns: pink, gold, lavender. Each as lovely as a sunset, in its own key. */
const DAWNS: Palette[] = [
  {
    name: 'pink',
    stops: [
      { t: 0.905, top: 0x2a3068, hor: 0xb07c9c },
      { t: 0.93, top: 0x4a5898, hor: 0xf4a8a8 },
      { t: 0.955, top: 0x6680bc, hor: 0xf8ccb4 },
      { t: 0.98, top: 0x5a86c8, hor: 0xe8e0dc },
    ],
    glow: 0xff8c9c,
    belt: 0xd88aa8,
    sun: [[0.74, 0.42, 0.4], [0.72, 0.54, 0.44]],
  },
  {
    name: 'gold',
    stops: [
      { t: 0.905, top: 0x283464, hor: 0xa07a6c },
      { t: 0.93, top: 0x4a6aa4, hor: 0xf6b86c },
      { t: 0.955, top: 0x6a8cc4, hor: 0xf8d898 },
      { t: 0.98, top: 0x5a88cc, hor: 0xece4cc },
    ],
    glow: 0xffaa3c,
    belt: 0xc09ab0,
    sun: [[0.78, 0.5, 0.22], [0.74, 0.6, 0.36]],
  },
  {
    name: 'lavender',
    stops: [
      { t: 0.905, top: 0x2c3070, hor: 0x9080ac },
      { t: 0.93, top: 0x5062a4, hor: 0xd8b4c8 },
      { t: 0.955, top: 0x6478b8, hor: 0xeec4c8 },
      { t: 0.98, top: 0x5c84c8, hor: 0xe4dce4 },
    ],
    glow: 0xe8a0c0,
    belt: 0xb898c8,
    sun: [[0.68, 0.44, 0.46], [0.7, 0.56, 0.5]],
  },
];
/** Dusks: the amber one the user loves, a rose one, a fiery one. */
const DUSKS: Palette[] = [
  {
    name: 'amber',
    stops: [
      { t: 0.32, top: 0x92a8c4, hor: 0xf6cfa0 },
      { t: 0.35, top: 0x5866a4, hor: 0xf8b47a },
      { t: 0.39, top: 0x34386e, hor: 0xc07a72 },
    ],
    glow: 0xff9a48,
    belt: 0xc890a0,
  },
  {
    name: 'rose',
    stops: [
      { t: 0.32, top: 0x8aa0c8, hor: 0xf4c8b0 },
      { t: 0.35, top: 0x5a60a8, hor: 0xf4a0a0 },
      { t: 0.39, top: 0x30306c, hor: 0xb0708c },
    ],
    glow: 0xff8aa0,
    belt: 0xd090b4,
  },
  {
    name: 'fire',
    stops: [
      { t: 0.32, top: 0x8c9cc0, hor: 0xf8c088 },
      { t: 0.35, top: 0x645aa0, hor: 0xf89c64 },
      { t: 0.39, top: 0x3a2c68, hor: 0xc85a50 },
    ],
    glow: 0xff7a3c,
    belt: 0xb880a0,
  },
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
  uniform float deckAmt;
  uniform vec3 deckCol;
  uniform vec3 lit;
  uniform vec3 dim;
  uniform vec3 glowDir;
  uniform vec3 glowCol;
  uniform vec3 beltCol;
  uniform float glow;
  uniform float rain;
  uniform vec3 shaftCol;
  uniform float flash;
  uniform vec2 flashDir;
  uniform float rainbow;
  uniform float fogPull;
  uniform vec3 fogCol;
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
    // Twilight: a warm glow low over the horizon on the sun's side, and the rosy
    // belt of Venus above the earth's blue shadow opposite it.
    vec2 hd = normalize(d.xz + 1e-5);
    float toward = dot(hd, glowDir.xz);
    float lowBand = exp(-max(h, 0.0) * 7.0);
    c = mix(c, glowCol, glow * pow(max(toward, 0.0), 3.0) * lowBand * 0.62);
    c = mix(c, glowCol * 0.9 + vec3(0.05), glow * pow(max(toward, 0.0), 12.0) * exp(-max(h, 0.0) * 22.0) * 0.6);
    float belt = smoothstep(0.02, 0.07, h) * (1.0 - smoothstep(0.1, 0.24, h));
    c = mix(c, beltCol, glow * pow(max(-toward, 0.0), 1.5) * belt * 0.45);
    c = mix(c, c * vec3(0.78, 0.82, 0.98), glow * pow(max(-toward, 0.0), 1.5) * (1.0 - smoothstep(0.0, 0.04, h)) * 0.4);
    // Below the horizon: the haze colour, a little darker (it's hidden by land anyway).
    c = mix(c, hor * 0.85, smoothstep(0.0, -0.08, h));
    // The sun's glow and disc (or the moon's).
    float s = max(dot(d, sunDir), 0.0);
    c += sunCol * (pow(s, 6.0) * 0.35 + pow(s, 60.0) * 0.6);
    c = mix(c, sunCol * 3.0 + vec3(0.4), smoothstep(0.9993, 0.9996, s) * (1.0 - moon));
    c = mix(c, vec3(0.85, 0.88, 0.95), smoothstep(0.9995, 0.9997, s) * moon);
    float deck = 0.0;
    if (h > 0.0) {
      // Clouds on a plane above: soft cumulus heaps and long thin streaks, lit from the sun's side.
      // Under overcast the plane comes lower (bigger, closer clouds).
      float lowr = 1.0 + deckAmt * 0.6;
      vec2 p = d.xz / (h + 0.06) * 1.6 * lowr + vec2(time * 0.004, time * 0.0015);
      float cu = fbm(p * 0.9);
      float cv = min(cover, 0.75);
      float heap = smoothstep(0.58 - cv * 0.22, 0.8 - cv * 0.2, cu);
      vec2 toSun = normalize(sunDir.xz + 1e-4) * 0.08;
      float side = clamp((cu - fbm((p + toSun) * 0.9)) * 9.0 + 0.5, 0.0, 1.0);
      vec3 cc = mix(dim, lit, side);
      float fade = smoothstep(0.0, 0.08, h) * (1.0 - smoothstep(0.55, 0.95, h) * 0.6);
      c = mix(c, cc, heap * fade * 0.92);
      // Cirrus: long streaks drawn out along one direction (fewer under a full deck).
      vec2 q = vec2(p.x * 0.25 + p.y * 0.08, p.y * 3.2 - p.x * 0.3);
      float st = smoothstep(0.62, 0.86, fbm(q * 1.3 + 4.0)) * smoothstep(0.03, 0.25, h);
      c = mix(c, lit, st * 0.55 * (1.0 - heap) * (1.0 - deckAmt));
      // The overcast deck: a low grey ceiling, mottled and rolled, with paler seams.
      if (deckAmt > 0.0) {
        vec2 dp = d.xz / (h + 0.03) * 0.9 + vec2(time * 0.006, time * 0.002);
        float n = fbm(dp * 0.45);
        deck = smoothstep(0.0, 0.3, deckAmt * 1.35 - 0.45 + n * 0.8);
        float roll = fbm(dp * 1.6 + 7.0);
        float under = fbm(vec2(dp.x * 0.6, dp.y * 2.2) + 3.0);
        vec3 dc = deckCol * (0.62 + 0.6 * roll) * (0.82 + 0.36 * under);
        // Darker billows hanging beneath, paler seams between them.
        float bil = smoothstep(0.45, 0.7, fbm(dp * 0.9 + 11.0));
        dc = mix(dc, dc * 0.72, bil * 0.8);
        // Toward the sun the deck's underside thins and brightens.
        dc = mix(dc, lit * 0.95, pow(s, 4.0) * 0.35 * (1.0 - deckAmt * 0.5));
        dc = mix(dc, hor, smoothstep(0.18, 0.0, h) * 0.65);
        c = mix(c, dc, deck * smoothstep(0.0, 0.05, h));
      }
    }
    // Rain shafts: grey veils hanging from the clouds onto the far horizon.
    if (rain > 0.0) {
      float az = atan(d.z, d.x) + h * 0.5;
      float shaft = smoothstep(0.42, 0.75, vnoise(vec2(az * 4.0 + time * 0.004, 2.0)));
      float streak = 0.7 + 0.3 * vnoise(vec2(az * 140.0, h * 6.0));
      float band = smoothstep(-0.02, 0.01, h) * (1.0 - smoothstep(0.03, 0.26, h));
      c = mix(c, shaftCol, rain * shaft * streak * band * 0.55);
    }
    // Lightning: a soft flare inside distant clouds, low in one direction.
    if (flash > 0.0) {
      float g = pow(max(dot(hd, flashDir), 0.0), 6.0) * (1.0 - smoothstep(0.0, 0.45, h)) * smoothstep(-0.05, 0.02, h);
      c += vec3(0.62, 0.66, 0.86) * flash * (g * 0.55 + 0.05) * (0.4 + deck * 0.6);
    }
    // A rainbow after rain: about 42 degrees around the point opposite the sun.
    if (rainbow > 0.0 && h > -0.02) {
      float ang = degrees(acos(clamp(dot(d, -sunDir), -1.0, 1.0)));
      float t = (ang - 40.4) / 2.2;
      float env1 = smoothstep(0.0, 0.18, t) * (1.0 - smoothstep(0.82, 1.0, t));
      vec3 rb = clamp(abs(fract(vec3(0.83 - t * 0.83) + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
      float t2 = (ang - 50.5) / 3.0;
      float env2 = smoothstep(0.0, 0.2, t2) * (1.0 - smoothstep(0.8, 1.0, t2));
      vec3 rb2 = clamp(abs(fract(vec3(t2 * 0.83) + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
      float m = rainbow * smoothstep(-0.02, 0.04, h) * (1.0 - smoothstep(0.35, 0.6, h)) * (1.0 - deck * 0.7);
      c = mix(c, c * 0.6 + rb * 0.55, env1 * m * 0.42);
      c = mix(c, c * 0.8 + rb2 * 0.3, env2 * m * 0.12);
      // The sky inside the bow is a touch brighter.
      c += vec3(0.04) * m * smoothstep(41.0, 30.0, ang);
    }
    // Stars: sparse fixed points, fading in with the night, hidden by cloud.
    vec3 sq = floor(d * 380.0);
    float star = step(0.9965, hash(sq)) * smoothstep(0.05, 0.3, h);
    c += vec3(star * night * (0.5 + 0.5 * hash(sq + 1.0))) * (1.0 - cover * 0.95);
    // Fog: the low sky melts into the fog the land is in.
    c = mix(c, fogCol, fogPull * (1.0 - smoothstep(-0.05, 0.12 + fogPull * 0.5, h) * (1.0 - fogPull * 0.65)));
    gl_FragColor = vec4(c, 1.0);
  }`;

const hex = (n: number) => new THREE.Color(n);

/** The light and the air where there is no sky (Sky.indoors). Colours are linear. */
export interface Indoors {
  /** The haze: its colour level with the eye, and looking up. */
  horizon: THREE.Color;
  overhead: THREE.Color;
  /** A glow in the haze in one direction (unit x, z): a city's lights far off. */
  glow: THREE.Color;
  glowAmount: number;
  glowX: number;
  glowZ: number;
  /** Clear air this far (m), and where things are mostly gone into the haze. */
  clear: number;
  far: number;
  /** Mist lying low: how thick (per metre), about what height it thins over, and from what height (scene metres). */
  mist: number;
  mistHeight: number;
  mistY: number;
  /** The light things take: from one side (toward the light), and all round. */
  key: THREE.Color;
  keyDir: THREE.Vector3;
  fill: THREE.Color;
  /** How dark it counts as (0..1): the headlamps and the dash's glow go by it. */
  night: number;
}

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
    deckAmt: { value: 0 },
    deckCol: { value: new THREE.Color() },
    lit: { value: new THREE.Color() },
    dim: { value: new THREE.Color() },
    glowDir: { value: new THREE.Vector3(1, 0, 0) },
    glowCol: { value: new THREE.Color() },
    beltCol: { value: new THREE.Color() },
    glow: { value: 0 },
    rain: { value: 0 },
    shaftCol: { value: new THREE.Color() },
    flash: { value: 0 },
    flashDir: { value: new THREE.Vector2(1, 0) },
    rainbow: { value: 0 },
    fogPull: { value: 0 },
    fogCol: { value: new THREE.Color() },
  };
  private a = new THREE.Color();
  private b = new THREE.Color();
  /** Sky above, warm bounce below: forms read in shadow (the AmbientLight keeps its colour for readers, at lower intensity). */
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  /**
   * A small cube of the sky (refreshed about once a second) for reflective materials:
   * `material.envMap = sky.env` on MeshStandard/Physical (cars, glass, wet things). Not set as
   * scene.environment, because Lambert would pick that up and restyle the whole world.
   */
  readonly env: THREE.Texture;
  private envRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
  private envCam = new THREE.CubeCamera(1, 6000, this.envRT);
  private envScene = new THREE.Scene();
  private envAge = 1e9;
  private renderer: THREE.WebGLRenderer | null = null;
  private audited = 0;
  /** The horizon colour right now (things far away fade to it). */
  readonly horizon = new THREE.Color();
  /** The keys the light runs on (DayCycle holds this array; each day rewrites it in place). */
  private keys: LightKey[] = BASE.map((k) => ({ ...k, sun: [...k.sun] as V3, amb: [...k.amb] as V3 }));
  private stops: SkyStop[] = [];
  private dawn = DAWNS[0];
  private dusk = DUSKS[0];
  private seed: number;
  private dayNo = -1;
  private lastP = -1;
  /** The hour is being turned by the player (hours.ts): no new day, with a sun that comes up elsewhere, begins on the way. */
  turned = false;
  private azOff = 0;

  constructor(scene: THREE.Scene) {
    this.seed = parseInt(new URLSearchParams(location.search).get('seed') ?? '1', 10) || 1;
    this.light = new DayCycle(scene, this.keys, 36, 2048);
    this.light.sun.shadow.camera.far = 400;
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(5000, 32, 16),
      new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, fog: false }),
    );
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1;
    scene.add(this.dome);
    scene.add(this.hemi);
    // Softer shadow edges (the renderer's type is set in main.ts; PCF reads the radius).
    this.light.sun.shadow.radius = 2.5;
    // The env cube sees only the dome (same material, so it is the same sky).
    this.env = this.envRT.texture;
    const envDome = new THREE.Mesh(this.dome.geometry, this.dome.material);
    envDome.frustumCulled = false;
    this.envScene.add(envDome);
    this.envScene.add(this.envCam);
    // The dome hands over the renderer when it is first drawn; the cube refreshes between frames (in apply).
    this.dome.onBeforeRender = (r) => {
      this.renderer = r;
    };
    this.fog = new THREE.Fog(0xdde4ee, 250, 4200);
    scene.fog = this.fog;
    this.newDay(0);
  }

  /**
   * A new day (from the middle of the night on): its dawn and dusk palettes and the
   * turn of the sun's path, so the light comes from a different side of the road.
   */
  private newDay(n: number): void {
    this.dayNo = n;
    const r = new RNG((this.seed * 7919 + n * 104729 + 17) >>> 0);
    this.dawn = r.pick(DAWNS);
    this.dusk = r.pick(DUSKS);
    this.azOff = r.range(-65, 65);
    this.season = -1;
    this.stops = [...DAY, ...this.dusk.stops, ...NIGHT, ...this.dawn.stops, { ...DAY[0], t: 1.0 }].sort((a, b) => a.t - b.t);
  }
  private season = -1;

  /** Re-turn the keys for the day's azimuth and the season's height of the sun. */
  private shapeKeys(): void {
    const summer = summerness(env.season);
    const winter = 1 - summer;
    BASE.forEach((k, i) => {
      const o = this.keys[i];
      if (!isDayKey(k.t)) return;
      o.az = k.az + this.azOff;
      // Summer sun climbs higher, winter's stays low (the low golden light of the pictures).
      o.el = k.el > 8 ? k.el * lerp(0.82, 1.22, summer) - winter * 1.5 : k.el;
      if (k.t === 0.93 && this.dawn.sun) o.sun = this.dawn.sun[0];
      if (k.t === 0.96 && this.dawn.sun) o.sun = this.dawn.sun[1];
    });
  }

  /** p: 0..1 through the day; `target` is where the shadows matter (the car). */
  apply(p: number, target: THREE.Vector3, t = 0): void {
    // A new day starts in the dead of night (the sun is off, so nothing jumps).
    if (!this.turned && this.lastP >= 0 && this.lastP < 0.65 && p >= 0.65 && p - this.lastP < 0.2) this.newDay(this.dayNo + 1);
    this.lastP = p;
    env.day = p;
    this.shapeKeys();
    this.u.time.value = t;
    this.light.apply(p);
    this.light.follow(target);
    const S = this.stops;
    let i = 0;
    while (i < S.length - 2 && p >= S[i + 1].t) i++;
    const f = smoothstep(S[i].t, S[i + 1].t, p);
    const top = this.u.top.value.copy(this.a.setHex(S[i].top)).lerp(this.b.setHex(S[i + 1].top), f);
    const hor = this.u.hor.value.copy(this.a.setHex(S[i].hor)).lerp(this.b.setHex(S[i + 1].hor), f);
    const sun = this.light.sun;
    const night = this.light.night;
    this.u.sunDir.value.copy(sun.position).sub(sun.target.position).normalize();
    this.u.night.value = night;
    this.u.moon.value = smoothstep(0.5, 0.9, night);

    // ---- Twilight glow: on the sun's side at dawn and dusk ----
    const duskG = smoothstep(0.3, 0.355, p) * (1 - smoothstep(0.395, 0.45, p));
    const dawnG = smoothstep(0.875, 0.915, p) * (1 - smoothstep(0.965, 0.995, p));
    const pal = dawnG > duskG ? this.dawn : this.dusk;
    const az = ((dawnG > duskG ? 60 : 244) + this.azOff) * (Math.PI / 180);
    this.u.glowDir.value.set(Math.sin(az), 0, Math.cos(az));
    this.u.glowCol.value.setHex(pal.glow);
    this.u.beltCol.value.setHex(pal.belt);

    // ---- Weather ----
    const cover = env.cover;
    const storm = env.storm;
    const fall = Math.max(env.rain, env.snow);
    const deck = smoothstep(0.55, 1.0, cover);
    this.u.cover.value = cover;
    this.u.deckAmt.value = deck;
    this.u.glow.value = Math.max(duskG, dawnG) * (1 - deck * 0.75);
    // The sky greys toward a cloud-lit tone; snow skies are pale, storms slate.
    const lum = (c: THREE.Color) => c.r * 0.3 + c.g * 0.55 + c.b * 0.15;
    const snowy = env.snow / Math.max(0.001, env.snow + env.rain + 0.15);
    const greyT = this.b.setRGB(0.8, 0.83, 0.88).lerp(new THREE.Color(0.94, 0.94, 0.96), snowy);
    const greyOf = (c: THREE.Color, k: number) => c.clone().lerp(greyT.clone().multiplyScalar(lum(c) * k), deck * 0.85);
    const darkK = 1 - storm * 0.5 + snowy * deck * 0.12;
    top.copy(greyOf(top, 0.95 * darkK));
    hor.copy(greyOf(hor, 1.0 * (1 - storm * 0.38)));
    this.horizon.copy(hor);
    // The deck's own colour: the sky's tone, a little darker beneath, slate in a storm.
    const base = (lum(this.a.setHex(S[i].hor)) + lum(this.a.setHex(S[i + 1].hor))) / 2;
    this.u.deckCol.value.copy(greyT).multiplyScalar(base * (0.92 - storm * 0.5)).lerp(hor, 0.15);
    this.u.shaftCol.value.copy(this.u.deckCol.value).multiplyScalar(0.9).lerp(hor, 0.25);
    this.u.rain.value = Math.min(1, env.rain * 1.2 + env.snow * 0.5) * deck;
    this.u.flash.value = env.lightning;
    this.u.flashDir.value.set(Math.sin(env.flashAz), Math.cos(env.flashAz));
    const sunY = this.u.sunDir.value.y;
    this.u.rainbow.value = env.rainbow * smoothstep(0.02, 0.1, sunY) * (1 - smoothstep(0.55, 0.7, sunY)) * (1 - night);

    // Light under cloud: the sun dims and shadows soften (more fill), storms darken.
    const sunK = clamp(1 - Math.pow(cover, 1.6) * 0.82 - storm * 0.1, 0.06, 1);
    sun.color.multiplyScalar(sunK);
    const amb = this.light.ambient.color;
    const al = lum(amb);
    amb.lerp(this.a.setRGB(al, al, al * 1.08), deck * 0.6).multiplyScalar((1 + deck * 0.15) * (1 - storm * 0.5));
    if (env.lightning > 0) amb.addScalar(env.lightning * 0.35 * (1 - night * 0.3));

    // The glow is the light's colour; the disc follows the light (the moon at night).
    this.u.sunCol.value.copy(sun.color).multiplyScalar(0.12 / Math.max(0.3, sunK));
    // Cloud colours: sunlit sides take the light's colour over white; shaded sides lean to the sky.
    const warmth = this.b.copy(sun.color).multiplyScalar(0.16);
    this.u.lit.value.setRGB(0.92, 0.9, 0.88).multiplyScalar((1 - night * 0.85) * (1 - storm * 0.35)).add(warmth);
    this.u.dim.value.copy(top).lerp(hor, 0.5).multiplyScalar(0.95 - storm * 0.25);

    // Haze: thin by day, closer at dusk and at night; fog and falling rain or snow close it right in.
    const fog = env.fog;
    // Falling snow closes the distance in more than rain does.
    const fe = Math.max(fog, env.snow * 0.75, env.rain ** 1.5 * 0.6);
    this.u.fogCol.value.copy(hor).lerp(this.a.setRGB(lum(hor), lum(hor), lum(hor) * 1.04), 0.4 * fe);
    this.fog.color.copy(fe > 0.01 ? this.u.fogCol.value : this.horizon);
    const near = lerp(260, 120, night);
    const far = lerp(4200, 2200, night) * (1 - fall * 0.55);
    // Close in geometrically, so half-fog is already properly misty.
    const kf = smoothstep(0, 0.85, fe);
    const geo = (a: number, b: number) => Math.exp(lerp(Math.log(a), Math.log(b), kf));
    this.fog.near = geo(near, 4) * (1 - fall * 0.3);
    this.fog.far = geo(far, lerp(240, 80, fog));
    this.u.fogPull.value = smoothstep(0.15, 0.85, fe) * 0.9;
    // The light in the air, for the falling rain and snow.
    airLight.setRGB(1, 1, 1).multiplyScalar(clamp(lum(hor) * 1.1 + 0.05, 0.08, 1));
    skyTint.copy(this.fog.color);

    // ---- The atmosphere for every material (fog.ts): the sky's own colours, haze and height fog ----
    const A = ATMO;
    const sd = this.u.sunDir.value;
    A[0] = sd.x;
    A[1] = sd.y;
    A[2] = sd.z;
    const sc = this.u.sunCol.value;
    A[4] = sc.r;
    A[5] = sc.g;
    A[6] = sc.b;
    const gc = this.u.glowCol.value;
    A[8] = gc.r;
    A[9] = gc.g;
    A[10] = gc.b;
    A[11] = this.u.glow.value;
    A[12] = this.u.glowDir.value.x;
    A[13] = this.u.glowDir.value.z;
    // Height fog: a little always (valleys and water hold haze), more at dawn, in mist and at night.
    const mist = Math.max(fe * 0.7, dawnG * 0.55, duskG * 0.15, night * 0.25);
    A[14] = 0.00006 + mist * 0.0009;
    A[15] = 1 / lerp(110, 45, mist);
    A[16] = hor.r;
    A[17] = hor.g;
    A[18] = hor.b;
    A[19] = -6;
    A[20] = top.r;
    A[21] = top.g;
    A[22] = top.b;
    const bc = this.u.beltCol.value;
    A[24] = bc.r;
    A[25] = bc.g;
    A[26] = bc.b;
    A[27] = this.u.fogPull.value;
    // Haze: clear close by, closing in toward the old fog's far distance (exp², so the middle distance stays legible);
    // fog and falling weather add a plain exponential veil.
    const farD = this.fog.far;
    A[28] = this.fog.near * 0.5;
    A[29] = 1.2 / farD;
    A[30] = (0.06 + kf * 2.2) / farD;
    A[31] = lerp(0.94, 1, smoothstep(0.05, 0.5, fe));

    // ---- Hemisphere light: the sky's colour from above, a warm bounce from below ----
    const ac = this.light.ambient.color;
    const sunUp = Math.max(0, sd.y);
    this.hemi.color.copy(ac).multiply(this.a.setRGB(0.86, 0.96, 1.16)).multiplyScalar(0.72);
    this.hemi.groundColor
      .copy(ac)
      .multiply(this.a.setRGB(1.12, 0.96, 0.74))
      .multiplyScalar(0.42)
      .add(this.b.copy(sun.color).multiplyScalar(0.05 * sunUp));
    this.light.ambient.intensity = 0.45;

    // ---- In a tunnel (tunnel-light.ts): the day goes, the lamps' colour takes over, each lamp a pulse as it passes ----
    outsideLight.copy(ac).multiplyScalar(0.5).add(this.b.copy(sun.color).multiplyScalar(sun.intensity * Math.max(0, sd.y) * 0.35));
    const tk = tunnelLight.k;
    if (tk > 0.001) {
      const lampC = tunnelLight.color;
      const pulse = tunnelLight.pulse;
      sun.color.lerp(this.a.copy(lampC).multiplyScalar((0.4 + pulse * 1.2) / Math.max(0.2, sun.intensity)), tk);
      ac.lerp(this.a.copy(lampC).multiplyScalar(0.38 + pulse * 0.18), tk);
      this.hemi.color.lerp(this.a.copy(lampC).multiplyScalar(0.12 + pulse * 0.08), tk);
      this.hemi.groundColor.lerp(this.a.copy(lampC).multiplyScalar(0.08), tk);
    }

    // ---- The sky cube for reflective materials, about once a second ----
    if (this.renderer && ++this.envAge > 60) {
      this.envAge = 0;
      this.envCam.update(this.renderer, this.envScene);
      (this.envRT.texture as THREE.Texture & { needsPMREMUpdate?: boolean }).needsPMREMUpdate = true;
    }
    if (this.audited++ === 600 && this.dome.parent) this.fogMissing = auditFog(this.dome.parent);
  }
  /** Draw something as it looks at another hour (`p`, as in apply), then put the hour back as it was. */
  by(p: number, target: THREE.Vector3, t: number, draw: () => void): void {
    const was = this.lastP;
    // (Not the sky's cube for shiny things: it would keep the other hour's sky for a second.)
    const age = this.envAge;
    this.envAge = -2;
    this.apply(p, target, t);
    draw();
    this.apply(was, target, t);
    this.envAge = age;
  }
  /**
   * The light and the air of a place with no sky (a special trip's cavern, trips.ts), laid over what
   * `apply` just worked out: the dome, the haze every material fades into, the key light and the fill.
   * A lamp passing the window (tunnel-light.ts) is added to the key and the fill, as in a tunnel.
   */
  indoors(o: Indoors): void {
    const u = this.u;
    u.top.value.copy(o.overhead);
    u.hor.value.copy(o.horizon);
    this.horizon.copy(o.horizon);
    u.night.value = u.moon.value = u.cover.value = u.deckAmt.value = u.rain.value = u.flash.value = u.rainbow.value = u.fogPull.value = 0;
    u.glow.value = o.glowAmount;
    u.glowCol.value.copy(o.glow);
    u.glowDir.value.set(o.glowX, 0, o.glowZ);
    u.sunCol.value.setRGB(0, 0, 0);
    u.beltCol.value.copy(o.horizon);
    this.fog.color.copy(o.horizon);
    this.fog.near = o.clear;
    this.fog.far = o.far;
    skyTint.copy(o.horizon);
    airLight.setRGB(0.5, 0.5, 0.5);
    const A = ATMO;
    A[4] = A[5] = A[6] = 0;
    A[8] = o.glow.r;
    A[9] = o.glow.g;
    A[10] = o.glow.b;
    A[11] = o.glowAmount;
    A[12] = o.glowX;
    A[13] = o.glowZ;
    A[14] = o.mist;
    A[15] = 1 / o.mistHeight;
    A[16] = A[24] = o.horizon.r;
    A[17] = A[25] = o.horizon.g;
    A[18] = A[26] = o.horizon.b;
    A[19] = o.mistY;
    A[20] = o.overhead.r;
    A[21] = o.overhead.g;
    A[22] = o.overhead.b;
    A[27] = 0;
    A[28] = o.clear;
    A[29] = 1.2 / o.far;
    A[30] = 0.05 / o.far;
    A[31] = 0.97;
    const L = this.light;
    L.night = o.night;
    const k = tunnelLight.k;
    const lamp = tunnelLight.color;
    const sun = L.sun;
    sun.intensity = Math.PI;
    sun.color.copy(o.key).lerp(this.a.copy(lamp).multiplyScalar(0.25 + tunnelLight.pulse * 0.6), k);
    sun.position.copy(sun.target.position).addScaledVector(o.keyDir, 160);
    A[0] = o.keyDir.x;
    A[1] = o.keyDir.y;
    A[2] = o.keyDir.z;
    const ac = L.ambient.color.copy(o.fill).lerp(this.a.copy(lamp).multiplyScalar(0.3 + tunnelLight.pulse * 0.16), k);
    this.hemi.color.copy(ac).multiplyScalar(0.7);
    this.hemi.groundColor.copy(ac).multiplyScalar(0.35);
    outsideLight.copy(ac);
  }
  /** ShaderMaterials found without the atmosphere uniform (checked once, ten seconds in). */
  fogMissing: string[] = [];

  get night(): number {
    return this.light.night;
  }
}
