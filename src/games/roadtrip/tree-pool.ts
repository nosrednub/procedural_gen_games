// The near trees in 3D: one instanced bark mesh and one leaf mesh per prototype
// (species × variant), shared by every tile. Tiles and strips hand their trees
// in (add) with the group that owns them; when that group leaves the scene the
// trees go with it. The instance lists are refilled when the car has moved a
// few metres: only trees within the 3D range (uLodNear) and not behind the car,
// so the GPU never shades trees that are billboards or out of sight.
import * as THREE from 'three';
import { buildTree, TreeProto } from './tree-geo';
import { treeMats, TreeMats } from './tree-mat';
import { floraU } from './flora-mat';

export interface Tree3 {
  name: string;
  x: number;
  y: number;
  z: number;
  /** Height (the instance scale): its top is at y + h * top. */
  h: number;
  yaw: number;
  r: number;
}

/** Variants grown per species. */
export const VARIANTS = 3;

/** One level of detail of a prototype: its meshes and instance data. */
interface Level {
  barkG: THREE.BufferGeometry;
  leavesG: THREE.BufferGeometry | null;
  bark: THREE.InstancedMesh;
  leaves: THREE.InstancedMesh | null;
  aI: THREE.InstancedBufferAttribute;
  cap: number;
  n: number;
  /** Casts shadows (only the near level: the shadow box is small). */
  shadow: boolean;
}
interface Slot {
  proto: TreeProto;
  mats: TreeMats;
  lv: [Level, Level];
}

/** The furthest the 3D trees reach (m from the camera), and how many may be 3D at once. */
export const LOD_FAR = 100;
export const MAX_3D = 800;

/** Trees nearer than this (m) get the full detail; beyond, the far prototype. */
export const HI_RANGE = 48;

interface Owner {
  list: Tree3[];
  slot: string[];
  live: boolean;
}

export class TreePool {
  readonly group = new THREE.Group();
  private slots = new Map<string, Slot>();
  private owners = new Map<THREE.Object3D, Owner>();
  private dirty = true;
  private lastX = 1e9;
  private lastZ = 0;
  private lastH = 0;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  /** Trees drawn in 3D after the last refill (for checking the cost). */
  drawn = 0;

  constructor(private topOf: (name: string) => number) {
    this.group.name = 'trees3d';
  }

