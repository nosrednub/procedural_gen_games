// The endless snow under the skis. A slope that never ends can't be one big
// texture, so it is a handful of ground tiles, each CHUNK metres long, that
// leapfrog downhill: when a tile scrolls off the top of the screen it is
// repainted and moved to the bottom. Ski tracks are pressed straight into each
// tile's pixels, so they stay exactly where they were carved.
import * as THREE from 'three';
import { RNG, Noise2D, fbm } from '../../engine/rng';

/** Texels per metre. 8 = one texel per screen pixel across the screen. */
export const TPU = 8;
/** Metres of slope per tile (and per generated chunk). */
export const CHUNK = 32;
/** Tile width in metres: wide enough for any screen shape. */
export const FIELD_W = 192;

/** Surface kinds, stored per texel. They change how the skis behave. */
export const SNOW = 0;
export const POWDER = 1;
export const ICE = 2;
/** A rare streak of rainbow powder (a secret). */
export const RAINBOW = 3;
/** Painted only: a dark crevasse, or open water. The danger itself is an item in slope.ts. */
export const CREVASSE = 4;
export const WATER = 5;

/** A blob painted on a tile: a wobbly ellipse of powder or ice. */
export interface Patch {
  kind: number;
  x: number;
  z: number;
  rx: number;
  rz: number;
  /** Phases for the wobble, so no two patches have the same outline. */
  w0: number;
  w1: number;
  w2: number;
  /** A straight band (crevasse or river) instead of a wobbly ellipse. */
  rect?: boolean;
}

/** Radius multiplier around a patch at angle th: a few sines make it lumpy, not a perfect ellipse. */
export const wobble = (p: Patch, th: number) => 1 + 0.12 * Math.sin(2 * th + p.w0) + 0.08 * Math.sin(3 * th + p.w1) + 0.05 * Math.sin(5 * th + p.w2);

const tw = FIELD_W * TPU;
const th = CHUNK * TPU;

export class SnowTile {
  readonly data = new Uint8Array(tw * th * 4);
  readonly surf = new Uint8Array(tw * th);
  /** 1 where a track already darkened the texel, so tracks don't stack up darker and darker. */
  readonly marked = new Uint8Array(tw * th);
  readonly tex: THREE.DataTexture;
  readonly mesh: THREE.Mesh;
  /** World z of the tile's uphill edge. */
  z0 = -1e9;
  private rowMin = th;
  private rowMax = -1;
  /** A repaint is waiting: the next upload sends the whole texture. */
  private full = true;

  constructor(scene: THREE.Scene) {
    const tex = (this.tex = new THREE.DataTexture(this.data, tw, th, THREE.RGBAFormat, THREE.UnsignedByteType));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    const geo = new THREE.PlaneGeometry(FIELD_W, CHUNK).rotateX(-Math.PI / 2);
    // A DataTexture's first row sits at v = 0, a canvas's first row at the top.
    // Flipping v makes row 0 the uphill edge, so painting on a canvas and
    // copying the pixels across needs no other bookkeeping.
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    this.mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex }));
    this.mesh.receiveShadow = true;
    this.mesh.visible = false; // hidden until painted for a chunk
    scene.add(this.mesh);
  }

  /** Index of the texel under world (x, z), or -1 when off this tile. */
  index(x: number, z: number): number {
    const px = Math.floor((x + FIELD_W / 2) * TPU);
    const py = Math.floor((z - this.z0) * TPU);
    if (px < 0 || py < 0 || px >= tw || py >= th) return -1;
    return py * tw + px;
  }

  moveTo(z0: number): void {
    this.z0 = z0;
    this.mesh.position.set(0, 0, z0 + CHUNK / 2);
    this.mesh.visible = true;
    this.marked.fill(0);
    this.rowMin = th;
    this.rowMax = -1;
    this.full = true;
  }

  /**
   * Press a track into one texel: darken (multiply) or brighten (add).
   * Only the touched rows are re-uploaded to the GPU (see upload()).
   */
  press(i: number, mr: number, mg: number, mb: number, add: number): void {
    if (this.marked[i]) return;
    this.marked[i] = 1;
    const d = this.data;
    const j = i * 4;
    d[j] = Math.min(255, d[j] * mr + add);
    d[j + 1] = Math.min(255, d[j + 1] * mg + add);
    d[j + 2] = Math.min(255, d[j + 2] * mb + add);
    const row = (i / tw) | 0;
    if (row < this.rowMin) this.rowMin = row;
    if (row > this.rowMax) this.rowMax = row;
  }

  /** Send changed rows to the GPU: a few rows a frame instead of the whole 1.5 MB tile. */
  upload(): void {
    if (this.full) {
      this.full = false;
      this.tex.clearUpdateRanges(); // no ranges = upload everything
      this.tex.needsUpdate = true;
    } else if (this.rowMax >= 0) {
      for (let r = this.rowMin; r <= this.rowMax; r++) this.tex.addUpdateRange(r * tw * 4, tw * 4);
      this.tex.needsUpdate = true;
    }
    this.rowMin = th;
    this.rowMax = -1;
  }
}

