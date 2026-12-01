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
  private dirty = false;

  /** W x D world units centred on (cx, cz), `tpu` texels per unit. */
  constructor(scene: THREE.Object3D, readonly W: number, readonly D: number, readonly tpu = 8, readonly cx = 0, readonly cz = 0) {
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
    // Subdivided (2-unit facets) so terrain hills can bend it; flat shading makes the slopes catch light.
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(W, D, Math.ceil(W / 2), Math.ceil(D / 2)).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ map: tex, flatShading: true }),
    );
    this.mesh.receiveShadow = true;
    this.mesh.position.set(cx, 0, cz);
    scene.add(this.mesh);
  }

  /** World to texel coordinates. */
  tx = (x: number) => (x - this.cx + this.W / 2) * this.tpu;
  ty = (z: number) => (z - this.cz + this.D / 2) * this.tpu;
  /** Texel to world coordinates (texel centre). */
  wx = (px: number) => this.cx - this.W / 2 + (px + 0.5) / this.tpu;
  wz = (py: number) => this.cz - this.D / 2 + (py + 0.5) / this.tpu;

  /**
   * Fill every texel from noise: `base` RGB scaled by soft drifts and fine grain.
   * `speck` texels (probability) get `speckColor` instead.
   */
  fillNoise(noise: Noise2D, rng: RNG, base: [number, number, number], opts: { scale?: number; amp?: number; grain?: number; speck?: number; speckColor?: [number, number, number] } = {}): void {
    const { scale = 120, amp = 0.12, grain = 0.02, speck = 0, speckColor = [255, 255, 255] } = opts;
    const id = this.ctx.createImageData(this.tw, this.th);
    const d = id.data;
    // Noise is sampled in world-wide texel coordinates, so chunks join seamlessly.
    const ox = (this.cx - this.W / 2) * this.tpu;
    const oy = (this.cz - this.D / 2) * this.tpu;
    for (let y = 0, j = 0; y < this.th; y++) {
      for (let x = 0; x < this.tw; x++, j += 4) {
        if (speck && rng.next() < speck) {
          d.set(speckColor, j);
        } else {
          const gx = x + ox;
          const gy = y + oy;
          const s = 1 - amp + amp * fbm(noise, gx / scale, gy / scale, 4) + (noise(gx / 7, gy / 7) - 0.5) * amp * 0.3 + (rng.next() - 0.5) * grain;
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

  /**
   * Repaint the clean paint of rows y0..y1 (texels) through `fn`, which gets a
   * texel's world position and surface kind and returns RGB, or null to keep it.
   * Weather uses this a few rows at a time: drifts that slowly move with the wind.
   */
  reshade(y0: number, y1: number, fn: (x: number, z: number, kind: number) => [number, number, number] | null): void {
    if (!this.base) return;
    const out = this.img.data;
    for (let y = Math.max(0, y0); y < Math.min(this.th, y1); y++) {
      const z = this.wz(y);
      for (let x = 0; x < this.tw; x++) {
        const i = y * this.tw + x;
        const c = fn(this.wx(x), z, this.surface[i]);
        if (!c) continue;
        const j = i * 4;
        this.base[j] = c[0];
        this.base[j + 1] = c[1];
        this.base[j + 2] = c[2];
        if (this.depth[i] === 0) {
          out[j] = c[0];
          out[j + 1] = c[1];
          out[j + 2] = c[2];
        }
      }
    }
    this.dirty = true;
  }

  /** Free the canvas texture and mesh (chunks call this when unloading). */
  dispose(): void {
    this.tex.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }

  /** Press the ground at a world point. `amt` 0..1 is how deep it shows; above 1 it
   *  shows fully and lasts longer (it heals down through 1 before it fades). `r`: radius in texels.
   *  `now`: show it this frame (for the viewer's drawing); footprints wait for the next healing round. */
  stamp(x: number, z: number, amt: number, r = 0, now = false): void {
    const cx = Math.floor(this.tx(x));
    const cy = Math.floor(this.ty(z));
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const px = cx + dx;
        const py = cy + dy;
        if (px < 0 || py < 0 || px >= this.tw || py >= this.th || dx * dx + dy * dy > r * r + r) continue;
        const i = py * this.tw + px;
        if (this.depth[i] === 0) this.active.push(i);
        if (this.depth[i] < amt) {
          this.depth[i] = amt;
          this.shade(i, amt);
        }
      }
    }
    // A drawn line shown only five times a second appears in jumps; show it this frame.
    if (now) this.pressed = true;
  }

  private pressed = false;

  /** Paint texel `i` at track depth `d` over its clean colour. */
  private shade(i: number, d: number): void {
    if (!this.base) return;
    const st = this.styles[this.surface[i]] ?? this.styles[0];
    const out = this.img.data;
    const j = i * 4;
    const s = d < 1 ? d : 1;
    for (let k = 0; k < 3; k++) {
      const m = st.mul ? 1 - s * (1 - st.mul[k]) : 1;
      out[j + k] = this.base[j + k] * m + (st.add ? st.add[k] * s : 0);
    }
  }

  /** Heal tracks. Runs five times a second; cheap when nothing is pressed. */
  update(dt: number): void {
    this.clock += dt;
    if (this.pressed && this.clock < 0.2 && this.base) {
      this.pressed = false;
      this.ctx.putImageData(this.img, 0, 0);
      this.tex.needsUpdate = true;
    }
    if (this.clock < 0.2 || !this.base) return;
    this.pressed = false;
    if (!this.active.length) {
      if (this.dirty) {
        this.dirty = false;
        this.ctx.putImageData(this.img, 0, 0);
        this.tex.needsUpdate = true;
      }
      this.clock = 0;
      return;
    }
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
      this.shade(i, d);
    }
    this.active.length = n;
    this.dirty = false;
    this.ctx.putImageData(this.img, 0, 0);
    this.tex.needsUpdate = true;
  }
}
