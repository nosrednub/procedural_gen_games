// The child's arm and hand, painted each frame in the pose of the reference: the
// forearm rising from the bottom of the picture, the hand flat with its back to
// us, fingers together and pointing up and to the right, the thumb lifted. It
// moves by its fingertips; the hand tilts with the line it rides.
//
// Drawn in reference coordinates (1344 × 756) onto a small canvas, made crisp
// (hard edges, stepped colours), then laid onto the overlay.
import type { Pt } from './paint';

/**
 * The reference pose (the second picture): the forearm rising from the bottom
 * right, the hand reaching forward into the wind (to the left on screen), a
 * little up, palm down, thumb underneath. Fingertips here; the hand points this
 * many radians above level, toward the left.
 */
export const REST_TIP: Pt = [600, 430];
export const REST_LIFT = 0.42;
/** Screen angle of the hand for a lift (pointing left): what `draw` takes. */
export const handAngle = (lift: number) => Math.PI - lift;
/** The forearm's direction from the wrist down to the elbow (as in the reference): it keeps this angle wherever the hand is. */
const ARM_DIR: Pt = [0.5, 0.866];
/** Wrist to the tip of the middle finger. */
const HAND_LEN = 205;
const REF_BOTTOM = 756;

const C = {
  outline: '#7a3a2a',
  crease: '#a85a42',
  shade: '#c97f5c',
  base: '#e9a679',
  light: '#f5bd8f',
  glow: '#fcd2a8',
  nail: '#f6cdb0',
  knuckle: '#d4886a',
};

export class Hand2D {
  private cv = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  /** Where on the overlay the last hand was drawn (pixels), for anyone who asks. */
  box = { x: 0, y: 0, w: 0, h: 0 };

  constructor() {
    this.ctx = this.cv.getContext('2d', { willReadFrequently: true })!;
  }

  /**
   * Draw onto `out` (the overlay, kx/ky pixels per reference unit): fingertips at
   * `tip`, the hand pointing `angle` radians above level.
   */
  draw(out: CanvasRenderingContext2D, kx: number, ky: number, tip: Pt, angle: number): void {
    const W = out.canvas.width;
    const H = out.canvas.height;
    // A scratch canvas the size of the overlay's lower-right part, where the arm can be.
    const x0 = Math.floor(W * 0.2);
    const y0 = 0;
    const cw = W - x0;
    const ch = H;
    if (this.cv.width !== cw || this.cv.height !== ch) {
      this.cv.width = cw;
      this.cv.height = ch;
    }
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cw, ch);
    c.setTransform(kx, 0, 0, ky, -x0, -y0);

    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    // Hand frame: +x toward the fingertips, +y toward the little-finger side (screen-down when level).
    const wrist: Pt = [tip[0] - ca * HAND_LEN, tip[1] + sa * HAND_LEN];
    const toScreen = (x: number, y: number): Pt => [wrist[0] + x * ca + y * sa, wrist[1] - x * sa + y * ca];

