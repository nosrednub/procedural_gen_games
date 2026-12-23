// Under the mountain: the light. There is no day here: each place has its own air (what the far rock fades
// into, which is most of the light there is), its own fill and key, and the lamps by the road light the
// cabin and the arm as they pass, by the same road a tunnel's do (tunnel-light.ts).
import * as THREE from 'three';
import { lerp, smoothstep, clamp } from '../../engine/rng';
import { tunnelLight } from './tunnel-light';
import { VEH_SHARED } from './vehicle-mat';
import { clock } from './weather';
import { env } from './env';
import { TRIP } from './trip-mat';
import type { Indoors, Sky } from './sky';
import type { CarView } from './land';
import type { CavernPlan, PlaceKind } from './trip-cavern-plan';
import type { Route } from './route';
import { ROAD_LINES, POST, GOLD, bored, edge } from './trip-cavern-road';

const c = (h: number) => new THREE.Color(h);
interface Air {
  horizon: THREE.Color;
  overhead: THREE.Color;
  glow: THREE.Color;
  glowAmount: number;
  clear: number;
  far: number;
  mist: number;
  /** The light on things: from above, from below, and from the key's side. */
  up: THREE.Color;
  down: THREE.Color;
  key: THREE.Color;
  /** How much of the light in the cabin is the lamps' (the rest is the place's own). */
  lamp: number;
}
const AIR: Record<PlaceKind | 'bore', Air> = {
  bore: { horizon: c(0x6b4a34), overhead: c(0x3a2a30), glow: GOLD.clone(), glowAmount: 0, clear: 40, far: 420, mist: 0, up: c(0x6a5a5c), down: c(0x55423a), key: c(0x5a4a44), lamp: 0.95 },
  down: { horizon: c(0x6b4a34), overhead: c(0x3a2a30), glow: GOLD.clone(), glowAmount: 0, clear: 40, far: 420, mist: 0, up: c(0x6a5a5c), down: c(0x55423a), key: c(0x5a4a44), lamp: 0.95 },
  hall: { horizon: c(0x4f93a8), overhead: c(0x3d4a86), glow: c(0xffb45c), glowAmount: 0.55, clear: 30, far: 900, mist: 0.0009, up: c(0x7fa6c0), down: c(0x3c5478), key: c(0x9ec4cc), lamp: 0.35 },
  city: { horizon: c(0x6a6a9a), overhead: c(0x35346e), glow: c(0xffa24a), glowAmount: 0.5, clear: 60, far: 900, mist: 0.0005, up: c(0x7c7aa8), down: c(0x6a5468), key: c(0xa88c8c), lamp: 0.45 },
  crystal: { horizon: c(0x6b58a8), overhead: c(0x4a3a8c), glow: c(0x7fd8e8), glowAmount: 0.2, clear: 20, far: 380, mist: 0, up: c(0x9a86c8), down: c(0x5a4c90), key: c(0x9fd0e0), lamp: 0.2 },
  lake: { horizon: c(0x2f6f90), overhead: c(0x22366e), glow: c(0x9fe8e0), glowAmount: 0.15, clear: 40, far: 620, mist: 0.002, up: c(0x5f8fb0), down: c(0x2c4a70), key: c(0x7fb8c0), lamp: 0.35 },
  garden: { horizon: c(0x3f8f86), overhead: c(0x33507e), glow: c(0xb8f0a0), glowAmount: 0.2, clear: 25, far: 460, mist: 0.0012, up: c(0x86c0a8), down: c(0x3f6a70), key: c(0xa8d8b0), lamp: 0.2 },
};
const COLS = ['horizon', 'overhead', 'glow', 'up', 'down', 'key'] as const;
const NUMS = ['glowAmount', 'clear', 'far', 'mist', 'lamp'] as const;

export class CavernLight {
  private now: Air = { ...AIR.down, horizon: c(0), overhead: c(0), glow: c(0), up: c(0), down: c(0), key: c(0) };
  private o: Indoors = { horizon: c(0), overhead: c(0), glow: c(0), glowAmount: 0, glowX: 1, glowZ: 0, clear: 40, far: 800, mist: 0, mistHeight: 30, mistY: -60, key: c(0), keyDir: new THREE.Vector3(0, 1, 0), fill: c(0), night: 0.52 };
  /** Light from the things going by the window (a crystal, a mushroom), set by the parts each frame: colour times strength. */
  readonly passing = new THREE.Color(0, 0, 0);
  constructor(private plan: CavernPlan, private route: Route, private scene: THREE.Scene) {}

