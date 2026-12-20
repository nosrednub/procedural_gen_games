// Drawing the wild creatures: every sprite in one pooled instanced mesh of
// camera-facing cards (each instance picks its atlas frame, flips to face the way
// it's going, and may roll, as a hawk banks), lit like the trees by the sky's
// light; and the fireflies as soft glowing points. Both live in the world group,
// in world coordinates, and are refilled every frame from whatever is alive.
import * as THREE from 'three';
import { paintWildlife, Cell } from './wildlife-paint';
import { floraU } from './flora-mat';
import { BeastMesh } from './beast-mesh';

const MAX = 900;
/** Screen pixels a metre at a metre's distance (the picture is about 1344 pixels across a 100 degree view). */
const FOCAL = 564;
const GLOWS = 400;
/** The ground animals drawn in 3D (beast-mesh.ts), and how many of each at most. */
const BEASTS: [string, number][] = [
  ['deer', 32],
  ['stag', 10],
  ['fox', 8],
  ['rabbit', 32],
  ['marmot', 16],
];

export class WildGL {
  readonly cells: Record<string, Cell[]>;
  readonly mesh: THREE.InstancedMesh;
  readonly glow: THREE.Points;
  readonly canvas: HTMLCanvasElement;
  private uv: THREE.InstancedBufferAttribute;
  private m: Float32Array;
  private u: Float32Array;
  private n = 0;
  private gp: Float32Array;
  private ga: Float32Array;
  private gn = 0;
  /** The camera's right and up, in world directions (for flipping and anchoring). */
  readonly right = new THREE.Vector3(1, 0, 0);
  readonly camUp = new THREE.Vector3(0, 1, 0);
  private gu = { uScale: { value: 1 } };
  /** The 3D animals, by species. */
  readonly beasts = new Map<string, BeastMesh>();

  constructor(parent: THREE.Object3D) {
    const { canvas, cells } = paintWildlife();
    this.canvas = canvas;
    this.cells = cells;
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uLight = floraU.uLight;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aUV;\nvarying float vGlow;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = vec2(aUV.x + uv.x * aUV.z, aUV.y + uv.y * aUV.w);\n#endif')
        .replace(
          '#include <project_vertex>',
          `vGlow = instanceMatrix[0].w;
          vec4 mvPosition = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
          mvPosition.xy += mat2(instanceMatrix[0].xy, instanceMatrix[1].xy) * position.xy;
          gl_Position = projectionMatrix * mvPosition;`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uLight;\nvarying float vGlow;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= max(uLight, vec3(vGlow));');
    };
    mat.customProgramCacheKey = () => 'wild-sprite';
    const geo = new THREE.PlaneGeometry(1, 1);
    this.u = new Float32Array(MAX * 4);
    this.uv = new THREE.InstancedBufferAttribute(this.u, 4);
    this.uv.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aUV', this.uv);
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.m = this.mesh.instanceMatrix.array as Float32Array;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 2;
    this.mesh.userData.dynamic = true;

    // Fireflies: a soft yellow-green glow with a bright core, two or three pixels.
    const g = new THREE.BufferGeometry();
    this.gp = new Float32Array(GLOWS * 3);
    this.ga = new Float32Array(GLOWS);
    g.setAttribute('position', new THREE.BufferAttribute(this.gp, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aGlow', new THREE.BufferAttribute(this.ga, 1).setUsage(THREE.DynamicDrawUsage));
    const gm = new THREE.ShaderMaterial({
      uniforms: this.gu,
      vertexShader: /* glsl */ `
        attribute float aGlow;
        varying float vG;
        void main() {
          vG = aGlow;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float d = -mv.z;
          gl_PointSize = (d < 14.0 ? 7.0 : d < 34.0 ? 5.0 : 4.0) * step(0.02, aGlow);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vG;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float r = length(p) * 2.0;
          float core = step(r, 0.34);
          float halo = (1.0 - smoothstep(0.2, 1.0, r)) * 0.7;
          vec3 c = mix(vec3(0.62, 0.86, 0.22), vec3(1.0, 1.0, 0.7), core);
          gl_FragColor = vec4(c * vG * max(core, halo), 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.glow = new THREE.Points(g, gm);
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 6;
    parent.add(this.mesh, this.glow);
    for (const [sp, n] of BEASTS) {
      const b = new BeastMesh(sp, n);
      this.beasts.set(sp, b);
      parent.add(b.group);
    }
  }

  /** The eye in world coordinates. */
  readonly eye = new THREE.Vector3();

  /** Start a frame: `cam` is the car's camera (its last world matrix); `origin` the world group's offset. */
  begin(cam: THREE.Camera, origin: THREE.Vector3): void {
    this.n = 0;
    this.gn = 0;
    for (const b of this.beasts.values()) b.begin();
    const e = cam.matrixWorld.elements;
    this.eye.set(e[12], e[13], e[14]).sub(origin);
    this.right.set(e[0], e[1], e[2]).normalize();
    this.camUp.set(e[4], e[5], e[6]).normalize();
  }

  /**
   * A sprite. (x, y, z) is the anchor in the world (feet on the ground or wire, or
   * the middle for things in the air); `size` scales the card; `flip` mirrors it
   * (the sprites face right); `roll` tilts it in the view (radians); `glow` is a
   * floor under the light (a pale owl in the moonlight).
   */
  push(cell: Cell, x: number, y: number, z: number, size = 1, flip = false, roll = 0, glow = 0): void {
    if (this.n >= MAX) return;
    const o = this.n * 16;
    const w = cell.w * size;
    const h = cell.h * size;
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const m = this.m;
    m[o] = w * cr;
    m[o + 1] = w * sr;
    m[o + 3] = glow;
    m[o + 4] = -h * sr;
    m[o + 5] = h * cr;
    // Lift the card so its anchor sits on (x, y, z): along the camera's up.
    const lift = (h / 2 - cell.foot * size);
    m[o + 12] = x + this.camUp.x * lift;
    m[o + 13] = y + this.camUp.y * lift;
    m[o + 14] = z + this.camUp.z * lift;
    m[o + 15] = 1;
    const u = this.u;
    const k = this.n * 4;
    u[k] = flip ? cell.u0 + cell.uw : cell.u0;
    u[k + 1] = cell.v0;
    u[k + 2] = flip ? -cell.uw : cell.uw;
    u[k + 3] = cell.vh;
    this.n++;
  }

  /**
   * How much bigger to draw a far bird so its texels stay at least `k` screen
   * pixels (pixel art stays legible; a speck is still a small speck).
   */
  keep(cell: Cell, x: number, y: number, z: number, k = 0.6): number {
    const d = Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z);
    return Math.max(1, (k * d * cell.px) / FOCAL);
  }

  /** A firefly's light, 0..1. */
  light(x: number, y: number, z: number, a: number): void {
    if (this.gn >= GLOWS) return;
    const k = this.gn * 3;
    this.gp[k] = x;
    this.gp[k + 1] = y;
    this.gp[k + 2] = z;
    this.ga[this.gn] = a;
    this.gn++;
  }

  end(): void {
    for (const b of this.beasts.values()) b.end();
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.uv.needsUpdate = true;
    const g = this.glow.geometry;
    g.setDrawRange(0, this.gn);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aGlow as THREE.BufferAttribute).needsUpdate = true;
    this.glow.visible = this.gn > 0;
  }

  /** Does a world direction (vx, vz) go right on screen? */
  goesRight(vx: number, vz: number, vy = 0): boolean {
    return vx * this.right.x + vy * this.right.y + vz * this.right.z > 0;
  }
}
