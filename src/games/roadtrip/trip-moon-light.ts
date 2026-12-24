// On the moon: the light. A warm dusk on the mountain, the white of the cloud, and from there one hard sun low over
// the child's far shoulder, the same for everything and never moving, with the Earth's blue in every shadow. The
// Earth itself: first all there is below the ramp, then a ball falling away, and at last a lamp in the sky by the
// child's window, which sinks and sets as the road goes round to the far side.
import * as THREE from 'three';
import { clamp, lerp, smoothstep, RNG } from '../../engine/rng';
import { tunnelLight } from './tunnel-light';
import { VEH_SHARED } from './vehicle-mat';
import { TRIP, U } from './trip-mat';
import { AIR, setAir } from './trip-moon-air';
import { MOON_U, moonMats } from './trip-moon-mat';
import { DUST } from './trip-moon-ground';
import { CLOUD, DOWN, SUN, TOP, type MoonPlan, type PlaceKind } from './trip-moon-plan';
import { through } from './trip-plan';
import type { Indoors, Sky } from './sky';
import type { CarView } from './land';

const c = (h: number) => new THREE.Color(h);
const DEG = Math.PI / 180;
interface Lit {
  /** What fills the shadows from above and from below, the sun as it reaches the ground, and as it reaches the road and the car (a canyon's is in shade). */
  up: THREE.Color;
  down: THREE.Color;
  key: THREE.Color;
  car: number;
  /** The Milky Way, the far hills. */
  milk: number;
  hills: number;
}
const LIT: Record<PlaceKind, Lit> = {
  up: { up: c(0x6a78b8), down: c(0x5a548c), key: c(0xfff2e0), car: 1, milk: 0.5, hills: 1 },
  plain: { up: c(0x6a78b8), down: c(0x5c5890), key: c(0xfff2e0), car: 1, milk: 0.3, hills: 1 },
  landing: { up: c(0x6e78b4), down: c(0x685c88), key: c(0xfff0d8), car: 1, milk: 0.3, hills: 1 },
  town: { up: c(0x6474b4), down: c(0x5e5890), key: c(0xffeede), car: 0.9, milk: 0.35, hills: 1 },
  canyon: { up: c(0x7e84b8), down: c(0x6c6698), key: c(0xe8e0ff), car: 0.3, milk: 0.6, hills: 0 },
  far: { up: c(0x6676b8), down: c(0x565a98), key: c(0xdadcf2), car: 0.42, milk: 1.15, hills: 1 },
};
const DUSK = { horizon: c(0xf0a884), overhead: c(0x35407c), glow: c(0xffc078), cloud: c(0xecd2d0), key: c(0xffb884), up: c(0xb0a4cc), down: c(0xa88894) };
/** How the Earth and the moon stand on the way up: at road position s, how wide (half, degrees) and how high (degrees). */
type Key = [number, number][];
const EARTH_A: Key = [[340, 88], [420, 78], [520, 55], [600, 30], [680, 20], [760, 16], [960, 12.5]];
const EARTH_E: Key = [[340, -90], [420, -78], [520, -46], [600, -17], [680, 3], [760, 10], [960, 15]];
const EARTH_Z: Key = [[340, 75], [600, 64], [960, 60]];
const MOON_A: Key = [[0, 5], [340, 7], [480, 14], [600, 26], [680, 45], [760, 72], [900, 88.5]];
const MOON_E: Key = [[0, 24], [200, 19], [340, 14], [480, 8], [600, -13], [680, -38], [760, -68], [900, -90]];
const MOON_Z: Key = [[0, 46], [200, 38], [340, 25], [480, 24]];
const HIGH = 15;

export class MoonLight {
  private o: Indoors = { horizon: c(0), overhead: c(0), glow: c(0), glowAmount: 0, glowX: 1, glowZ: 0, clear: 400, far: 9000, mist: 0, mistHeight: 30, mistY: -60, key: c(0), keyDir: new THREE.Vector3(0, 1, 0), fill: c(0), night: 0 };
  private T = c(0);
  private S = c(0);
  private up = c(0);
  private down = c(0);
  private key = c(0);
  private v = new THREE.Vector3();
  readonly sun: THREE.Vector3;
  /** 1 on the mountain .. 0 among the stars; 0 on Earth .. 1 where things weigh little. */
  dusk = 1;
  space = 0;
  /** How high the Earth stands (degrees). */
  earth = HIGH;
  /** Lights by the road going past the window, set each frame: colour times strength. */
  readonly passing = c(0);
  /** The dust's colour in the sun. */
  readonly dust = c(0);
  constructor(private plan: MoonPlan) {
    const a = plan.sunAz;
    this.sun = new THREE.Vector3(Math.cos(a) * Math.cos(SUN.el), Math.sin(SUN.el), Math.sin(a) * Math.cos(SUN.el));
  }
  private dir(az: number, el: number): THREE.Vector3 {
    const a = this.plan.mean + az * DEG, e = el * DEG;
    return this.v.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
  }
  /** How high the Earth stands at s: it sets on the far side, and rises again when that is behind. */
  private high(s: number): number {
    if (s < 960) return through(EARTH_E, s);
    const p = this.plan.placeAt(s), u = (s - p.s0) / (p.s1 - p.s0);
    if (p.kind === 'far') return lerp(HIGH, -17, smoothstep(0.04, 0.42, u));
    const before = this.plan.places[p.i - 1];
    return before?.kind === 'far' ? lerp(-17, HIGH, smoothstep(0, 0.3, u)) : HIGH;
  }

