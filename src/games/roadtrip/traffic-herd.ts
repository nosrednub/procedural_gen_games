// A herd crossing the road: painted animals (the same sprites the fields use) walk
// from the pasture on the passenger side across both lanes to the far field, a
// farmer behind them now and then. The car waits until the last one is off the road.
import * as THREE from 'three';
import { RNG, clamp } from '../../engine/rng';
import type { Route } from './route';
import { paintAnimals, CW, CH, PX, FOOT, COLS, ROWS, F, SPECIES, Species, BREEDS } from './animals-paint';
import { PGeo, SK } from './traffic-geo';
import { person } from './traffic-veh';

const ROW = Object.fromEntries(BREEDS.map((b, i) => [b, i])) as Record<(typeof BREEDS)[number], number>;
const STRIDE: Record<Species, number> = { cow: 1.7, horse: 2.0, sheep: 0.9, lamb: 0.7, goat: 0.9 };
const SPEED: Record<Species, number> = { cow: 1.15, horse: 1.5, sheep: 1.05, lamb: 1.2, goat: 1.2 };

const light = { value: new THREE.Color(1, 1, 1) };
let spriteMat: THREE.MeshBasicMaterial | null = null;
let shadowMat: THREE.MeshBasicMaterial | null = null;
const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

function materials(): void {
  if (spriteMat) return;
  const tex = new THREE.CanvasTexture(paintAnimals());
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  spriteMat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide });
  spriteMat.onBeforeCompile = (sh) => {
    sh.uniforms.uLight = light;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        #ifdef USE_MAP
        float cl = abs(aCell) - 1.0;
        float row = floor(cl / ${COLS.toFixed(1)} + 1e-3);
        float col = cl - row * ${COLS.toFixed(1)};
        float fu = aCell < 0.0 ? 1.0 - uv.x : uv.x;
        vMapUv = vec2((col + fu) / ${COLS.toFixed(1)}, 1.0 - (row + 1.0 - uv.y) / ${ROWS.toFixed(1)});
        #endif`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec2 scl = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        mvPosition.xy += position.xy * scl;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uLight;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= uLight;');
  };
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d')!;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  shadowMat = new THREE.MeshBasicMaterial({ color: 0x1a1410, alphaMap: new THREE.CanvasTexture(cv), transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
}

/** The animals' light follows the day (set by the traffic module each frame). */
export function setHerdLight(night: number): void {
  light.value.setRGB(1.0 - night * 0.84, 0.97 - night * 0.81, 0.92 - night * 0.7);
}

interface Walker {
  row: number;
  sp: Species;
  scale: number;
  /** Position in road coordinates. */
  s: number;
  d: number;
  v: number;
  walked: number;
  delay: number;
  /** Lateral wobble phase. */
  ph: number;
}

export class Herd {
  readonly group = new THREE.Group();
  private walkers: Walker[] = [];
  private sprites: THREE.InstancedMesh;
  private shadows: THREE.InstancedMesh;
  private cells: THREE.InstancedBufferAttribute;
  private farmer: THREE.Mesh | null = null;
  private farmerS = 0;
  private farmerD = 0;
  private farmerDelay = 0;
  started = false;
  /** Every animal across (and the farmer): the road is free. */
  done = false;
  private t = 0;

  constructor(private route: Route, readonly s: number, biome: string, rng: RNG) {
    materials();
    const kinds: [Species, (typeof BREEDS)[number][]][] =
      biome === 'meadow'
        ? [['sheep', ['sheep']], ['goat', ['goat', 'pied']]]
        : biome === 'mountain'
          ? [['goat', ['goat', 'pied']], ['sheep', ['sheep']]]
          : biome === 'prairie'
            ? [['horse', ['bay', 'chestnut', 'grey']], ['cow', ['hereford', 'holstein']]]
            : [['cow', ['holstein', 'jersey', 'hereford']], ['cow', ['hereford', 'jersey']], ['horse', ['bay', 'chestnut', 'grey']]];
    const [sp, breeds] = rng.pick(kinds);
    const n = sp === 'horse' ? rng.int(2, 4) : rng.int(4, 8);
    let delay = 0;
    for (let i = 0; i < n; i++) {
      const lamb = sp === 'sheep' && i > 0 && rng.chance(0.25);
      const asp: Species = lamb ? 'lamb' : sp;
      this.walkers.push({
        row: ROW[lamb ? 'lamb' : rng.pick(breeds)],
        sp: asp,
        scale: lamb ? rng.range(0.58, 0.68) : rng.range(0.9, 1.08),
        s: s + rng.range(-6, 7),
        d: 9 + rng.range(0, 3) - delay * 0.4,
        v: SPEED[asp] * rng.range(0.85, 1.1),
        walked: rng.range(0, 3),
        delay,
        ph: rng.range(0, 6),
      });
      delay += rng.range(0.2, 1.6);
    }
    const nn = this.walkers.length;
    this.cells = new THREE.InstancedBufferAttribute(new Float32Array(nn), 1);
    this.cells.setUsage(THREE.DynamicDrawUsage);
    const geo = card.clone();
    geo.setAttribute('aCell', this.cells);
    this.sprites = new THREE.InstancedMesh(geo, spriteMat!, nn);
    this.sprites.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sprites.frustumCulled = false;
    this.sprites.userData.dynamic = true;
    this.shadows = new THREE.InstancedMesh(flat.clone(), shadowMat!, nn);
    this.shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.group.add(this.sprites, this.shadows);
    if (rng.chance(0.45)) {
      const g = new PGeo();
      person(g, 0, 0, rng.pick([0x3a5a8a, 0x8a3a30, 0x4a6a40]), rng.pick([0xc8b070, 0x6a4a30]), 0);
      // a staff
      g.box(0.18, 0.2, 0, 1.5, 0.28, 0.3, 0x6a4a30, SK.plain);
      this.farmer = g.mesh(true);
      if (this.farmer) {
        this.group.add(this.farmer);
        this.farmerS = s + rng.range(-1, 3);
        this.farmerD = 12;
        this.farmerDelay = delay + 1.5;
      }
    }
  }

