// Textures for the 3D trees: a painted atlas of leaf sprays (one cell per kind of
// foliage, painted in neutral greys so the shader can tint it by species and
// season), scanned bark (CC0, Poly Haven: see public/roadtrip/CREDITS.md) and a
// few painted barks the scans don't cover (birch, saguaro, bamboo).
import * as THREE from 'three';

/** Kinds of foliage: each is a cell of the leaf atlas. */
export const LEAF = { broad: 0, maple: 1, birch: 2, willow: 3, needle: 4, scale: 5, frond: 6, lance: 7 } as const;
export type LeafKind = keyof typeof LEAF;
const CS = 256;
const COLS = 4;
const ROWS = 2;
export const ATLAS_W = CS * COLS;
export const ATLAS_H = CS * ROWS;

/**
 * Atlas uv of a point on a card of foliage kind `cell`: u 0..1 across, v 0..1 from the
 * stem (bottom of the painting) to the tip. The atlas is a DataTexture (row 0 at v = 0).
 */
export function leafUV(cell: number, u: number, v: number): [number, number] {
  const cx = cell % COLS;
  const cy = Math.floor(cell / COLS);
  const m = 2 / CS;
  const uu = m + u * (1 - 2 * m);
  const vv = m + v * (1 - 2 * m);
  return [(cx + uu) / COLS, (cy * CS + (1 - vv) * CS) / ATLAS_H];
}

let seed = 1234567;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const R = (a: number, b: number) => a + (b - a) * rnd();

type Pen = CanvasRenderingContext2D;
const grey = (l: number, a = 1, warm = 0) => `rgba(${Math.round(l * 255 + warm * 18)},${Math.round(l * 255)},${Math.round(l * 255 - warm * 22)},${a})`;

/** One leaf: an ovate blade from its base (x, y) pointing at angle a, with a lit side and a midrib. */
function leaf(p: Pen, x: number, y: number, a: number, len: number, wid: number, lum: number, pointed = 0.6): void {
  p.save();
  p.translate(x, y);
  p.rotate(a);
  const g = p.createLinearGradient(0, -wid, 0, wid);
  g.addColorStop(0, grey(Math.min(1, lum * 1.12), 1, 0.4));
  g.addColorStop(1, grey(lum * 0.82));
  p.fillStyle = g;
  p.beginPath();
  p.moveTo(0, 0);
  p.bezierCurveTo(len * 0.25, -wid * 1.25, len * (1 - pointed * 0.35), -wid * 0.9, len, 0);
  p.bezierCurveTo(len * (1 - pointed * 0.35), wid * 0.9, len * 0.25, wid * 1.25, 0, 0);
  p.fill();
  p.strokeStyle = grey(Math.min(1, lum * 1.25), 0.55, 0.6);
  p.lineWidth = Math.max(0.6, wid * 0.12);
  p.beginPath();
  p.moveTo(len * 0.05, 0);
  p.lineTo(len * 0.85, 0);
  p.stroke();
  p.restore();
}

function stem(p: Pen, pts: [number, number][], w: number, lum = 0.34): void {
  p.strokeStyle = grey(lum, 1, 0.8);
  p.lineWidth = w;
  p.lineCap = 'round';
  p.beginPath();
  p.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) p.lineTo(pts[i][0], pts[i][1]);
  p.stroke();
}