    // ---- The forearm: from the wrist down to the elbow below the picture ----
    // The elbow: down the fixed arm direction, past the bottom of the picture.
    const al = Math.max(200, (REF_BOTTOM + 120 - wrist[1]) / ARM_DIR[1]);
    const ELBOW: Pt = [wrist[0] + ARM_DIR[0] * al, wrist[1] + ARM_DIR[1] * al];
    const ux = -ARM_DIR[0];
    const uy = -ARM_DIR[1];
    const px = -uy; // across the arm (toward its upper-left edge... the lit side)
    const py = ux;
    const wTop = toScreen(-4, -31);
    const wBot = toScreen(-4, 33);
    // Which side of the arm the thumb edge of the wrist is on, so the outline doesn't cross.
    const sgn = (wTop[0] - wBot[0]) * px + (wTop[1] - wBot[1]) * py > 0 ? 1 : -1;
    const far = (k: number, side: number): Pt => [ELBOW[0] + ux * al * k + px * side * sgn, ELBOW[1] + uy * al * k + py * side * sgn];
    const arm = new Path2D();
    const e1 = far(0.05, 84);
    const e2 = far(0.05, -86);
    const m1 = far(0.55, 56);
    const m2 = far(0.55, -58);
    arm.moveTo(...e1);
    arm.bezierCurveTo(m1[0], m1[1], wTop[0] - px * 4, wTop[1] - py * 4, ...wTop);
    arm.lineTo(...wBot);
    arm.bezierCurveTo(m2[0], m2[1], m2[0], m2[1], ...e2);
    arm.closePath();
    const g = c.createLinearGradient(e1[0], e1[1], e2[0], e2[1]);
    g.addColorStop(0, C.light);
    g.addColorStop(0.12, C.glow);
    g.addColorStop(0.3, C.light);
    g.addColorStop(0.62, C.base);
    g.addColorStop(1, C.shade);
    c.fillStyle = g;
    c.fill(arm);
    // A long soft highlight down the lit side, and the shadowed underside.
    c.save();
    c.clip(arm);
    c.strokeStyle = C.glow;
    c.globalAlpha = 0.55;
    c.lineWidth = 10;
    const h1 = far(0.25, 62);
    c.beginPath();
    c.moveTo(...h1);
    c.quadraticCurveTo(...far(0.7, 40), wTop[0] + 4, wTop[1] + 8);
    c.stroke();
    c.globalAlpha = 0.5;
    c.strokeStyle = '#b8704f';
    c.lineWidth = 16;
    c.beginPath();
    c.moveTo(...far(0.1, -96));
    c.quadraticCurveTo(...far(0.62, -62), wBot[0], wBot[1]);
    c.stroke();
    c.restore();

    // ---- The hand: one silhouette (back, thumb, fingers), shaded inside; the outline comes later ----
    c.save();
    c.translate(...wrist);
    c.rotate(-angle);
    c.scale(1.1, 1.1);
    const hg = c.createLinearGradient(0, -44, 0, 40);
    hg.addColorStop(0, C.light);
    hg.addColorStop(0.3, C.glow);
    hg.addColorStop(0.62, C.base);
    hg.addColorStop(1, C.shade);
    const back = blob([[-10, -30], [30, -38], [72, -42], [112, -36], [130, -20], [133, 2], [126, 24], [98, 36], [52, 38], [12, 36], [-10, 32]]);
    const thumb = blob([[40, -32], [58, -50], [74, -64], [88, -74], [98, -75], [101, -67], [92, -52], [82, -40], [72, -33]]);
    const fingers: [number, number, number][] = [
      [-26, 198, 17],
      [-8, 207, 17.5],
      [10, 200, 16.5],
      [27, 182, 14.5],
    ];
    const shapes = fingers.map(([y, len, w], k) => {
      const droop = -(2 + (3 - k) * 1.4); // the tips curl down a little (screen-down is the thumb side now)
      return { y, len, w, droop, p: blob([[96, y - w / 2], [150, y - w / 2], [len - 10, y - w / 2 + droop], [len, y + droop], [len - 8, y + w / 2 + droop], [150, y + w / 2], [96, y + w / 2]]) };
    });
    c.fillStyle = hg;
    for (const f of shapes) c.fill(f.p);
    c.fill(thumb);
    c.fill(back);
    // The thumb's underside in shadow.
    c.save();
    c.clip(thumb);
    c.fillStyle = C.shade;
    c.globalAlpha = 0.55;
    c.beginPath();
    c.moveTo(70, -30);
    c.lineTo(104, -70);
    c.lineTo(110, -30);
    c.fill();
    c.restore();
    // Folds between the fingers: thin, a darker skin tone, fading toward the knuckles.
    c.strokeStyle = C.crease;
    c.lineWidth = 1.4;
    for (let k = 0; k < shapes.length - 1; k++) {
      const a1 = shapes[k];
      const a2 = shapes[k + 1];
      const yy = (a1.y + a1.w / 2 + a2.y - a2.w / 2) / 2;
      c.globalAlpha = 0.9;
      c.beginPath();
      c.moveTo(128, yy);
      c.quadraticCurveTo(165, yy + 1, Math.min(a1.len, a2.len) - 4, yy + (a1.droop + a2.droop) / 2);
      c.stroke();
    }
    c.globalAlpha = 1;
    // Knuckles: small rosy marks on each finger, two rows.
    c.fillStyle = C.knuckle;
    for (const f of shapes)
      for (const kx2 of [140, 172]) {
        if (kx2 > f.len - 14) continue;
        c.globalAlpha = 0.75;
        c.fillRect(kx2 - 3, f.y - 3 + (kx2 > 150 ? f.droop * 0.4 : 0), 5, 4);
      }
    for (const [x, y] of [[114, -22], [118, -6], [115, 10], [108, 24]]) {
      c.globalAlpha = 0.6;
      c.fillRect(x - 3, y - 2.5, 6, 5);
    }
    c.globalAlpha = 1;
    // Nails, catching the light.
    for (const f of shapes) nail(c, f.len - 8, f.y + f.droop - 1.5, 0.06, 8, f.w * 0.55);
    nail(c, 94, -69, -0.6, 8, 9);
    // Light across the back of the hand (tendons), and the warm glow along its top edge.
    c.save();
    c.clip(back);
    c.globalAlpha = 0.4;
    c.strokeStyle = C.glow;
    c.lineWidth = 5;
    for (const y of [-18, -3, 12]) {
      c.beginPath();
      c.moveTo(16, y * 0.5);
      c.lineTo(110, y);
      c.stroke();
    }
    c.restore();
    c.restore();