/**
 * All the tiles plus the painting tools. The base snow is painted once at
 * start-up (the slow part: fractal noise for every texel); each recycled tile
 * copies it and paints its own chunk's ponds and powder on top.
 */
export class SnowField {
  readonly tiles: SnowTile[] = [];
  private base: ImageData;
  private cv = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;

  constructor(scene: THREE.Scene, count: number, noise: Noise2D, rng: RNG) {
    this.cv.width = tw;
    this.cv.height = th;
    this.ctx = this.cv.getContext('2d', { willReadFrequently: true })!;
    for (let i = 0; i < count; i++) this.tiles.push(new SnowTile(scene));

    // Snow drifts from fractal noise. To make the pattern repeat seamlessly
    // every tile (row 0 must match the row after the last), blend the noise
    // with a copy of itself shifted one tile up: f(y) = n(y)(1-y/th) + n(y-th)(y/th).
    this.base = this.ctx.createImageData(tw, th);
    const d = this.base.data;
    const F = (x: number, y: number) => fbm(noise, x / 110, y / 110, 3) + (noise(x / 7 + 40, y / 7) - 0.5) * 0.3;
    for (let y = 0, j = 0; y < th; y++) {
      const k = y / th;
      for (let x = 0; x < tw; x++, j += 4) {
        const n = F(x, y) * (1 - k) + F(x, y - th) * k;
        const s = 0.9 + 0.1 * n + (rng.next() - 0.5) * 0.02;
        d[j] = 236 * s;
        d[j + 1] = 241 * s;
        d[j + 2] = 253 * s;
        d[j + 3] = 255;
      }
    }
  }

  /** The tile that covers world z, if any (a handful of tiles: a loop is fastest). */
  tileAt(z: number): SnowTile | null {
    for (const t of this.tiles) if (z >= t.z0 && z < t.z0 + CHUNK) return t;
    return null;
  }

  surfaceAt(x: number, z: number): number {
    const t = this.tileAt(z);
    if (!t) return SNOW;
    const i = t.index(x, z);
    return i < 0 ? SNOW : t.surf[i];
  }