  /** Add the trees of a tile or strip; they leave with `owner` (when it is taken out of the scene). */
  add(owner: THREE.Object3D, list: Tree3[]): void {
    if (!list.length) return;
    const slot = list.map((t) => {
      const k = `${t.name}:${Math.floor(t.r * 997) % VARIANTS}`;
      this.slotFor(k, t.name);
      return k;
    });
    this.owners.set(owner, { list, slot, live: false });
    this.dirty = true;
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, shadow: boolean, depth?: THREE.Material): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    if (depth) m.customDepthMaterial = depth;
    m.castShadow = shadow;
    // Shadows fall only in a small box round the car: far trees needn't sample them (it's costly).
    m.receiveShadow = shadow;
    m.frustumCulled = false;
    m.count = 0;
    m.userData.dynamic = true;
    this.group.add(m);
    return m;
  }

  private slotFor(key: string, name: string): Slot {
    let s = this.slots.get(key);
    if (s) return s;
    const variant = Number(key.split(':')[1]);
    const proto = buildTree(name, variant, this.topOf(name));
    const mats = treeMats(name);
    const level = (barkG: THREE.BufferGeometry, leavesG: THREE.BufferGeometry | null, shadow: boolean): Level => {
      const cap = 32;
      const aI = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
      barkG.setAttribute('aI', aI);
      leavesG?.setAttribute('aI', aI);
      const bark = this.mesh(barkG, mats.bark, cap, shadow);
      const leaves = leavesG && mats.leaves ? this.mesh(leavesG, mats.leaves, cap, shadow, mats.leafDepth ?? undefined) : null;
      return { barkG, leavesG, bark, leaves, aI, cap, n: 0, shadow };
    };
    s = { proto, mats, lv: [level(proto.bark, proto.leaves, true), level(proto.barkLo, proto.leavesLo, false)] };
    this.slots.set(key, s);
    return s;
  }

  private grow(L: Level, need: number): void {
    let cap = L.cap;
    while (cap < need) cap *= 2;
    if (cap === L.cap) return;
    const aI = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    L.barkG.setAttribute('aI', aI);
    L.leavesG?.setAttribute('aI', aI);
    L.aI = aI;
    const remake = (old: THREE.InstancedMesh) => {
      const m = this.mesh(old.geometry, old.material as THREE.Material, cap, L.shadow, old.customDepthMaterial);
      old.removeFromParent();
      old.dispose();
      return m;
    };
    L.bark = remake(L.bark);
    if (L.leaves) L.leaves = remake(L.leaves);
    L.cap = cap;
  }

  /** Each frame: drop trees whose owners have gone; refill when the car has moved (or turned) enough. */
  update(car: { x: number; z: number; h: number }): void {
    for (const [o, e] of this.owners) {
      if (o.parent) e.live = true;
      else if (e.live) {
        this.owners.delete(o);
        this.dirty = true;
      }
    }
    const moved = Math.hypot(car.x - this.lastX, car.z - this.lastZ);
    const turned = Math.abs(((car.h - this.lastH + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (!this.dirty && moved < 5 && turned < 0.05) return;
    this.dirty = false;
    this.lastX = car.x;
    this.lastZ = car.z;
    this.lastH = car.h;
    // In dense woods, only the nearest MAX_3D trees are 3D: the hand-over distance comes in to the last of them.
    const band = floraU.uLodBand.value;
    const fx0 = Math.cos(car.h);
    const fz0 = Math.sin(car.h);
    const ds: number[] = [];
    const R0 = LOD_FAR + band;
    for (const e of this.owners.values())
      for (const t of e.list) {
        const dx = t.x - car.x;
        const dz = t.z - car.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < R0 * R0 && dx * fx0 + dz * fz0 > -30 - t.h) ds.push(d2);
      }
    let near = LOD_FAR;
    if (ds.length > MAX_3D) {
      ds.sort((a, b) => a - b);
      near = Math.max(45, Math.sqrt(ds[MAX_3D]) - band);
    }
    floraU.uLodNear.value = near;
    const R = near + band + 6;
    const fx = Math.cos(car.h);
    const fz = Math.sin(car.h);
    /** -1: not drawn in 3D; 0 near detail; 1 far detail. */
    const levelOf = (t: Tree3) => {
      const dx = t.x - car.x;
      const dz = t.z - car.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > R * R) return -1;
      // Behind the car is never in view (the child looks out of the side and the front).
      if (dx * fx + dz * fz < -30 - t.h) return -1;
      return d2 < HI_RANGE * HI_RANGE ? 0 : 1;
    };
    const want = new Map<string, [number, number]>();
    const lvls: Int8Array[] = [];
    for (const e of this.owners.values()) {
      const L = new Int8Array(e.list.length);
      e.list.forEach((t, i) => {
        const l = (L[i] = levelOf(t));
        if (l < 0) return;
        const w = want.get(e.slot[i]) ?? [0, 0];
        w[l as 0 | 1]++;
        want.set(e.slot[i], w);
      });
      lvls.push(L);
    }
    for (const [k, s] of this.slots) {
      const w = want.get(k) ?? [0, 0];
      s.lv.forEach((L, j) => {
        this.grow(L, w[j]);
        L.n = 0;
      });
    }
    let drawn = 0;
    let oi = 0;
    for (const e of this.owners.values()) {
      const LV = lvls[oi++];
      e.list.forEach((t, i) => {
        if (LV[i] < 0) return;
        const L = this.slots.get(e.slot[i])!.lv[LV[i]];
        this.q.setFromAxisAngle(this.up, t.yaw);
        this.m4.compose(this.v.set(t.x, t.y - 0.05, t.z), this.q, this.sc.set(t.h, t.h, t.h));
        L.bark.setMatrixAt(L.n, this.m4);
        L.leaves?.setMatrixAt(L.n, this.m4);
        L.aI.setXY(L.n, t.r, 0);
        L.n++;
        drawn++;
      });
    }
    for (const s of this.slots.values())
      for (const L of s.lv) {
        L.bark.count = L.n;
        L.bark.instanceMatrix.needsUpdate = true;
        if (L.leaves) {
          L.leaves.count = L.n;
          L.leaves.instanceMatrix.needsUpdate = true;
        }
        L.aI.needsUpdate = true;
      }
    this.drawn = drawn;
  }
}