/** A spray: a stem from the bottom centre forking into twigs, leaves along and at the ends. */
function spray(p: Pen, n: number, draw: (x: number, y: number, a: number, k: number) => void, opt: { twigs?: number; spread?: number } = {}): void {
  const twigs = opt.twigs ?? 4;
  const spread = opt.spread ?? 1;
  const base: [number, number] = [CS / 2, CS - 6];
  const fork: [number, number] = [CS / 2 + R(-8, 8), CS * 0.62];
  stem(p, [base, fork], 3.2);
  const ends: [number, number, number][] = [];
  for (let t = 0; t < twigs; t++) {
    const a = -Math.PI / 2 + ((t - (twigs - 1) / 2) / Math.max(1, twigs - 1)) * 1.5 * spread + R(-0.15, 0.15);
    const L = R(0.36, 0.48) * CS;
    const mid: [number, number] = [fork[0] + Math.cos(a) * L * 0.5 + R(-6, 6), fork[1] + Math.sin(a) * L * 0.5];
    const end: [number, number] = [fork[0] + Math.cos(a) * L, fork[1] + Math.sin(a) * L];
    stem(p, [fork, mid, end], 1.8);
    ends.push([end[0], end[1], a]);
    // Leaves along the twig, alternating sides.
    for (let k = 0; k < n; k++) {
      const u = 0.25 + (k / n) * 0.75;
      const x = fork[0] + (end[0] - fork[0]) * u;
      const y = fork[1] + (end[1] - fork[1]) * u;
      draw(x, y, a + (k % 2 ? 1 : -1) * R(0.5, 1.0), k);
    }
    draw(end[0], end[1], a + R(-0.2, 0.2), n);
  }
  // A few on the main stem too.
  for (let k = 0; k < 3; k++) draw(fork[0], fork[1] + k * 18, -Math.PI / 2 + (k % 2 ? 1.1 : -1.1), k);
}

function paintCell(p: Pen, kind: number): void {
  seed = 1000 + kind * 7919;
  switch (kind) {
    case LEAF.broad:
      spray(p, 7, (x, y, a) => leaf(p, x, y, a, R(30, 46), R(11, 16), R(0.55, 0.85)), { twigs: 5 });
      break;
    case LEAF.maple:
      spray(p, 3, (x, y, a) => {
        const L = R(30, 42);
        const lum = R(0.55, 0.85);
        // Five lobes from one point: a palmate leaf.
        for (let k = -2; k <= 2; k++) leaf(p, x, y, a + k * 0.62, L * (1 - Math.abs(k) * 0.18), L * 0.26, lum * (1 - Math.abs(k) * 0.04), 0.9);
      }, { twigs: 4 });
      break;
    case LEAF.birch:
      // Fine drooping twigs with small toothed leaves.
      for (let t = 0; t < 6; t++) {
        let x = CS / 2 + R(-20, 20);
        let y = CS - 8;
        let a = -Math.PI / 2 + (t - 2.5) * 0.32;
        const pts: [number, number][] = [[x, y]];
        for (let k = 0; k < 9; k++) {
          a += 0.07 * (t < 3 ? -1 : 1);
          x += Math.cos(a) * 24;
          y += Math.sin(a) * 24;
          pts.push([x, y]);
          leaf(p, x, y, a + (k % 2 ? 1.2 : -1.2) + 0.6, R(16, 24), R(7, 10), R(0.6, 0.9), 0.9);
        }
        stem(p, pts, 1.1, 0.3);
      }
      break;
    case LEAF.willow:
      // Long strands hanging from the top, narrow leaves along them (the card hangs from its tip).
      for (let t = 0; t < 9; t++) {
        let x = CS * (0.15 + t * 0.09) + R(-6, 6);
        let y = 6;
        const pts: [number, number][] = [[x, y]];
        for (let k = 0; k < 14; k++) {
          x += R(-2.5, 2.5);
          y += 17;
          pts.push([x, y]);
          leaf(p, x, y, Math.PI / 2 + (k % 2 ? 0.55 : -0.55), R(20, 30), R(3.2, 4.6), R(0.6, 0.9), 0.8);
        }
        stem(p, pts, 1, 0.38);
      }
      break;
    case LEAF.needle: {
      // Pine: brushes of long needles around twigs.
      const twig: [number, number][] = [[CS / 2, CS - 4], [CS / 2 + 4, CS * 0.45], [CS / 2 - 2, CS * 0.12]];
      for (let k = 0; k < 520; k++) {
        const u = rnd();
        const y = CS - 10 - u * CS * 0.86;
        const x = CS / 2 + R(-6, 6);
        const a = -Math.PI / 2 + R(-1.25, 1.25) * (0.5 + u * 0.6);
        const L = R(30, 58) * (1 - u * 0.25);
        p.strokeStyle = grey(R(0.45, 0.85), 1, 0.2);
        p.lineWidth = R(1.1, 1.8);
        p.beginPath();
        p.moveTo(x, y);
        p.quadraticCurveTo(x + Math.cos(a) * L * 0.5, y + Math.sin(a) * L * 0.5 - 4, x + Math.cos(a) * L, y + Math.sin(a) * L);
        p.stroke();
      }
      stem(p, twig, 4, 0.3);
      break;
    }
    case LEAF.scale: {
      // Fir and cypress: flat sprays, a comb of short needles on forking axes.
      const axes: [number, number, number, number][] = [[CS / 2, CS - 4, -Math.PI / 2, CS * 0.9]];
      for (let k = 0; k < 6; k++) axes.push([CS / 2, CS - 30 - k * 30, -Math.PI / 2 + (k % 2 ? 0.75 : -0.75), CS * R(0.28, 0.4) * (1 - k * 0.08)]);
      for (const [x0, y0, a, L] of axes) {
        const ex = x0 + Math.cos(a) * L;
        const ey = y0 + Math.sin(a) * L;
        for (let k = 0; k < L / 3; k++) {
          const u = k / (L / 3);
          const x = x0 + (ex - x0) * u;
          const y = y0 + (ey - y0) * u;
          const n = 13 * (1 - u * 0.5);
          for (const sd of [-1, 1]) {
            p.strokeStyle = grey(R(0.5, 0.85), 1, 0.1);
            p.lineWidth = 2;
            p.beginPath();
            p.moveTo(x, y);
            p.lineTo(x + Math.cos(a + sd * 1.1) * n, y + Math.sin(a + sd * 1.1) * n);
            p.stroke();
          }
        }
        stem(p, [[x0, y0], [ex, ey]], 2, 0.32);
      }
      break;
    }
    case LEAF.frond: {
      // A palm frond: a curved rachis with long leaflets drooping both ways.
      const pts: [number, number][] = [];
      for (let k = 0; k <= 24; k++) {
        const u = k / 24;
        pts.push([CS / 2 + Math.sin(u * 1.3) * 14, CS - 4 - u * (CS - 12)]);
      }
      for (let k = 2; k < pts.length; k++) {
        const u = k / 24;
        const [x, y] = pts[k];
        for (const sd of [-1, 1]) leaf(p, x, y, -Math.PI / 2 + sd * (1.15 + u * 0.35), (1 - u * 0.65) * 104, 4.2, R(0.6, 0.88), 0.9);
      }
      stem(p, pts, 3, 0.5);
      break;
    }
    case LEAF.lance:
      spray(p, 4, (x, y, a) => leaf(p, x, y, a, R(40, 56), R(5, 7), R(0.58, 0.88), 0.95), { twigs: 5, spread: 1.15 });
      break;
  }
}