  /**
   * Repaint `tile` for the chunk starting at z0: base snow, then powder and
   * ice patches. Also fills the surface map.
   */
  paint(tile: SnowTile, z0: number, patches: Patch[], rng: RNG): void {
    const c = this.ctx;
    const tx = (x: number) => (x + FIELD_W / 2) * TPU;
    const ty = (z: number) => (z - z0) * TPU;
    c.putImageData(this.base, 0, 0);
    tile.surf.fill(SNOW);

    for (const p of patches) {
      if (p.rect) {
        this.band(tile, z0, p, rng);
        continue;
      }
      const pts: [number, number][] = [];
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        const k = wobble(p, a);
        pts.push([tx(p.x + Math.cos(a) * p.rx * k), ty(p.z + Math.sin(a) * p.rz * k)]);
      }
      const outline = () => {
        c.beginPath();
        pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.closePath();
      };
      c.save();
      outline();
      if (p.kind === ICE) {
        // Frozen pond: blue-grey ice, darker in the middle, with pale cracks.
        const g = c.createRadialGradient(tx(p.x), ty(p.z), 4, tx(p.x), ty(p.z), p.rx * TPU);
        g.addColorStop(0, '#9fbedc');
        g.addColorStop(1, '#bcd3ea');
        c.fillStyle = g;
        c.fill();
        c.clip();
        c.strokeStyle = 'rgba(255,255,255,0.35)';
        for (let i = 0; i < 14; i++) {
          const x0 = tx(p.x + rng.range(-1, 1) * p.rx);
          const y0 = ty(p.z + rng.range(-1, 1) * p.rz);
          const a = rng.range(0, Math.PI);
          const len = rng.range(10, 40);
          c.beginPath();
          c.moveTo(x0, y0);
          c.lineTo(x0 + Math.cos(a) * len, y0 + Math.sin(a) * len * 0.6);
          c.stroke();
        }
        c.restore();
        outline();
        c.strokeStyle = 'rgba(248,250,255,0.95)';
        c.lineWidth = 3;
        c.stroke();
      } else if (p.kind === RAINBOW) {
        // Rainbow powder: soft pastel bands, a secret.
        const g = c.createLinearGradient(tx(p.x - p.rx), 0, tx(p.x + p.rx), 0);
        ['#ffc8d0', '#ffe2b8', '#fff6b8', '#c8f2c8', '#c0e0ff', '#dcc8ff'].forEach((col, i) => g.addColorStop(i / 5, col));
        c.fillStyle = g;
        c.fill();
        c.restore();
        outline();
        c.strokeStyle = 'rgba(255,255,255,0.9)';
        c.lineWidth = 2;
        c.stroke();
      } else {
        // Deep powder: brighter, fluffy and sparkling, with a soft rim.
        c.fillStyle = '#fbfcff';
        c.fill();
        c.clip();
        const x0 = tx(p.x - p.rx * 1.3);
        const y0 = ty(p.z - p.rz * 1.3);
        const w = p.rx * 2.6 * TPU;
        const h = p.rz * 2.6 * TPU;
        for (let i = 0; i < (w * h) / 40; i++) {
          c.fillStyle = rng.chance(0.6) ? '#e3e9fa' : '#ffffff';
          c.fillRect(x0 + rng.next() * w, y0 + rng.next() * h, rng.chance(0.3) ? 2 : 1, 1);
        }
        c.restore();
        outline();
        c.strokeStyle = 'rgba(214,224,248,0.8)';
        c.lineWidth = 2;
        c.stroke();
      }
      // Surface map: every texel whose angle/radius falls inside the wobbly outline.
      const s = tile.surf;
      const xa = Math.max(0, Math.floor(tx(p.x - p.rx * 1.3)));
      const xb = Math.min(tw - 1, Math.ceil(tx(p.x + p.rx * 1.3)));
      const ya = Math.max(0, Math.floor(ty(p.z - p.rz * 1.3)));
      const yb = Math.min(th - 1, Math.ceil(ty(p.z + p.rz * 1.3)));
      for (let y = ya; y <= yb; y++) {
        for (let x = xa; x <= xb; x++) {
          const dx = (x / TPU - FIELD_W / 2 - p.x) / p.rx;
          const dz = (y / TPU + z0 - p.z) / p.rz;
          if (dx * dx + dz * dz < wobble(p, Math.atan2(dz, dx)) ** 2) s[y * tw + x] = p.kind;
        }
      }
    }

    // A sprinkle of glittering specks so the snow isn't flat.
    for (let i = 0; i < 260; i++) {
      c.fillStyle = rng.chance(0.5) ? '#ffffff' : '#d8e2fa';
      c.fillRect(rng.int(0, tw - 1), rng.int(0, th - 1), 1, 1);
    }