  apply(sky: Sky, car: CarView, t: number, wide: boolean): void {
    const { o, T, S, plan, up, down, key } = this;
    const s = car.s;
    const m = plan.mix(s, 110), A = LIT[m.a.kind], B = LIT[m.b.kind], k = m.k;
    const dusk = (this.dusk = 1 - smoothstep(CLOUD.from + 18, CLOUD.out - 16, s));
    const space = (this.space = smoothstep(CLOUD.out - 30, TOP - 60, s));
    const white = smoothstep(CLOUD.from - 4, CLOUD.from + 18, s) * smoothstep(CLOUD.out + 8, CLOUD.out - 16, s);
    up.copy(A.up).lerp(B.up, k).lerp(DUSK.up, dusk);
    down.copy(A.down).lerp(B.down, k).lerp(DUSK.down, dusk);
    key.copy(A.key).lerp(B.key, k).multiplyScalar(1.15).lerp(T.copy(DUSK.key).multiplyScalar(0.85), dusk);
    const onCar = lerp(lerp(A.car, B.car, k), 0.8, dusk) * (1 - 0.6 * white);
    // ---- The road, the cabin, the arms ----
    o.keyDir.copy(this.sun);
    o.key.copy(key).multiplyScalar(onCar * 0.92);
    o.fill.copy(up).multiplyScalar(1.05).lerp(DUSK.cloud, white * 0.6);
    o.horizon.copy(DUSK.horizon).multiplyScalar(dusk).lerp(DUSK.cloud, white);
    o.overhead.copy(DUSK.overhead).multiplyScalar(dusk).lerp(DUSK.cloud, white);
    if (sky.light.sun.castShadow) sky.light.sun.castShadow = false;
    const TL = tunnelLight, pass = Math.max(this.passing.r, this.passing.g, this.passing.b);
    TL.owner = -2;
    TL.roof = 1;
    TL.k = 0.16 * (1 - dusk) + 0.12 * white;
    TL.color.copy(up).multiplyScalar(2.4).lerp(DUSK.cloud, white);
    TL.pulse = 0;
    if (pass > 0.01) {
      TL.color.lerp(T.copy(this.passing).multiplyScalar(1 / pass), clamp(pass, 0, 1));
      TL.pulse = Math.min(1, pass);
      TL.sweep = 900;
    }
    sky.indoors(o);
    sky.dome.visible = false;
    // ---- The sky, and what the distance does (trip-moon-air.ts) ----
    setAir(0, this.sun, t);
    const el = (this.earth = this.high(s));
    const ea = through(EARTH_A, s), ez = through(EARTH_Z, s);
    setAir(1, this.dir(ez, el), s < CLOUD.from ? 0 : 1 / Math.sin(ea * DEG));
    const ma = through(MOON_A, s);
    setAir(2, this.dir(through(MOON_Z, s), through(MOON_E, s)), s > DOWN ? 0 : 1 / Math.sin(ma * DEG));
    // (The far end of the ramp is not there yet; it comes together as the car comes on.)
    const land = (MOON_U.uLand.value = smoothstep(730, 850, s));
    const far = s > DOWN ? 1e6 : dusk > 0.5 ? 620 : lerp(Math.max(140, (DOWN - s) * 0.95), 900, land);
    AIR[12] = far * 0.72;
    AIR[13] = far;
    AIR[14] = white;
    // (Up on the ramp the Earth's own roundness; on the moon, a small world's.)
    AIR[15] = lerp(lerp(0, 1.4e-4, smoothstep(CLOUD.out, 520, s) * (1 - land)), 1 / 11000, land);
    MOON_U.uDeck.value = 1 - smoothstep(420, 540, s);
    setAir(4, DUSK.horizon, dusk);
    setAir(5, DUSK.overhead, lerp(A.milk, B.milk, k) * (1 - dusk));
    setAir(6, DUSK.cloud, dusk * 0.00125 + white * 0.03);
    setAir(7, DUSK.glow, s < 700 ? 0 : land * lerp(A.hills, B.hills, k));
    // ---- What things are lit by ----
    TRIP.uTime.value = t;
    TRIP.uUp.value.copy(up);
    TRIP.uDown.value.copy(down);
    TRIP.uKey.value.copy(key);
    TRIP.uKeyDir.value.copy(this.sun);
    TRIP.uCar.value.set(Math.cos(car.h), Math.sin(car.h), 0);
    TRIP.uPx.value = 560;
    TRIP.uNear.value = wide ? 4.5 : 0;
    // Shadows lie in the same tone as ground that faces away: the dust's colour under the fill alone.
    S.copy(DUST[m.a.kind][0]).lerp(DUST[m.b.kind][0], k);
    MOON_U.uShade.value.copy(S).multiply(T.copy(up).lerp(down, 0.08)).multiplyScalar(0.96);
    this.dust.copy(S).multiply(T.copy(key).multiplyScalar(0.85).add(up));
    MOON_U.uHills.value.copy(S).multiply(T.copy(key).multiplyScalar(0.72).add(up)).multiplyScalar(0.94);
    VEH_SHARED.uNight.value = 0;
    car.night = 0;
  }
}

