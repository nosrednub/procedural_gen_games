// Under the sea: the light. On the beach it is the sky's own; as the water closes over the car it becomes the
// water's, each place with its colours, and the net of light the waves throw down plays over everything, the
// cabin and the child's arms among it (trip-sea-air.ts for the world, `FINISH` here for the cabin).
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../engine/rng';
import { tunnelLight } from './tunnel-light';
import { VEH_SHARED } from './vehicle-mat';
import { TRIP } from './trip-mat';
import { AIR, NET_GLSL, NET_TILE, setAir } from './trip-sea-air';
import { seaMats } from './trip-sea-mat';
import { SEA, SHORE, type PlaceKind, type SeaPlan } from './trip-sea-plan';
import type { Indoors, Sky } from './sky';
import type { CarView } from './land';
import type { Route } from './route';

const c = (h: number) => new THREE.Color(h);
interface Water {
  /** The water's colour level with the eye, looking up, and looking down. */
  level: THREE.Color;
  above: THREE.Color;
  below: THREE.Color;
  /** The light on things: from above, from below, and from the sun's side. */
  up: THREE.Color;
  down: THREE.Color;
  key: THREE.Color;
  gold: number;
  net: number;
  clear: number;
  far: number;
}
const WATER: Record<PlaceKind, Water> = {
  beach: { level: c(0x44bccc), above: c(0x9ae6e2), below: c(0x3aa0a8), up: c(0xd0f0ee), down: c(0x8fb0a8), key: c(0xfff2c8), gold: 0.22, net: 1, clear: 9, far: 170 },
  coral: { level: c(0x2ca4c8), above: c(0x7cd8e0), below: c(0x2a7cac), up: c(0xc4ecf0), down: c(0x7c94b4), key: c(0xfff0c4), gold: 0.2, net: 1, clear: 11, far: 200 },
  kelp: { level: c(0x3aa08c), above: c(0x9cd8a4), below: c(0x2a6c6c), up: c(0xbce0c0), down: c(0x5c8078), key: c(0xffeeb0), gold: 0.42, net: 0.8, clear: 7, far: 120 },
  city: { level: c(0x2c88bc), above: c(0x6cc4d8), below: c(0x28689c), up: c(0xb4dce8), down: c(0x647ca0), key: c(0xfff0cc), gold: 0.3, net: 0.7, clear: 18, far: 330 },
  wreck: { level: c(0x2f8498), above: c(0x70bcb8), below: c(0x245f80), up: c(0xa8d4d4), down: c(0x587890), key: c(0xf4e8bc), gold: 0.26, net: 0.65, clear: 12, far: 190 },
  edge: { level: c(0x1f6cc0), above: c(0x64c0e4), below: c(0x081f64), up: c(0xb4dcf4), down: c(0x587cb0), key: c(0xfff4d4), gold: 0.16, net: 0.8, clear: 20, far: 330 },
  jelly: { level: c(0x26408c), above: c(0x3a70b0), below: c(0x141f58), up: c(0x7c98d0), down: c(0x4c5498), key: c(0xa8c4ec), gold: 0.03, net: 0.25, clear: 12, far: 220 },
};
const COLS = ['level', 'above', 'below', 'up', 'down', 'key'] as const;
const NUMS = ['gold', 'net', 'clear', 'far'] as const;

/** On the beach: what the sky throws on the sand. */
const SKY = { horizon: c(0xc4e6ee), overhead: c(0x4a9ad8) };
const DAY = { up: c(0xd4e4f4), down: c(0xb09c78), key: c(0xfff0cc) };

/** The net of light on the painted cabin, the child's arms and legs (compose.ts `finishWith`): `c` is the picture, `r` where in it (reference px), `k` how much of it is the car's inside. */
export const FINISH = {
  uniforms: { uSeaNet: { value: new THREE.Vector4(0, 0, 0, 0) } },
  pars: /* glsl */ `
  uniform vec4 uSeaNet; // how strong, the clock, how far the light has slid
  ${NET_GLSL}`,
  body: /* glsl */ `
    if (uSeaNet.x > 0.0) {
      // (It falls through the windows: strongest by the door and the arm, faint at the roof and the far seat.)
      vec2 q = vec2(r.x + r.y * 0.35, r.y * 1.25 - r.x * 0.2) / 165.0;
      float a = seaNet(q + vec2(uSeaNet.z, uSeaNet.z * 0.3), uSeaNet.y);
      float w = fwidth(a) + 0.012;
      float line = smoothstep(0.5 - w, 0.5 + w, a) * 0.6 + smoothstep(0.42 - w, 0.42 + w, a) * 0.4;
      float reach = 0.35 + 0.65 * smoothstep(1000.0, 200.0, length((r - vec2(820.0, 420.0)) * vec2(1.0, 1.25)));
      c *= 1.0 + inCar * uSeaNet.x * reach * line * vec3(0.9, 1.0, 0.85);
    }`,
};

