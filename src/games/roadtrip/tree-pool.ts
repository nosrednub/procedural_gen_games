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
  /** 1 a tree, 2 a shrub, hedge or rock (hands over to its billboard nearer). */
  kind: 1 | 2;
}

let activeCamera: THREE.Camera | null = null;
/** The camera the scene is drawn from (an outside view of the car sets its own; null: the back seat's). */
export function setFloraCamera(cam: THREE.Camera | null): void {
  activeCamera = cam;
}
export function getFloraCamera(): THREE.Camera | null {
  return activeCamera;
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
/** The same for shrubs, hedges and rocks. */
export const LOD_SHRUB = 55;
export const MAX_SHRUB = 700;
/** How many may be 3D right now (the frame governor lowers them on a slow device: quality.ts). */
export const treeCaps = { trees: MAX_3D, shrubs: MAX_SHRUB, version: 0 };
/** Set how many trees and shrubs may be whole 3D ones; the rest are painted cards. */
export function setTreeCaps(trees: number, shrubs: number): void {
  if (trees === treeCaps.trees && shrubs === treeCaps.shrubs) return;
  treeCaps.trees = trees;
  treeCaps.shrubs = shrubs;
  treeCaps.version++;
}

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
  private lastF = new THREE.Vector3();
  private lastCam: THREE.Camera | null = null;
  private camP = new THREE.Vector3();
  private camF = new THREE.Vector3();
  private frustum = new THREE.Frustum();
  private sphere = new THREE.Sphere();
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private capsSeen = 0;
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
    // (A tile let go before it was finished never joins the scene: land.ts tells its group so.)
    (owner as unknown as THREE.Object3D<THREE.Object3DEventMap & { dropped: object }>).addEventListener('dropped', () => {
      if (this.owners.delete(owner)) this.dirty = true;
    });
  }

  /** Build these species' prototypes now (under the title card), so the first one in view doesn't hitch. */
  prewarm(names: string[]): void {
    for (const n of names) for (let v = 0; v < VARIANTS; v++) this.slotFor(`${n}:${v}`, n);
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

  /**
   * Each frame: drop trees whose owners have gone; refill when the camera has moved or
   * turned enough. Culling is relative to `camera` (the view being drawn: the back seat,
   * or an outside view of the car); without one, to the active camera (setFloraCamera)
   * or, failing that, the car's heading.
   */
  update(car: { x: number; z: number; h: number }, camera?: THREE.Camera | null): void {
    for (const [o, e] of this.owners) {
      // (Trees are drawn only once their tile or strip is in the scene: a tile is built over a few frames.)
      if (o.parent) {
        if (!e.live) this.dirty = true;
        e.live = true;
      } else if (e.live) {
        this.owners.delete(o);
        this.dirty = true;
      }
    }
    const cam = camera ?? activeCamera;
    // The camera in the pool's own (world) coordinates, and where it looks.
    if (cam) {
      cam.updateMatrixWorld();
      this.group.updateMatrixWorld();
      this.camP.setFromMatrixPosition(cam.matrixWorld);
      this.group.worldToLocal(this.camP);
      cam.getWorldDirection(this.camF);
    } else {
      this.camP.set(car.x, 0, car.z);
      this.camF.set(Math.cos(car.h), 0, Math.sin(car.h));
    }
    if (treeCaps.version !== this.capsSeen) (this.capsSeen = treeCaps.version), (this.dirty = true);
    const moved = Math.hypot(this.camP.x - this.lastX, this.camP.z - this.lastZ);
    const turned = 1 - this.camF.dot(this.lastF);
    if (!this.dirty && moved < 5 && turned < 0.002 && cam === this.lastCam) return;
    this.dirty = false;
    this.lastX = this.camP.x;
    this.lastZ = this.camP.z;
    this.lastF.copy(this.camF);
    this.lastCam = cam;
    const cx = this.camP.x;
    const cz = this.camP.z;
    // In view: inside the camera's frustum (with room for wind and the hand-over), or for no camera, not behind the car.
    let inView: (t: Tree3) => boolean;
    if (cam) {
      this.m4.multiplyMatrices((cam as THREE.PerspectiveCamera).projectionMatrix, cam.matrixWorldInverse).multiply(this.group.matrixWorld);
      this.frustum.setFromProjectionMatrix(this.m4);
      inView = (t) => {
        this.sphere.center.set(t.x, t.y + t.h * 0.5, t.z);
        this.sphere.radius = t.h * 0.75 + 4;
        return this.frustum.intersectsSphere(this.sphere);
      };
    } else {
      const fx = this.camF.x;
      const fz = this.camF.z;
      inView = (t) => (t.x - cx) * fx + (t.z - cz) * fz > -30 - t.h;
    }
    // In dense woods only the nearest MAX_3D trees (and MAX_SHRUB shrubs) are 3D: the hand-over comes in to the last of them.
    const band = floraU.uLodBand.value;
    const jit = floraU.uLodJit.value;
    const cap = (kind: number, far: number, max: number) => {
      const ds: number[] = [];
      const R0 = far + jit * 0.5 + band;
      for (const e of this.owners.values())
        for (const t of e.list) {
          if (t.kind !== kind || !e.live) continue;
          const dx = t.x - cx;
          const dz = t.z - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 < R0 * R0 && inView(t)) ds.push(d2);
        }
      if (ds.length <= max) return far;
      ds.sort((a, b) => a - b);
      return Math.max(30, Math.sqrt(ds[max]) - jit * 0.25);
    };
    floraU.uLodNear.value = cap(1, LOD_FAR, treeCaps.trees);
    floraU.uLodShrub.value = cap(2, LOD_SHRUB, treeCaps.shrubs);
    const Rt = floraU.uLodNear.value + jit * 0.5 + band + 4;
    const Rs = floraU.uLodShrub.value + jit * 0.25 + band + 4;
    /** -1: not drawn in 3D; 0 near detail; 1 far detail. */
    const levelOf = (t: Tree3) => {
      const dx = t.x - cx;
      const dz = t.z - cz;
      const d2 = dx * dx + dz * dz;
      const R = t.kind === 2 ? Rs : Rt;
      if (d2 > R * R || !inView(t)) return -1;
      return d2 < (t.kind === 2 ? HI_RANGE * 0.6 : HI_RANGE) ** 2 ? 0 : 1;
    };
    const want = new Map<string, [number, number]>();
    const lvls: Int8Array[] = [];
    for (const e of this.owners.values()) {
      const L = new Int8Array(e.list.length);
      e.list.forEach((t, i) => {
        const l = (L[i] = e.live ? levelOf(t) : -1);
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
        L.aI.setXY(L.n, t.r, t.kind);
        L.n++;
        drawn++;
      });
    }
    for (const s of this.slots.values())
      for (const L of s.lv) {
        L.bark.count = L.n;
        L.bark.instanceMatrix.needsUpdate = true;
        // (An empty prototype isn't drawn at all: no state changes for nothing.)
        L.bark.visible = L.n > 0;
        if (L.leaves) {
          L.leaves.count = L.n;
          L.leaves.instanceMatrix.needsUpdate = true;
          L.leaves.visible = L.n > 0;
        }
        L.aI.needsUpdate = true;
      }
    this.drawn = drawn;
  }
}