  /** Whether any animal (or the farmer) is on the road or about to step on it. */
  get blocking(): boolean {
    if (!this.started || this.done) return false;
    for (const w of this.walkers) if (w.d > -7 && w.d < 7) return true;
    if (this.farmer && this.farmerD > -7 && this.farmerD < 7) return true;
    return false;
  }

  /** The animals are close to the road: still on their way. */
  get active(): boolean {
    return this.started && !this.done;
  }

  update(dt: number, car: { x: number; z: number }): void {
    this.t += dt;
    const R = this.route;
    const w = { x: 0, z: 0 };
    let across = 0;
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pv = new THREE.Vector3();
    const sv = new THREE.Vector3();
    const arr = this.sprites.instanceMatrix.array as Float32Array;
    const cells = this.cells.array as Float32Array;
    this.walkers.forEach((a, i) => {
      if (this.started && this.t > a.delay) {
        // Walk across (the far lane and the verge beyond), drifting a little along the road.
        if (a.d > -12) {
          const step = a.v * dt;
          a.d -= step;
          a.walked += step;
          a.s += Math.sin(this.t * 0.7 + a.ph) * 0.05 * dt;
        }
      }
      if (a.d <= -12) across++;
      const h = R.at(a.s).h;
      R.worldOf(a.s, a.d, w);
      const moving = this.started && this.t > a.delay && a.d > -12;
      const frame = moving ? F.walk + (Math.floor((a.walked / (STRIDE[a.sp] * a.scale)) * 4) % 4) : F.stand;
      // Facing the way it's going (across the road: toward -d), as seen from the car.
      const hh = h - Math.PI / 2;
      const lx = w.x - car.x;
      const lz = w.z - car.z;
      const right = Math.cos(hh) * -lz + Math.sin(hh) * lx > 0;
      const s = a.scale;
      const o = i * 16;
      arr[o] = (CW / PX) * s;
      arr[o + 5] = (CH / PX) * s;
      arr[o + 10] = 1;
      arr[o + 12] = w.x;
      const gy = a.d < 4.4 && a.d > -6 ? R.roadY(a.s) + 0.03 : R.ground(w.x, w.z);
      arr[o + 13] = gy - (FOOT / PX) * s + 0.02;
      arr[o + 14] = w.z;
      arr[o + 15] = 1;
      cells[i] = (a.row * COLS + frame + 1) * (right ? 1 : -1);
      const [L, W] = a.sp === 'cow' ? [2.3, 0.9] : a.sp === 'horse' ? [2.2, 0.8] : a.sp === 'goat' ? [1.2, 0.5] : a.sp === 'lamb' ? [1.0, 0.5] : [1.3, 0.65];
      q.setFromAxisAngle(up, -hh);
      m4.compose(pv.set(w.x, arr[o + 13] + (FOOT / PX) * s + 0.02, w.z), q, sv.set(L * s, 1, W * s));
      this.shadows.setMatrixAt(i, m4);
    });
    this.sprites.instanceMatrix.needsUpdate = true;
    this.cells.needsUpdate = true;
    this.shadows.instanceMatrix.needsUpdate = true;
    // The farmer comes last.
    if (this.farmer) {
      if (this.started && this.t > this.farmerDelay && this.farmerD > -12) this.farmerD -= 1.3 * dt;
      R.worldOf(this.farmerS, this.farmerD, w);
      const h = R.at(this.farmerS).h;
      this.farmer.position.set(w.x, R.roadY(this.farmerS) + 0.03, w.z);
      // Facing across the road.
      this.farmer.rotation.y = -(h - Math.PI / 2);
      this.farmer.visible = true;
    }
    this.done = across === this.walkers.length && (!this.farmer || this.farmerD <= -12);
    void clamp;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.sprites.geometry.dispose();
    this.farmer?.geometry.dispose();
    this.sprites.dispose();
    this.shadows.dispose();
  }
}
