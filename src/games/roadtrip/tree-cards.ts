// The far trees' pictures: every plant that is a 3D model near the road is, further off, a card with a
// picture of that same model on it, so the change from one to the other can't be seen (a card painted by
// hand never had the model's crown, stem or colours: the trees seemed to pop in as they came near).
//
// Each species has a few looks: its variants (tree-geo.ts), each seen from one or two sides. A plant's
// own random number picks its look, and its model is turned (scenery.ts) so that where it hands over, on
// the way to the car, it shows the very side that is on its card.
//
// The pictures are drawn here by the GPU from the models' far versions, a look at a time, as the world
// first needs them, into one texture: colour (as leaves and bark are now: the season is in the picture),
// and beside it the direction each pixel faces and how deep in the crown it is, so cards are lit exactly
// as the models are (flora-mat.ts). As the year turns the pictures are drawn again, one every few
// frames. Everything is stored multiplied by its coverage: the reader divides (no dark fringes, and the
// small mipmaps stay right).
import * as THREE from 'three';
import { treeMats } from './tree-mat';
import { floraU } from './flora-mat';
import type { TreeProto } from './tree-geo';

/** One picture's size (px), and how many the texture holds. */
export const CARD_PX = 192;
export const CARD_COLS = 16;
export const CARD_ROWS = 12;
/** Card numbers start here in `aCell` (below it: the painted cells of flora-paint.ts). */
export const CARD0 = 1000;
/** The sides a model is drawn from (radians round it): trees from two, shrubs and rocks from one. */
const SIDES = [0.5, 2.9];
export const VARIANTS = 3;
/** How far the year may turn (0..4 is a year) before a picture is drawn again. */
const STALE = 0.012;
/** Further than this and the year didn't turn by itself, another season was chosen: the pictures are drawn again quickly, so many a frame. */
const JUMP = 0.15;
const HURRY = 5;

/** One picture: which model from which side, and where it sits on a plant of height 1. */
export interface Look {
  index: number;
  variant: number;
  /** The side it is seen from (radians, in the model's own turn). */
  side: number;
  /** The card's width, and its bottom and top, for a plant of height 1. */
  w: number;
  y0: number;
  y1: number;
}
interface Slot extends Look {
  name: string;
  /** The plant's random number in the picture (its place in the year's turn, its tint). */
  r: number;
  proto: TreeProto;
  drawn: number;
  /** Was its bark scan there when it was drawn? (The scans load on their own time; without one the trunk comes out black.) */
  whole: boolean;
}

/** Which look a plant has: `n` of them, by its random number (0..1). */
export const lookIndex = (r: number, n: number): number => Math.min(n - 1, Math.floor(r * n));

/** Have this species' bark pictures loaded? */
function barkReady(name: string): boolean {
  const { map, normalMap } = treeMats(name, true).bark;
  return !!map?.image && (!normalMap || !!normalMap.image);
}

export class TreeCards {
  private slots: Slot[] = [];
  private byName = new Map<string, Look[]>();
  private atlas: THREE.WebGLRenderTarget;
  private scratch: THREE.WebGLRenderTarget;
  private cam = new THREE.OrthographicCamera(-0.5, 0.5, 1, 0, 0.1, 20);
  private scene = new THREE.Scene();
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private copy: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private turn = 0;
  private wait = 0;
  private stale = false;
  private clear = new THREE.Color();
  /** Pictures drawn so far (for checking the cost). */
  drawn = 0;

