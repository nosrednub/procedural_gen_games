// One little diorama: a whole small world built with the same machinery as the
// scenes (its own THREE.Scene, PixelCamera with bounds, DayCycle, Lamps, Shared,
// World, and a single-chunk Chunks so the director runs it). The gallery makes
// twelve of these and draws them into the boxes of one low-res frame.
import * as THREE from 'three';
import { RNG, Noise2D, makeNoise2D, hash3, smoothstep } from '../engine/rng';
import { PixelCamera, DayCycle, Drift, Lamps, LightKey, OFF } from '../engine/kit';
import { Chunks, Chunk } from '../engine/chunks';
import { World, Shared, ActivityDef, Activity, Rect, Obstacle } from '../engine/world';

/** Every diorama lives in one chunk of this size; its stage is a smaller rectangle in the middle. */
export const S = 36;
/** The middle of the chunk: dioramas are laid out around (C, C). */
export const C = 18;

/** What a diorama's builder gets: the chunk to fill, plus the diorama itself. */
export interface Kit {
  c: Chunk;
  rng: RNG;
  noise: Noise2D;
  d: Diorama;
}

export interface Spec {
  title: string;
  /** Interiors: warm indoor light keys, no snowfall, the view grows toward the front only. */
  indoor?: boolean;
  /** Where in its day this box sits (0..1 on its light keys), and how far it drifts either side. */
  time: number;
  swing?: number;
  /** People wanted on screen (the director's target). */
  people: number;
  /** The rectangle that must always be visible (world units, around C). Default 16 x 15. */
  core?: Rect;
  /** Where activities may be placed (the director keeps new ones inside). */
  area?: Rect;
  /** Activities to start with (default 1). */
  opening?: number;
  /** How long things people made stay after they leave, before they melt away (s). */
  linger?: number;
  /** How leftovers go: snow melts down (default); other things go a piece at a time. */
  tidy?: 'melt' | 'pieces';
  /** Snowfall density (0 = none). */
  snow?: number;
  /** Scene background (beyond the ground: only seen through gaps). */
  sky?: number;
  pool(): ActivityDef[];
  build(k: Kit): void;
  /** Per-frame extras (smoke, flames...). */
  frame?(dt: number, t: number, d: Diorama): void;
}

// ---- Light keys ---------------------------------------------------------------------------