// ---- The stars: one draw. Hidden where the Earth or the moon is before them ----
const STAR_VERT = /* glsl */ `
  uniform vec4 fogAtmo[8];
  uniform float uPx;
  attribute vec4 aStar; // size, warmth, how bright, when it shows as the dusk goes
  varying vec4 vC;
  float cover(vec3 rd, vec4 b) {
    if (b.w <= 1.0) return 0.0;
    float m = dot(rd, b.xyz);
    return step(0.0, m) * step((1.0 - m * m) * b.w * b.w, 1.0);
  }
  void main() {
    vec3 rd = normalize(position);
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * rd * 100.0, 1.0);
    gl_Position.z = gl_Position.w * 0.99999;
    float a = aStar.z * smoothstep(0.55, 1.0, 1.0 - fogAtmo[4].w + 0.45 * step(0.9, aStar.z) * step(0.25, rd.y)) * (1.0 - fogAtmo[3].z);
    a *= (1.0 - cover(rd, fogAtmo[1])) * (1.0 - cover(rd, fogAtmo[2]));
    if (fogAtmo[7].w > 0.0) a *= smoothstep(0.01, 0.05, rd.y);
    vC = vec4(mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.84, 0.62), aStar.y), a);
    gl_PointSize = aStar.x * max(1.0, uPx / 560.0);
    if (a < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const STAR_FRAG = /* glsl */ `
  varying vec4 vC;
  void main() {
    vec2 q = abs(gl_PointCoord - 0.5) * 2.0;
    // (The big ones have four short rays, as stars are drawn.)
    float r = min(length(q), 0.36 + max(q.x, q.y) * 0.4 + min(q.x, q.y) * 5.0);
    float a = 1.0 - smoothstep(0.55, 0.95, r);
    if (a < 0.02) discard;
    gl_FragColor = vec4(vC.rgb * vC.a * a, 1.0);
  }`;
export function stars(): THREE.Points {
  const rng = new RNG(8191), n = 2300, pos = new Float32Array(n * 3), a = new Float32Array(n * 4);
  // (Thicker along the Milky Way.)
  const B = new THREE.Vector3(-0.655, 0.734, 0.178), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    do v.set(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1));
    while (v.lengthSq() > 1 || v.lengthSq() < 0.01 || (v.normalize(), rng.next() > 0.45 + 0.55 * Math.exp(-((v.dot(B) / 0.24) ** 2))));
    const big = Math.pow(rng.next(), 9);
    pos.set([v.x, v.y, v.z], i * 3);
    a.set([1.6 + 6.5 * big, rng.next() ** 2, 0.3 + 0.5 * rng.next() + 0.6 * big, 0], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aStar', new THREE.BufferAttribute(a, 4));
  const o = new THREE.Points(g, new THREE.ShaderMaterial({ name: 'moon-stars', uniforms: U(), vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  o.frustumCulled = false;
  o.renderOrder = 1.5;
  return o;
}
/** The sky's shell: the last of the solid things to be drawn, so that only what shows of it costs anything. */
export function shell(): THREE.Mesh {
  const o = new THREE.Mesh(new THREE.SphereGeometry(900, 20, 14), moonMats().sky);
  o.frustumCulled = false;
  o.renderOrder = 1;
  return o;
}