export class SeaLight {
  private now: Water = { ...WATER.beach, level: c(0), above: c(0), below: c(0), up: c(0), down: c(0), key: c(0) };
  private o: Indoors = { horizon: c(0), overhead: c(0), glow: c(0), glowAmount: 0, glowX: 1, glowZ: 0, clear: 40, far: 800, mist: 0, mistHeight: 30, mistY: -60, key: c(0), keyDir: new THREE.Vector3(0, 1, 0), fill: c(0), night: 0 };
  private dir = new THREE.Vector3();
  private T = c(0);
  /** Lights by the road going past the window (a lantern, a jellyfish), set each frame: colour times strength. */
  readonly passing = c(0);
  /** 0 on the beach .. 1 right under (the child's eye). */
  under = 0;
  private shore: { x: number; z: number; fx: number; fz: number };
  /** How far off anything can still be told from the water (m). */
  reach = 900;
  constructor(private plan: SeaPlan, private route: Route) {
    const p = route.at(SHORE);
    this.shore = { x: p.x, z: p.z, fx: Math.cos(p.h), fz: Math.sin(p.h) };
  }

  private waterAt(s: number): Water {
    const m = this.plan.mix(s, 110);
    const A = WATER[m.a.kind], B = WATER[m.b.kind], out = this.now;
    for (const k of COLS) out[k].copy(A[k]).lerp(B[k], m.k);
    for (const k of NUMS) out[k] = lerp(A[k], B[k], m.k);
    return out;
  }

  apply(sky: Sky, car: CarView, t: number, wide: boolean): void {
    const { o, T } = this;
    const a = this.waterAt(car.s);
    const top = SEA - this.route.roadY(car.s);
    // (The child's eye is 1.2 m over the road.)
    const u = (this.under = smoothstep(0.7, 2.1, top));
    const fx = Math.cos(car.h), fz = Math.sin(car.h);
    const L = sky.light;
    const skyHor = this.a.copy(SKY.horizon), skyTop = this.b.copy(SKY.overhead);
    const sun = this.d.copy(L.sun.color).multiplyScalar(L.sun.intensity / Math.PI);
    const fill = this.e.copy(L.ambient.color);
    this.dir.copy(L.sun.position).sub(L.sun.target.position).normalize();
    // The sun under water stands high, a little ahead and out on the child's side.
    o.keyDir.set(fx * 0.3 - fz * 0.55, 0.78, fz * 0.3 + fx * 0.55).normalize();
    o.keyDir.lerp(this.dir, 1 - u).normalize();
    o.key.copy(sun).lerp(T.copy(a.key).multiplyScalar(0.72), u);
    o.fill.copy(fill).lerp(T.copy(a.up).multiplyScalar(0.95), u);
    o.horizon.copy(skyHor).lerp(a.level, u);
    o.overhead.copy(skyTop).lerp(a.above, u);
    o.clear = 40;
    o.far = 900;
    if (sky.light.sun.castShadow) sky.light.sun.castShadow = false;
    // ---- The cabin: the water's light comes in with the water ----
    const TL = tunnelLight;
    TL.owner = -2;
    TL.roof = 1;
    TL.color.copy(a.level).lerp(a.above, 0.6).lerp(T.setRGB(0.9, 1, 1), 0.35).multiplyScalar(2.2);
    const pass = Math.max(this.passing.r, this.passing.g, this.passing.b);
    TL.k = 0.26 * u;
    TL.pulse = 0;
    if (pass > 0.01) {
      TL.color.lerp(T.copy(this.passing).multiplyScalar(1 / pass), clamp(pass, 0, 1));
      TL.pulse = Math.min(1, pass);
      TL.sweep = 900;
    }
    sky.indoors(o);
    sky.dome.visible = top < 4;
    // ---- The water, for every material (trip-sea-air.ts) ----
    setAir(0, o.keyDir, top);
    setAir(1, a.level, t);
    setAir(2, a.above, a.net * smoothstep(-0.5, 1.5, top));
    AIR[12] = ((car.x % NET_TILE) + NET_TILE) % NET_TILE;
    AIR[13] = ((car.z % NET_TILE) + NET_TILE) % NET_TILE;
    // (Where trip-sea-air.ts atmoAir comes to 0.985. Over the water, the whole bay.)
    this.reach = top > 4 ? a.clear + a.far * 1.55 : 900;
    AIR[14] = a.clear;
    AIR[15] = 1.2 / a.far;
    setAir(4, skyHor, clamp(car.speed / 9, 0.1, 1));
    setAir(5, skyTop, a.gold);
    setAir(6, a.below, 0);
    AIR[28] = fx;
    AIR[29] = fz;
    AIR[31] = 1;
    (seaMats().top.uniforms.uShore.value as THREE.Vector4).set(this.shore.x - car.x, this.shore.z - car.z, this.shore.fx, this.shore.fz);
    // ---- What things are lit by ----
    TRIP.uTime.value = t;
    TRIP.uUp.value.copy(DAY.up).lerp(T.copy(a.up).multiplyScalar(0.8), u);
    TRIP.uDown.value.copy(DAY.down).lerp(a.down, u);
    TRIP.uKey.value.copy(DAY.key).lerp(a.key, u).multiplyScalar(0.75);
    // (Things are lit from over the child's shoulder, whatever side the water is golden on: it is their near side that is seen.)
    TRIP.uKeyDir.value.set(fx * -0.22 + fz * 0.52, 0.76, fz * -0.22 - fx * 0.52).normalize();
    TRIP.uCar.value.set(fx, fz, 0);
    TRIP.uPx.value = 560;
    TRIP.uNear.value = wide ? 4.5 : 0;
    FINISH.uniforms.uSeaNet.value.set(0.5 * a.net * u, t * 0.3, t * 0.05, 0);
    VEH_SHARED.uNight.value = 0;
    car.night = 0;
  }
  private a = c(0);
  private b = c(0);
  private d = c(0);
  private e = c(0);
}