  /** `trees`: does this species get two sides (a tree) or one? `proto`: its model (tree-pool.ts keeps them). */
  constructor(private proto: (name: string, variant: number) => TreeProto, private isTree: (name: string) => boolean) {
    const opts = { count: 2, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true };
    this.atlas = new THREE.WebGLRenderTarget(CARD_PX * CARD_COLS, CARD_PX * CARD_ROWS, opts);
    for (const t of this.atlas.textures) t.anisotropy = 2;
    // (Drawn twice the size and halved: smooth edges without a multisampled texture this big.)
    this.scratch = new THREE.WebGLRenderTarget(CARD_PX * 2, CARD_PX * 2, { count: 2, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.copy = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
        uniforms: { a: { value: this.scratch.textures[0] }, b: { value: this.scratch.textures[1] } },
        vertexShader: 'out vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'precision highp float; in vec2 u; uniform sampler2D a, b; layout(location = 0) out vec4 c; layout(location = 1) out vec4 n; void main() { c = texture(a, u); n = texture(b, u); }',
      }),
    );
    this.copy.frustumCulled = false;
  }

  get colour(): THREE.Texture {
    return this.atlas.textures[0];
  }
  get facing(): THREE.Texture {
    return this.atlas.textures[1];
  }

  /** How many looks this species has. */
  count(name: string): number {
    return this.isTree(name) ? VARIANTS * SIDES.length : VARIANTS;
  }

  /** The look of a plant of this species with random number r (its picture is drawn before the next frame). */
  look(name: string, r: number): Look {
    let L = this.byName.get(name);
    if (!L) this.byName.set(name, (L = []));
    const n = this.count(name);
    const k = lookIndex(r, n);
    return (L[k] ??= this.make(name, k, n));
  }

  private make(name: string, k: number, n: number): Look {
    const index = this.slots.length;
    if (index >= CARD_COLS * CARD_ROWS) {
      // (Every species there is fits; should one more ever not, it shares a look already drawn.)
      console.warn('tree cards: no room for', name);
      return this.slots[0];
    }
    const variant = k % VARIANTS;
    const side = SIDES[Math.floor(k / VARIANTS)];
    const proto = this.proto(name, variant);
    // Round the model as seen from that side, a little air left at the edges.
    const c = Math.sin(side);
    const s = -Math.cos(side);
    let half = 0;
    let y0 = 0;
    let y1 = 0;
    for (const g of [proto.barkLo, proto.leavesLo ?? proto.leaves]) {
      if (!g) continue;
      const p = g.attributes.position.array as Float32Array;
      for (let i = 0; i < p.length; i += 3) {
        half = Math.max(half, Math.abs(p[i] * c + p[i + 2] * s));
        y0 = Math.min(y0, p[i + 1]);
        y1 = Math.max(y1, p[i + 1]);
      }
    }
    const air = 1.04;
    const slot: Slot = { index, variant, side, w: half * 2 * air, y0: Math.max(-0.06, y0), y1: y1 * 1.02, name, r: (k + 0.5) / n, proto, drawn: NaN, whole: false };
    this.slots.push(slot);
    return slot;
  }

  /**
   * Draw the pictures that are missing (or were drawn before their bark had loaded), and now and then one that has fallen behind the season.
   * Called before the world is drawn (main.ts).
   */
  draw(r: THREE.WebGLRenderer): void {
    const season = floraU.uSeason.value;
    const due: Slot[] = [];
    for (const s of this.slots) if (Number.isNaN(s.drawn) || (!s.whole && barkReady(s.name))) due.push(s);
    const fresh = due.length > 0;
    if (!fresh) {
      if (!this.slots.length) return;
      const gap = () => Math.abs(((this.slots[this.turn].drawn - season + 6) % 4) - 2);
      const jump = gap() > JUMP;
      if (++this.wait < 6 && !jump) return;
      this.wait = 0;
      for (let i = jump ? HURRY : 1; i > 0; i--) {
        if (gap() > STALE) due.push(this.slots[this.turn]), (this.stale = true);
        this.turn = (this.turn + 1) % this.slots.length;
        if (this.turn === 0) break;
      }
      // (Mipmaps are made once a round, not for every picture: a round moves the year a hair.)
      if (!due.length && !(this.stale && this.turn === 0)) return;
    }
    const keep = r.getRenderTarget();
    const auto = r.autoClear;
    const shadows = r.shadowMap.enabled;
    const ca = r.getClearAlpha();
    r.getClearColor(this.clear);
    r.setClearColor(0x000000, 0);
    r.shadowMap.enabled = false;
    r.autoClear = false;
    const mip = fresh || this.turn === 0;
    due.forEach((s, i) => this.one(r, s, season, mip && i === due.length - 1));
    if (!due.length) this.mips(r);
    if (mip) this.stale = false;
    r.setClearColor(this.clear, ca);
    r.shadowMap.enabled = shadows;
    r.autoClear = auto;
    r.setRenderTarget(keep);
  }

  /** (Making the mipmaps is what three does after any draw into the texture that asks for them.) */
  private mips(r: THREE.WebGLRenderer): void {
    this.copy.visible = false;
    for (const t of this.atlas.textures) t.generateMipmaps = true;
    r.setRenderTarget(this.atlas);
    r.render(this.copy, this.flat);
    this.copy.visible = true;
  }

  private one(r: THREE.WebGLRenderer, s: Slot, season: number, mips: boolean): void {
    const mats = treeMats(s.name, true);
    const parts: THREE.InstancedMesh[] = [];
    const add = (g: THREE.BufferGeometry | null, m: THREE.Material | null) => {
      if (!g || !m) return;
      // (The model's own buffers, with a one-plant instance list of this picture's.)
      const own = new THREE.BufferGeometry();
      for (const k in g.attributes) if (k !== 'aI') own.setAttribute(k, g.attributes[k]);
      own.setIndex(g.index);
      own.setAttribute('aI', new THREE.InstancedBufferAttribute(new Float32Array([s.r, 0, 0, 0]), 4));
      const im = new THREE.InstancedMesh(own, m, 1);
      im.setMatrixAt(0, new THREE.Matrix4());
      im.frustumCulled = false;
      this.scene.add(im);
      parts.push(im);
    };
    // (A shrub's far version may be only leaves.)
    add(s.proto.barkLo.attributes.position?.count ? s.proto.barkLo : null, mats.bark);
    add(s.proto.leavesLo, mats.leaves);
    const c = this.cam;
    c.left = -s.w / 2;
    c.right = s.w / 2;
    c.bottom = s.y0;
    c.top = s.y1;
    c.position.set(Math.cos(s.side) * 8, 0, Math.sin(s.side) * 8);
    c.lookAt(0, 0, 0);
    c.updateProjectionMatrix();
    r.setRenderTarget(this.scratch);
    r.clear();
    r.render(this.scene, c);
    for (const p of parts) {
      p.removeFromParent();
      // (Only this picture's own instance list goes: the model's buffers stay with the pool.)
      const g = p.geometry;
      for (const k of Object.keys(g.attributes)) if (k !== 'aI') g.deleteAttribute(k);
      g.setIndex(null);
      g.dispose();
      p.dispose();
    }
    const col = s.index % CARD_COLS;
    const row = Math.floor(s.index / CARD_COLS);
    for (const t of this.atlas.textures) t.generateMipmaps = mips;
    this.atlas.viewport.set(col * CARD_PX, row * CARD_PX, CARD_PX, CARD_PX);
    r.setRenderTarget(this.atlas);
    r.render(this.copy, this.flat);
    this.atlas.viewport.set(0, 0, CARD_PX * CARD_COLS, CARD_PX * CARD_ROWS);
    for (const t of this.atlas.textures) t.generateMipmaps = true;
    s.drawn = season;
    s.whole = barkReady(s.name);
    this.drawn++;
  }
}

/** The world's cards (made by scenery.ts, drawn by main.ts before each frame). */
let world: TreeCards | null = null;
export function useCards(c: TreeCards): void {
  world = c;
}
export function drawTreeCards(r: THREE.WebGLRenderer): void {
  world?.draw(r);
}
