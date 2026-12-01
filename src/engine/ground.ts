// The ground is an HTML canvas used as a texture. Scenes paint it once with
// plain 2D canvas calls; footprints and tracks are then pressed into it and
// slowly fade back to the original paint.
import * as THREE from 'three';
import { RNG, Noise2D, fbm } from './rng';

/** How a surface shows a track: multiply and/or add RGB (0..255 scale), and how fast it heals per second. */
export interface TrackStyle {
  mul?: [number, number, number];
  add?: [number, number, number];
  decay: number;
}

export class Ground {
  readonly cv = document.createElement('canvas');
  readonly ctx: CanvasRenderingContext2D;
  readonly tex: THREE.CanvasTexture;
  readonly mesh: THREE.Mesh;
  readonly tw: number;
  readonly th: number;
  /** Surface kind per texel (0 = the default). Selects the track style. */
  readonly surface: Uint8Array;
  styles: TrackStyle[] = [{ mul: [0.66, 0.7, 0.84], decay: 0.016 }];

  private base!: Uint8ClampedArray;
  private img!: ImageData;
  private depth: Float32Array;
  // Only texels with a track are visited each update (an "active set").
  private active: number[] = [];
  private clock = 0;

  /** W x D world units, `tpu` texels per unit. */
  constructor(scene: THREE.Scene, readonly W: number, readonly D: number, readonly tpu = 8) {
    this.tw = W * tpu;
    this.th = D * tpu;
    this.cv.width = this.tw;
    this.cv.height = this.th;
    this.ctx = this.cv.getContext('2d', { willReadFrequently: true })!;
    this.surface = new Uint8Array(this.tw * this.th);
    this.depth = new Float32Array(this.tw * this.th);
    const tex = (this.tex = new THREE.CanvasTexture(this.cv));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tex }));
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }

  /** World to texel coordinates. */
  tx = (x: number) => (x + this.W / 2) * this.tpu;
  ty = (z: number) => (z + this.D / 2) * this.tpu;

  /**
   * Fill every texel from noise: `base` RGB scaled by soft drifts and fine grain.
   * `speck` texels (probability) get `speckColor` instead.
   */
  fillNoise(noise: Noise2D, rng: RNG, base: [number, number, number], opts: { scale?: number; amp?: number; grain?: number; speck?: number; speckColor?: [number, number, number] } = {}): void {
    const { scale = 120, amp = 0.12, grain = 0.02, speck = 0, speckColor = [255, 255, 255] } = opts;
    const id = this.ctx.createImageData(this.tw, this.th);
    const d = id.data;
    for (let y = 0, j = 0; y < this.th; y++) {
      for (let x = 0; x < this.tw; x++, j += 4) {
        if (speck && rng.next() < speck) {
          d.set(speckColor, j);
        } else {
          const s = 1 - amp + amp * fbm(noise, x / scale, y / scale, 4) + (noise(x / 7, y / 7) - 0.5) * amp * 0.3 + (rng.next() - 0.5) * grain;
          d[j] = base[0] * s;
          d[j + 1] = base[1] * s;
          d[j + 2] = base[2] * s;
        }
        d[j + 3] = 255;
      }
    }
    this.ctx.putImageData(id, 0, 0);
  }

  /** Trace a closed outline given in world units onto the canvas (call fill/stroke after). */
  outline(pts: { x: number; z: number }[]): void {
    const c = this.ctx;
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(this.tx(p.x), this.ty(p.z)) : c.moveTo(this.tx(p.x), this.ty(p.z))));
    c.closePath();
  }

  /** Mark every texel inside `pts` as surface `kind` (so tracks there use styles[kind]). */
  markSurface(kind: number, pts: { x: number; z: number }[]): void {
    const off = document.createElement('canvas');
    off.width = this.tw;
    off.height = this.th;
    const c = off.getContext('2d', { willReadFrequently: true })!;
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(this.tx(p.x), this.ty(p.z)) : c.moveTo(this.tx(p.x), this.ty(p.z))));
    c.fill();
    const a = c.getImageData(0, 0, this.tw, this.th).data;
    for (let i = 0; i < this.surface.length; i++) if (a[i * 4 + 3] > 128) this.surface[i] = kind;
  }

  /** Call once painting is done: remembers the clean paint that tracks heal back to. */
  freeze(): void {
    this.img = this.ctx.getImageData(0, 0, this.tw, this.th);
    this.base = this.img.data.slice();
    this.tex.needsUpdate = true;
  }

  /** Press the ground at a world point. `amt` 0..1; `r` radius in texels. */
  stamp(x: number, z: number, amt: number, r = 0): void {
    const cx = Math.floor(this.tx(x));
    const cy = Math.floor(this.ty(z));
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const px = cx + dx;
        const py = cy + dy;
        if (px < 0 || py < 0 || px >= this.tw || py >= this.th || dx * dx + dy * dy > r * r + r) continue;
        const i = py * this.tw + px;
        if (this.depth[i] === 0) this.active.push(i);
        if (this.depth[i] < amt) this.depth[i] = amt;
      }
    }
  }

  /** Heal tracks. Runs five times a second; cheap when nothing is pressed. */
  update(dt: number): void {
    this.clock += dt;
    if (this.clock < 0.2 || !this.active.length || !this.base) return;
    const step = this.clock;
    this.clock = 0;
    const out = this.img.data;
    const { base, depth, surface, styles } = this;
    let n = 0;
    for (const i of this.active) {
      const st = styles[surface[i]] ?? styles[0];
      const d = depth[i] - st.decay * step;
      const j = i * 4;
      if (d <= 0) {
        depth[i] = 0;
        out[j] = base[j];
        out[j + 1] = base[j + 1];
        out[j + 2] = base[j + 2];
        continue;
      }
      depth[i] = d;
      this.active[n++] = i;
      for (let k = 0; k < 3; k++) {
        const m = st.mul ? 1 - d * (1 - st.mul[k]) : 1;
        out[j + k] = base[j + k] * m + (st.add ? st.add[k] * d : 0);
      }
    }
    this.active.length = n;
    this.ctx.putImageData(this.img, 0, 0);
    this.tex.needsUpdate = true;
  }
}