/** Outdoors (the winter clearing's day): afternoon 0, sunset 0.18, night 0.27-0.55, dawn 0.63, midday 0.82. */
export const OUT_KEYS: LightKey[] = [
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

/**
 * Indoors: daylight through a window on our side (so shadows fall toward the
 * back wall, like lamplight), then a long warm night carried by the lamps and
 * the fire. Day 0..0.3, dusk 0.35, night 0.45-0.85, dawn 0.95.
 */
export const IN_KEYS: LightKey[] = [
  { t: 0.0, el: 40, az: -35, sun: [0.58, 0.48, 0.34], amb: [0.42, 0.34, 0.28], night: 0 },
  { t: 0.28, el: 30, az: -55, sun: [0.62, 0.42, 0.26], amb: [0.36, 0.28, 0.24], night: 0.15 },
  { t: 0.38, el: 24, az: -65, sun: OFF, amb: [0.17, 0.13, 0.11], night: 0.75 },
  { t: 0.45, el: 40, az: -30, sun: OFF, amb: [0.11, 0.085, 0.075], night: 1 },
  { t: 0.85, el: 40, az: -30, sun: OFF, amb: [0.11, 0.085, 0.075], night: 1 },
  { t: 0.93, el: 30, az: -25, sun: OFF, amb: [0.2, 0.15, 0.13], night: 0.6 },
  { t: 1.0, el: 40, az: -35, sun: [0.58, 0.48, 0.34], amb: [0.42, 0.34, 0.28], night: 0 },
];

// ---- Shared stage helpers ---------------------------------------------------------------------

/** Obstacles that belong to the scenery (not to any activity), per world. */
const STATICS = new WeakMap<World, Set<Obstacle>>();

/** Is the circle free of every activity's reserved area (scenery doesn't count)? */
export function stageFree(w: World, x: number, z: number, r: number): boolean {
  const st = STATICS.get(w);
  for (const o of w.obstacles) {
    if (st?.has(o)) continue;
    if (Math.hypot((x - o.x) / (o.rx + r), (z - o.z) / (o.rz + r)) < 1) return false;
  }
  return true;
}

/**
 * Pin a hero activity to a spot of the stage: it is placed there whenever the
 * spot is clear (the last one's leftovers gone), whatever the scenery around.
 */
export function pin(def: ActivityDef, dx = 0, dz = 0, more: Partial<ActivityDef> = {}): ActivityDef {
  const p: ActivityDef = { ...def, ...more, at: (w) => (stageFree(w, C + dx, C + dz, def.radius * 0.8) ? { x: C + dx, z: C + dz } : null) };
  HEROES.set(p, { x: C + dx, z: C + dz, r: def.radius * 0.8 });
  return p;
}
const HEROES = new WeakMap<ActivityDef, { x: number; z: number; r: number }>();

/**
 * Everyone else keeps off the hero's spot (so the snowman or the train can
 * always come back): a free spot on the stage, outside the hero's circle.
 */
function aside(def: ActivityDef, hero: { x: number; z: number; r: number }): ActivityDef {
  return {
    ...def,
    at(w, rng) {
      for (let i = 0; i < 12; i++) {
        const p = w.spot(def.radius * 0.8, rng, 0.5);
        if (p && Math.hypot(p.x - hero.x, p.z - hero.z) > hero.r + def.radius + 0.1) return p;
      }
      return null;
    },
  };
}

/** An activity from a list, by id (scene files export their pools as arrays). */
export function byId(list: ActivityDef[], id: string): ActivityDef {
  const d = list.find((a) => a.id === id);
  if (!d) throw new Error(`no activity ${id}`);
  return d;
}

/** Adjust an activity's odds or lifetime without touching the original. */
export const tune = (def: ActivityDef, more: Partial<ActivityDef>): ActivityDef => ({ ...def, ...more });

// ---- The diorama ---------------------------------------------------------------------------

const DEFAULT_CORE: Rect = { x0: C - 8, z0: C - 9, x1: C + 8, z1: C + 6 };
const DEFAULT_AREA: Rect = { x0: C - 7.5, z0: C - 5, x1: C + 7.5, z1: C + 5.5 };

export class Diorama {
  readonly scene = new THREE.Scene();
  readonly cam: PixelCamera;
  readonly sky: DayCycle;
  readonly lamps: Lamps;
  readonly shared = new Shared();
  readonly world: World;
  readonly chunks: Chunks;
  readonly core: Rect;
  readonly area: Rect;
  readonly rng: RNG;
  readonly noise: Noise2D;
  /** Its time of day right now (0..1 on its keys). */
  time: number;
  private drifts: Drift[] = [];
  private melts: { a: Activity; objs: THREE.Object3D[]; base: THREE.Vector3[]; y: number[]; u: number }[] = [];
  /** A soft wind, for smoke and snow. */
  wind = 1;

  constructor(readonly spec: Spec, seed: number, readonly index: number) {
    this.rng = new RNG(hash3(seed, index, 4242));
    this.noise = makeNoise2D(this.rng.fork());
    this.scene.background = new THREE.Color(spec.sky ?? (spec.indoor ? 0x1c1a26 : 0x1a1c2c));
    this.core = spec.core ?? DEFAULT_CORE;
    this.area = spec.area ?? DEFAULT_AREA;
    this.cam = new PixelCamera(spec.indoor ? 62 : 58);
    this.shared.population = spec.people;
    this.world = new World(this.scene, this.cam, this.rng, this.noise, null, undefined, this.shared);
    this.sky = new DayCycle(this.scene, spec.indoor ? IN_KEYS : OUT_KEYS, 20, 1024);
    this.lamps = new Lamps(this.scene, 3); // the same pool everywhere: shared materials keep one light setup
    this.time = spec.time;
    this.fit(160, 120);
    const self = this;
    this.chunks = new Chunks({
      parent: this.scene, cam: this.cam, shared: this.shared, seed: hash3(seed, index, 99), noise: this.noise, lamps: this.lamps,
      size: S, only: { x0: 0, z0: 0, x1: S, z1: S }, pool: Diorama.pool(spec),
      build(c) {
        // New activities (and everyone's wandering) stay on the stage, not the whole chunk.
        (c.world as unknown as { area: Rect }).area = self.area;
        spec.build({ c, rng: c.rng, noise: self.noise, d: self });
        STATICS.set(c.world, new Set(c.world.obstacles));
        self.tidy(c);
        c.populate(spec.opening ?? 1);
      },
    });
    const snow = spec.snow ?? (spec.indoor ? 0 : 1);
    if (snow > 0) {
      this.drifts.push(new Drift(this.scene, this.rng.fork(), { count: Math.round(130 * snow), size: 1, colors: [0xffffff], yMax: 16, fall: [1.4, 2.8], sway: 0.7 }));
      this.drifts.push(new Drift(this.scene, this.rng.fork(), { count: Math.round(22 * snow), size: 2, colors: [0xffffff, 0xf4f0ff], yMax: 16, fall: [1.6, 3.0], sway: 0.7 }));
    }
  }

  private static pool(spec: Spec): ActivityDef[] {
    const list = spec.pool();
    const hero = list.map((d) => HEROES.get(d)).find((h) => h);
    return hero ? list.map((d) => (HEROES.has(d) || d.at ? d : aside(d, hero))) : list;
  }

  /**
   * Size the view for a box of w x h low-res pixels: the stage always fits, and
   * the view grows past it in whichever direction the box is longer (indoors,
   * toward the front only, never through the back wall).
   */
  fit(w: number, h: number, grow = 1): void {
    const cam = this.cam;
    const k = cam.sin;
    const c = this.core;
    // Opened large, it shows a little more of its surroundings rather than only bigger pixels.
    let bw = (c.x1 - c.x0) * grow;
    let bh = (c.z1 - c.z0) * grow;
    const aspect = w / h;
    if (bw / (bh * k) < aspect) bw = bh * k * aspect;
    else bh = bw / aspect / k;
    bw = Math.min(bw, S - 6);
    const cx = (c.x0 + c.x1) / 2;
    let z0: number;
    if (this.spec.indoor) {
      // Rooms never look past their back wall: the view starts there and grows toward us.
      z0 = c.z0;
      bh = Math.min(bh, S - 1 - z0);
    } else {
      bh = Math.min(bh, S - 6);
      z0 = Math.max(3, Math.min((c.z0 + c.z1) / 2 - bh / 2, S - 3 - bh));
    }
    cam.bounds = { x0: cx - bw / 2, z0, x1: cx + bw / 2, z1: z0 + bh };
    cam.resize(w, h);
    cam.setZoom(cam.minPpu);
    cam.lookAt(cx, z0 + bh / 2);
  }

  /** Things people made stay a while after they leave, then melt quietly away and free their spot. */
  private tidy(c: Chunk): void {
    const linger = this.spec.linger ?? 35;
    const since = new Map<Activity, number>();
    let clock = 0;
    const w = c.world;
    const people = (a: Activity) => {
      let n = 0;
      for (const o of a.owned ?? []) if (o.visible) o.traverseVisible((q) => void (q.userData.leave && n++));
      return n;
    };
    c.acts.push({
      update: (dt) => {
        for (let i = this.melts.length - 1; i >= 0; i--) {
          const m = this.melts[i];
          if (this.spec.tidy === 'pieces') {
            // Not snow: the props go quietly a piece at a time (the way the director packs things up).
            const every = Math.min(0.3, 5 / m.objs.length);
            m.u += dt;
            while (m.u >= every && m.objs.length) {
              m.u -= every;
              const o = m.objs.pop()!;
              o.visible = false;
            }
            if (!m.objs.length) {
              m.base.length = 0;
              this.melts.splice(i, 1);
              this.clear(w, m.a);
            }
            continue;
          }
          m.u = Math.min(1, m.u + dt / 4);
          const e = m.u * m.u * (3 - 2 * m.u);
          // Sinks as it shrinks (parts set up high, like a snowman's head, come down with it).
          m.objs.forEach((o, j) => {
            o.scale.set(m.base[j].x * (1 - e * 0.3), m.base[j].y * Math.max(0.001, 1 - e), m.base[j].z * (1 - e * 0.3));
            o.position.y = m.y[j] * (1 - e);
          });
          if (m.u >= 1) {
            m.objs.forEach((o, j) => ((o.visible = false), o.scale.copy(m.base[j]), (o.position.y = m.y[j])));
            this.melts.splice(i, 1);
            this.clear(w, m.a);
          }
        }
        if ((clock += dt) < 0.5) return;
        clock = 0;
        for (const a of c.acts) {
          if (!a.def || !a.retired || a.cleared || this.melts.some((m) => m.a === a)) continue;
          if (people(a) > 0) {
            since.set(a, 0);
            continue;
          }
          let objs = (a.owned ?? []).filter((o) => o.visible && !o.userData.leave);
          if (this.spec.tidy === 'pieces') {
            // Every visible mesh, parents first; taken away from the last one.
            const list: THREE.Object3D[] = [];
            for (const o of objs) o.traverseVisible((q) => void ((q as THREE.Mesh).geometry && list.push(q)));
            objs = list;
          }
          // Nothing left behind (it packed up): the spot is free at once.
          if (!objs.length) {
            since.delete(a);
            this.clear(w, a);
            continue;
          }
          const s = (since.get(a) ?? 0) + 0.5;
          since.set(a, s);
          if (s < linger) continue;
          since.delete(a);
          this.melts.push({ a, objs, base: objs.map((o) => o.scale.clone()), y: objs.map((o) => o.position.y), u: 0 });
        }
      },
    });
  }

  private clear(w: World, a: Activity): void {
    a.cleared = true;
    const i = a.home ? w.obstacles.indexOf(a.home) : -1;
    if (i >= 0) w.obstacles.splice(i, 1);
  }

  update(dt: number, t: number): void {
    const { sky, cam, shared } = this;
    shared.t = t;
    sky.apply(((this.time % 1) + 1) % 1);
    sky.follow(cam.target, Math.max(cam.hx, cam.hz) + 6);
    shared.night = sky.night;
    this.lamps.update(sky.night, t, cam.target);
    shared.gust = smoothstep(0.3, 0.85, this.noise(t * 0.05, 3.3)) * 0.6 + this.noise(t * 0.4, 9.1) * 0.15;
    this.wind = 0.4 + shared.gust * 3;
    this.chunks.update(dt, t);
    for (const f of this.drifts) {
      f.setBrightness(1 - sky.night * 0.5);
      f.update(dt, t, this.wind, cam);
    }
    this.spec.frame?.(dt, t, this);
    this.world.settle(dt);
  }
}