  /** The air at s: a passage's, or the hall's, blended through the mouth (the hall's air is seen from well inside the passage). */
  private airAt(s: number): Air {
    const p = this.plan.placeAt(s);
    const out = this.now;
    const at = (k: PlaceKind | 'bore', w: number, first: boolean) => {
      const a = AIR[k];
      for (const n of COLS) first ? out[n].copy(a[n]) : out[n].lerp(a[n], w);
      for (const n of NUMS) out[n] = first ? a[n] : lerp(out[n], a[n], w);
    };
    const next = this.plan.places[p.i + 1];
    at(p.kind, 1, true);
    if (p.kind === 'hall') {
      // Straight on into the city: its air comes in through the gap.
      if (next) at(next.kind, smoothstep(p.b - 140, p.b + 90, s), false);
    } else if (p.kind !== 'down') {
      at('bore', smoothstep(p.b - 6, p.b + 26, s), false);
    }
    if (next && p.kind !== 'hall') at(next.kind, smoothstep(next.a - 55, next.a - 4, s), false);
    return out;
  }

  apply(sky: Sky, car: CarView, t: number): void {
    const { plan, route } = this;
    const s = car.s;
    const a = this.airAt(s);
    const o = this.o;
    const p = plan.placeAt(s);
    o.horizon.copy(a.horizon);
    o.overhead.copy(a.overhead);
    o.glow.copy(a.glow);
    o.glowAmount = a.glowAmount;
    o.clear = a.clear;
    o.far = a.far;
    o.mist = a.mist;
    // The warm glow in the haze: toward the city from the great cavern, over the middle of the hall elsewhere.
    const to = p.kind === 'hall' ? route.at(p.b + 260) : route.worldOf(Math.min(p.b, s + 160), 120, W);
    const gx = to.x - car.x, gz = to.z - car.z;
    const gl = Math.hypot(gx, gz) || 1;
    o.glowX = gx / gl;
    o.glowZ = gz / gl;
    o.mistY = (Number.isNaN(p.water) ? p.level - 40 : p.water) - route.roadY(s);
    // The key light: from the open side, above and a little ahead.
    const h = car.h;
    const fx = Math.cos(h), fz = Math.sin(h), rx = -Math.sin(h), rz = Math.cos(h);
    o.keyDir.set(fx * 0.25 + rx * 0.62, 0.74, fz * 0.25 + rz * 0.62).normalize();
    o.key.copy(a.key).multiplyScalar(0.55);
    o.fill.copy(a.up).multiplyScalar(0.9);
    // ---- The lamps going by ----
    const inBore = bored(plan, s);
    const cable = !inBore && edge(plan, p, s) === 'cable';
    const step = inBore ? ROAD_LINES.FRAME : POST;
    const ph = (s + 0.3) / step;
    const f = ph - Math.floor(ph);
    const dd = Math.min(f, 1 - f) * step;
    let pulse = inBore || cable ? Math.exp(-(dd * dd) / 6) : 0;
    if (cable) {
      const m = Math.abs(f - 0.5) * step;
      pulse = Math.max(pulse, 0.6 * Math.exp(-(m * m) / 10));
    }
    const TL = tunnelLight;
    TL.owner = -2;
    TL.roof = 1;
    TL.color.copy(GOLD);
    const pass = Math.max(this.passing.r, this.passing.g, this.passing.b);
    if (pass > 0.01) {
      // Something else that glows is nearer: its colour takes over.
      const k = clamp(pass / (pass + pulse * 0.8 + 0.05), 0, 1);
      TL.color.lerp(W3.copy(this.passing).multiplyScalar(1 / pass), k);
      pulse = Math.max(pulse, Math.min(1, pass));
    }
    TL.k = Math.min(1, a.lamp + pulse * 0.35 * (1 - a.lamp));
    TL.pulse = pulse;
    TL.sweep = -260 + (1 - f) * 1860;
    if (pass > pulse * 0.9) TL.sweep = 900;
    sky.indoors(o);
    sky.dome.visible = false;
    (this.scene.background as THREE.Color).copy(o.horizon).lerp(o.overhead, 0.25);
    // ---- The rock's materials ----
    TRIP.uTime.value = t;
    TRIP.uUp.value.copy(a.up);
    TRIP.uDown.value.copy(a.down);
    TRIP.uKey.value.copy(a.key).multiplyScalar(0.8);
    TRIP.uKeyDir.value.copy(o.keyDir);
    TRIP.uCar.value.set(fx, fz, 1);
    VEH_SHARED.uNight.value = 1;
    car.night = o.night;
  }

  /** The clock the glass and the air go by, and the still weather (skylife.ts does this on the open road). */
  tick(dt: number, speed: number): void {
    clock.t += dt;
    clock.speed = speed;
    env.rain = env.snow = env.fog = env.wet = env.cover = env.storm = env.lightning = env.rainbow = env.snowCover = env.roadSnow = env.caution = 0;
    env.wind = 0.12;
    env.season = 1.3;
    env.weather = 'clear';
    const want = env.windowUser === 1 ? 1 : 0;
    env.windowWant = want;
    env.window = clamp(env.window + clamp(want - env.window, -dt / 2.6, dt / 2.6), 0, 1);
  }
}
const W = { x: 0, z: 0 };
const W3 = new THREE.Color();