let atlas: THREE.DataTexture | null = null;

/** The leaf atlas (sRGB grey; alpha is the cut-out). */
export function leafAtlas(): THREE.DataTexture {
  if (atlas) return atlas;
  const cv = document.createElement('canvas');
  cv.width = ATLAS_W;
  cv.height = ATLAS_H;
  const p = cv.getContext('2d')!;
  for (let k = 0; k < 8; k++) {
    p.save();
    p.translate((k % COLS) * CS, Math.floor(k / COLS) * CS);
    p.beginPath();
    p.rect(2, 2, CS - 4, CS - 4);
    p.clip();
    paintCell(p, k);
    p.restore();
  }
  const img = p.getImageData(0, 0, ATLAS_W, ATLAS_H);
  const d = img.data;
  // Transparent pixels get a leafy grey (not black), so mipmaps don't darken the edges;
  // and the data goes straight to the GPU (no premultiplied canvas round trip).
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) (d[i] = 150), (d[i + 1] = 150), (d[i + 2] = 140);
  atlas = new THREE.DataTexture(new Uint8Array(d.buffer.slice(0)), ATLAS_W, ATLAS_H, THREE.RGBAFormat);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.magFilter = THREE.LinearFilter;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.generateMipmaps = true;
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;
  return atlas;
}

// ---- Bark --------------------------------------------------------------------------------