    tile.data.set(c.getImageData(0, 0, tw, th).data);
    tile.moveTo(z0);
  }

  /** A crevasse or a river: a band across the slope from x - rx to x + rx, z +- rz. */
  private band(tile: SnowTile, z0: number, p: Patch, rng: RNG): void {
    const c = this.ctx;
    const x0 = (p.x - p.rx + FIELD_W / 2) * TPU;
    const w = p.rx * 2 * TPU;
    const y0 = (p.z - p.rz - z0) * TPU;
    const h = p.rz * 2 * TPU;
    const g = c.createLinearGradient(0, y0, 0, y0 + h);
    if (p.kind === WATER) {
      g.addColorStop(0, '#6f9cc8');
      g.addColorStop(0.5, '#4a78ac');
      g.addColorStop(1, '#6f9cc8');
    } else {
      g.addColorStop(0, '#2f3a58');
      g.addColorStop(0.6, '#56688e');
      g.addColorStop(1, '#9fb0d0');
    }
    c.fillStyle = g;
    c.fillRect(x0, y0, w, h);
    // Snowy lips along both edges, a little ragged.
    c.fillStyle = '#f6f8ff';
    for (let x = 0; x < w; x += 3) {
      c.fillRect(x0 + x, y0 - 1, 3, rng.int(1, 3));
      c.fillRect(x0 + x, y0 + h - rng.int(0, 2), 3, 2);
    }
    if (p.kind === WATER) {
      c.fillStyle = 'rgba(255,255,255,0.45)';
      for (let i = 0; i < w / 6; i++) c.fillRect(x0 + rng.next() * w, y0 + 2 + rng.next() * (h - 4), rng.int(3, 8), 1);
    }
    const s = tile.surf;
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(th, y0 + h); y++) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(tw, x0 + w); x++) s[y * tw + x] = p.kind;
  }

  /**
   * Carve a track from (x0, z0) to (x1, z1), one texel at a time so fast skis
   * leave a solid line, not dots. `deep` is 0..1 (light scrape to full groove).
   */
  line(x0: number, z0: number, x1: number, z1: number, deep: number): void {
    const n = Math.min(64, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0)) * TPU) + 1);
    let tile: SnowTile | null = null;
    for (let s = 0; s <= n; s++) {
      const u = s / n;
      const x = x0 + (x1 - x0) * u;
      const z = z0 + (z1 - z0) * u;
      if (!tile || z < tile.z0 || z >= tile.z0 + CHUNK) tile = this.tileAt(z);
      if (!tile) continue;
      const i = tile.index(x, z);
      if (i >= 0) this.groove(tile, i, deep);
    }
  }

  /** A round dent, e.g. where someone tumbled. */
  dent(x: number, z: number, r: number): void {
    for (let dz = -r; dz <= r; dz += 1 / TPU) {
      for (let dx = -r; dx <= r; dx += 1 / TPU) {
        if (dx * dx + dz * dz > r * r) continue;
        const t = this.tileAt(z + dz);
        const i = t ? t.index(x + dx, z + dz) : -1;
        if (t && i >= 0) this.groove(t, i, 1);
      }
    }
  }

  /** How a track looks depends on the surface: grooves in snow, deep trenches in powder, pale scratches on ice. */
  private groove(t: SnowTile, i: number, deep: number): void {
    const s = t.surf[i];
    if (s >= CREVASSE) return;
    if (s === ICE) t.press(i, 1, 1, 1, 28 * deep);
    else if (s === POWDER) t.press(i, 1 - 0.3 * deep, 1 - 0.26 * deep, 1 - 0.12 * deep, 0);
    else t.press(i, 1 - 0.17 * deep, 1 - 0.15 * deep, 1 - 0.07 * deep, 0);
  }

  upload(): void {
    for (const t of this.tiles) t.upload();
  }
}