    // ---- Crisp it: hard edges and stepped colours, like the rest of the picture ----
    c.setTransform(1, 0, 0, 1, 0, 0);
    // Only the box around the arm and hand needs finishing.
    const bx0 = Math.max(0, Math.floor((Math.min(e1[0], e2[0], wrist[0], tip[0]) - 80) * kx - x0) - 4);
    const bx1 = Math.min(cw, Math.ceil((Math.max(e1[0], e2[0], wrist[0], tip[0]) + 80) * kx - x0) + 4);
    const by0 = Math.max(0, Math.floor((Math.min(tip[1], wrist[1]) - 150) * ky) - 4);
    const bw = Math.max(1, bx1 - bx0);
    const bh = Math.max(1, ch - by0);
    const img = c.getImageData(bx0, by0, bw, bh);
    const d = img.data;
    // Skin in bands (fewer steps than elsewhere: it reads as painted pixels), hard edges.
    const q = 255 / 26;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 110) {
        d[i + 3] = 0;
        continue;
      }
      d[i + 3] = 255;
      d[i] = Math.round(d[i] / q) * q;
      d[i + 1] = Math.round(d[i + 1] / q) * q;
      d[i + 2] = Math.round(d[i + 2] / q) * q;
    }
    // A dark outline, one pixel (two on big screens), just inside the silhouette.
    const t = Math.max(1, Math.round(kx * 1.6));
    const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < bw && y < bh && d[(y * bw + x) * 4 + 3] > 0;
    const edge: number[] = [];
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        if (!solid(x, y)) continue;
        let e = false;
        for (let k = 1; k <= t && !e; k++) e = !solid(x - k, y) || !solid(x + k, y) || !solid(x, y - k) || (y + k < bh && !solid(x, y + k));
        if (e) edge.push((y * bw + x) * 4);
      }
    for (const i of edge) {
      d[i] = 0x7a;
      d[i + 1] = 0x3a;
      d[i + 2] = 0x2a;
    }
    c.putImageData(img, bx0, by0);
    out.drawImage(this.cv, x0, y0);
    this.box = { x: x0, y: y0, w: cw, h: ch };
  }
}

function blob(pts: Pt[]): Path2D {
  const p = new Path2D();
  const n = pts.length;
  const get = (i: number) => pts[(i + n) % n];
  p.moveTo(...pts[0]);
  for (let i = 0; i < n; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    const t = 1 / 6;
    p.bezierCurveTo(p1[0] + (p2[0] - p0[0]) * t, p1[1] + (p2[1] - p0[1]) * t, p2[0] - (p3[0] - p1[0]) * t, p2[1] - (p3[1] - p1[1]) * t, p2[0], p2[1]);
  }
  p.closePath();
  return p;
}

function nail(c: CanvasRenderingContext2D, x: number, y: number, rot: number, l: number, w: number): void {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.fillStyle = C.nail;
  c.beginPath();
  c.ellipse(0, 0, l / 2, w / 2, 0, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = C.crease;
  c.lineWidth = 1;
  c.stroke();
  c.restore();
}