/** Bark kinds: scanned (CC0) or painted. */
export type BarkKind = 'brown' | 'pine' | 'willow' | 'palm' | 'cherry' | 'birch' | 'saguaro' | 'bamboo' | 'rock';
const SCANS: Partial<Record<BarkKind, string>> = { brown: 'bark_brown_02', pine: 'pine_bark', willow: 'bark_willow', palm: 'palm_bark', cherry: 'sakura_bark' };

const loader = new THREE.TextureLoader();
const cache = new Map<string, THREE.Texture>();
const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';

function load(file: string, srgb: boolean): THREE.Texture {
  const k = file;
  let t = cache.get(k);
  if (t) return t;
  t = loader.load(`${base}roadtrip/tex/${file}`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  cache.set(k, t);
  return t;
}

function painted(kind: BarkKind): THREE.Texture {
  const k = `painted-${kind}`;
  let t = cache.get(k);
  if (t) return t;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const p = cv.getContext('2d')!;
  seed = 4242 + kind.length * 31;
  if (kind === 'birch') {
    p.fillStyle = '#e8e4da';
    p.fillRect(0, 0, 256, 256);
    // Papery bands and dark lenticels, and the odd black scar.
    for (let k = 0; k < 140; k++) {
      p.fillStyle = grey(R(0.7, 0.95), 0.5);
      p.fillRect(R(0, 256), R(0, 256), R(20, 80), R(1, 3));
    }
    for (let k = 0; k < 110; k++) {
      p.fillStyle = `rgba(30,28,26,${R(0.55, 0.95)})`;
      const w = R(6, 30);
      p.fillRect(R(0, 256), R(0, 256), w, R(1.2, 3.2));
    }
    for (let k = 0; k < 9; k++) {
      p.fillStyle = 'rgba(25,22,20,0.9)';
      p.beginPath();
      p.ellipse(R(0, 256), R(0, 256), R(6, 16), R(3, 9), 0, 0, Math.PI * 2);
      p.fill();
    }
  } else if (kind === 'saguaro') {
    // Ribs running up the column, darker in the grooves, a fuzz of spines.
    for (let x = 0; x < 256; x++) {
      const r = 0.5 + 0.5 * Math.cos((x / 256) * Math.PI * 2 * 12);
      p.fillStyle = `rgb(${Math.round(70 + r * 40)},${Math.round(100 + r * 45)},${Math.round(62 + r * 26)})`;
      p.fillRect(x, 0, 1, 256);
    }
    for (let k = 0; k < 900; k++) {
      p.fillStyle = `rgba(230,220,190,${R(0.2, 0.6)})`;
      p.fillRect(Math.round(R(0, 12)) * (256 / 12) + R(-1, 1), R(0, 256), 1, 1);
    }
  } else {
    // Bamboo: green-gold culm, a node ring every so often.
    const g = p.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, '#6a8a32');
    g.addColorStop(0.5, '#8aa844');
    g.addColorStop(1, '#6a8a32');
    p.fillStyle = g;
    p.fillRect(0, 0, 256, 256);
    for (let k = 0; k < 60; k++) {
      p.fillStyle = `rgba(40,60,20,${R(0.05, 0.2)})`;
      p.fillRect(R(0, 256), 0, R(1, 3), 256);
    }
    for (const y of [60, 188]) {
      p.fillStyle = 'rgba(200,190,120,0.9)';
      p.fillRect(0, y, 256, 5);
      p.fillStyle = 'rgba(50,60,24,0.8)';
      p.fillRect(0, y + 5, 256, 3);
    }
  }
  t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(k, t);
  return t;
}

/** The colour (and, for scans, normal) maps of a bark. */
export function barkMaps(kind: BarkKind): { map: THREE.Texture; normal: THREE.Texture | null } {
  // Rock: the ground agent's CC0 cliff scan (shared, already loaded for the cliffs).
  if (kind === 'rock') return { map: load('cliff_side_diff_1k.jpg', true), normal: load('cliff_side_nor_gl_1k.jpg', false) };
  const scan = SCANS[kind];
  if (scan) return { map: load(`${scan}_diff_512.jpg`, true), normal: load(`${scan}_nor_gl_512.jpg`, false) };
  return { map: painted(kind), normal: kind === 'birch' ? null : null };
}
