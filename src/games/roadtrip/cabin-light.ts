// The light inside the car, painted fresh each frame over the cabin (which is
// painted once): warm patches of sun thrown through the windows onto the door, the
// seats and the child's things, sliding as the road turns and the sun climbs or
// sinks; dust motes drifting in the beams; and at night, the dashboard's glow.
//
// Call it on the overlay right after the interior is drawn and before the hand:
// patches land only on what's painted (source-atop), never in the open windows.
import type { Pt } from './paint';
import { SEAT_BACK, HEADREST, CHILD_SEAT } from './cabin-seat';
import { paneShape, GLASS_TOP, PILLAR_FACE } from './cabin-side';

// The lowered glass: the light pass leaves it alone (the weather's shader recognises its edge by colour).
const PANE: Pt[] = (() => {
  // Only the part that shows above the sill: the corner and the top edge, then back along the sill.
  const out = paneShape(GLASS_TOP[0], GLASS_TOP[1]);
  const sillAt = (x: number) => 500 + ((x - 604) * (742 - 500)) / (1344 - 604);
  const vis = out.slice(1, out.length - 2);
  const last = vis[vis.length - 1];
  return [[vis[0][0] + 2, sillAt(vis[0][0]) + 3], ...vis, [last[0], sillAt(last[0]) + 3]];
})();

/**
 * The direction toward the sun in the car's own frame (a unit vector):
 * `ahead` along the car's nose, `up` to the sky, `right` toward the side window we look out of.
 */
export interface SunInCar {
  right: number;
  up: number;
  ahead: number;
}

const W = 1344;
const H = 756;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Dither patterns for the patches' soft edges, one per warmth step.
const fringes = new Map<string, CanvasPattern>();
function fringe(ctx: CanvasRenderingContext2D, rgb: string): CanvasPattern {
  let p = fringes.get(rgb);
  if (!p) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 2;
    const g = cv.getContext('2d')!;
    g.fillStyle = `rgb(${rgb})`;
    g.fillRect(0, 0, 1, 1);
    g.fillRect(1, 1, 1, 1);
    p = ctx.createPattern(cv, 'repeat')!;
    fringes.set(rgb, p);
  }
  return p;
}

let layer: CanvasRenderingContext2D | null = null;
/** A scratch layer the size of the overlay, kept between frames. */
function scratch(w: number, h: number): CanvasRenderingContext2D {
  if (!layer || layer.canvas.width !== w || layer.canvas.height !== h) {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    layer = cv.getContext('2d')!;
  }
  return layer;
}

/** A tiny hash for the motes, so a frame at time t always looks the same. */
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// The sill line of the side window (kept in step with LAYOUT.sill).
const S0: Pt = [604, 500];
const SK = (742 - 500) / (1344 - 604);
const sill = (x: number) => S0[1] + (x - S0[0]) * SK;

/**
 * Paint the light inside the car for this frame.
 * @param ctx    the overlay, holding the interior just drawn (any size, 16:9)
 * @param sun    direction toward the sun in the car's frame (see SunInCar)
 * @param warmth 0 (white midday light) .. 1 (deep golden hour)
 * @param night  0 (day) .. 1 (full night)
 * @param t      seconds (drives the motes; the same t paints the same frame)
 */
export function paintLight(ctx: CanvasRenderingContext2D, sun: SunInCar, warmth: number, night: number, t: number): void {
  const kx = ctx.canvas.width / W;
  const ky = ctx.canvas.height / H;
  const w = clamp01(warmth);
  const day = clamp01(1 - night * 1.6);
  const strength = day * smooth(-0.03, 0.1, sun.up);
  // The colour of the light: pale gold at midday, deep amber low in the evening.
  const rgb = `255,${Math.round(236 - 46 * w)},${Math.round(200 - 84 * w)}`;
  const hx = Math.hypot(sun.right, sun.ahead) || 1;
  const sr = sun.right / hx;
  const sa = sun.ahead / hx;
  const el = clamp01(sun.up);

  // Sun patches are drawn on a scratch layer, masked to the painted cabin, then laid on
  // with overlay (light surfaces flare, dark ones warm) and a touch of screen.
  const L = scratch(ctx.canvas.width, ctx.canvas.height);
  let used = false;
  const g = L;
  const poly = (pts: Pt[]) => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x * kx, y * ky) : g.moveTo(x * kx, y * ky)));
    g.closePath();
  };
  /** A patch of sun: a flat fill with a one-step dithered rim, the pixel way of a soft edge. */
  const patch = (pts: Pt[], a: number) => {
    if (a < 0.01) return;
    used = true;
    poly(pts);
    g.globalAlpha = Math.min(1, a);
    g.fillStyle = `rgb(${rgb})`;
    g.fill();
    g.globalAlpha = Math.min(1, a * 0.6);
    g.lineWidth = Math.max(2, 5 * kx);
    g.strokeStyle = fringe(g, rgb);
    g.stroke();
  };
  const clip = (pts: Pt[] | Pt[][], draw: () => void) => {
    g.save();
    g.beginPath();
    for (const ring of (typeof pts[0][0] === 'number' ? [pts] : pts) as Pt[][]) {
      ring.forEach(([x, y], i) => (i ? g.lineTo(x * kx, y * ky) : g.moveTo(x * kx, y * ky)));
      g.closePath();
    }
    g.clip();
    draw();
    g.restore();
  };
  L.clearRect(0, 0, L.canvas.width, L.canvas.height);

  ctx.save();
  // Everything but the glass.
  ctx.beginPath();
  ctx.rect(0, 0, ctx.canvas.width, ctx.canvas.height);
  PANE.forEach(([x, y], i) => (i ? ctx.lineTo(x * kx, y * ky) : ctx.moveTo(x * kx, y * ky)));
  ctx.closePath();
  ctx.clip('evenodd');
  ctx.globalCompositeOperation = 'source-atop';
  if (strength > 0.01) {
    // A warm cast over everything, stronger in the golden hour.
    ctx.globalAlpha = (0.03 + 0.06 * w) * strength;
    ctx.fillStyle = `rgb(${rgb})`;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    // Through the far side's windows (sun on the left): long bright bands on our door,
    // broken by the far pillar's shadow; higher sun throws them lower, sun ahead slides them back.
    const wL = clamp01(-sr * 1.4) * strength;
    if (wL > 0.01) {
      const d0 = 30 + 200 * el;
      const shift = Math.max(-420, Math.min(420, (sa / Math.max(0.25, -sr)) * 160));
      clip([[574, 500], S0, [1344, 742], [1344, 760], [570, 760]], () => {
        for (const [x0, x1] of [[560, 860], [930, 1360]] as Pt[]) {
          const a = x0 + shift;
          const c = x1 + shift;
          patch([[a, sill(a) + d0], [c, sill(c) + d0], [c - 30, sill(c) + d0 + 150], [a - 30, sill(a) + d0 + 150]], 0.75 * wL);
        }
      });
    }

    // Through the rear window behind us (sun behind): over the front seat's back and headrest,
    // the roof's shadow edge lower as the sun climbs, the pillar's shadow sliding with the side light.
    const wB = clamp01(-sa * 1.3) * strength;
    if (wB > 0.01) {
      const top = 300 + 260 * el;
      const edge = 150 - 260 * sr;
      clip([SEAT_BACK, HEADREST], () => {
        // The side window's light, slanting down across the seat, split by the pillar's shadow.
        patch([[edge, top], [edge + 150, top - 24], [edge + 90, 760], [edge - 60, 760]], 0.42 * wB);
        patch([[edge + 180, top - 28], [edge + 320, top - 50], [edge + 260, 760], [edge + 120, 760]], 0.42 * wB);
      });
    }

    // Through our own window (sun on our side): across our seat, the juice box and the
    // tablet, and up the pillar's lower trim; it slides forward as the sun goes behind.
    const wR = clamp01(sr * 1.4) * strength;
    if (wR > 0.01) {
      const shift = Math.max(-260, Math.min(260, (-sa / Math.max(0.25, sr)) * 120));
      const y0 = 700 - 70 * (1 - el);
      clip(CHILD_SEAT, () => {
        patch([[380 + shift, y0], [560 + shift, y0 - 10], [520 + shift, 770], [340 + shift, 770]], 0.5 * wR);
      });
      // ...and a band of it up the pillar's lower trim.
      clip([[486, 470], [600, 480], [580, 560], [574, 760], [486, 760]], () => {
        patch([[470, 560 + 80 * el], [620, 600 + 80 * el], [620, 660 + 80 * el], [470, 620 + 80 * el]], 0.3 * wR);
      });
      // A sliver of light along the headrest's and the bolster's window side.
      used = true;
      g.globalAlpha = 0.9 * wR * clamp01(0.4 + sa);
      g.strokeStyle = `rgb(${rgb})`;
      g.lineWidth = Math.max(1, 3 * kx);
      g.beginPath();
      for (const [x, y, m] of [[156, 300, 0], [190, 318, 1], [199, 362, 1], [197, 436, 1]] as [number, number, number][]) (m ? g.lineTo(x * kx, y * ky) : g.moveTo(x * kx, y * ky));
      g.moveTo(326 * kx, 520 * ky);
      g.lineTo(348 * kx, 556 * ky);
      g.lineTo(356 * kx, 640 * ky);
      g.stroke();
    }

    // Through the windscreen (sun ahead): the pillar's face goes gold as in the pictures,
    // the dash top glares, and the roof by the glass takes the bounce.
    const wF = clamp01(sa * 1.3) * strength;
    if (wF > 0.01) {
      clip(PILLAR_FACE, () => patch([[380, 60], [620, 40], [620, 470], [380, 470]], 0.36 * wF * (0.6 + 0.4 * w)));
      patch([[196, 392], [356, 392], [366, 400], [196, 400]], 0.22 * wF);
      ctx.globalAlpha = 0.16 * wF;
      const gr = ctx.createRadialGradient(170 * kx, 180 * ky, 0, 170 * kx, 180 * ky, 260 * kx);
      gr.addColorStop(0, `rgba(${rgb},1)`);
      gr.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, 460 * kx, 420 * ky);
    }
  }
  g.globalAlpha = 1;
  if (used) {
    // Only where the cabin is painted (the glass, being see-through, takes a little).
    L.globalCompositeOperation = 'destination-in';
    L.drawImage(ctx.canvas, 0, 0);
    L.globalCompositeOperation = 'source-over';
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.8;
    ctx.drawImage(L.canvas, 0, 0);
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.3;
    ctx.drawImage(L.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
  }

  // At night: the dashboard's instruments glow, soft teal on the dash, the edge of the
  // headrest and the pillar, and a little of it in the bottom of the windscreen.
  const glow = smooth(0.35, 0.9, night);
  if (glow > 0.01) {
    // On the dash and the front door beside it.
    ctx.globalAlpha = 0.8 * glow;
    const gr = ctx.createRadialGradient(250 * kx, 430 * ky, 0, 250 * kx, 430 * ky, 150 * kx);
    gr.addColorStop(0, 'rgba(160,244,230,0.85)');
    gr.addColorStop(0.4, 'rgba(110,210,200,0.4)');
    gr.addColorStop(1, 'rgba(90,180,180,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(100 * kx, 330 * ky, 330 * kx, 220 * ky);
    // A faint wash up on the roof lining over the windscreen.
    ctx.globalAlpha = 0.35 * glow;
    const gr2 = ctx.createRadialGradient(220 * kx, 190 * ky, 0, 220 * kx, 190 * ky, 200 * kx);
    gr2.addColorStop(0, 'rgba(140,230,220,0.6)');
    gr2.addColorStop(1, 'rgba(140,230,220,0)');
    ctx.fillStyle = gr2;
    ctx.fillRect(0, 60 * ky, 440 * kx, 160 * ky);
    // Rim light round the headrest and the seat's shoulder, silhouetted against the dash.
    ctx.globalAlpha = 0.9 * glow;
    ctx.strokeStyle = 'rgb(170,250,236)';
    ctx.lineWidth = Math.max(1, 2 * kx);
    ctx.beginPath();
    ctx.moveTo(190 * kx, 330 * ky);
    ctx.lineTo(198 * kx, 362 * ky);
    ctx.lineTo(197 * kx, 438 * ky);
    ctx.lineTo(186 * kx, 476 * ky);
    ctx.moveTo(272 * kx, 503 * ky);
    ctx.lineTo(322 * kx, 517 * ky);
    ctx.lineTo(344 * kx, 550 * ky);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  if (glow > 0.01) {
    // The glow's reflection along the foot of the windscreen (over the open glass).
    ctx.globalAlpha = 0.5 * glow;
    const gr = ctx.createRadialGradient(250 * kx, 392 * ky, 0, 250 * kx, 392 * ky, 120 * kx);
    gr.addColorStop(0, 'rgba(160,250,236,0.8)');
    gr.addColorStop(1, 'rgba(160,250,236,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(190 * kx, 360 * ky, 170 * kx, 32 * ky);
  }

  // Dust motes, drifting and turning over in the light: bright where the sun is low and warm.
  const motes = strength * (0.45 + 0.55 * w) * clamp01(0.35 + Math.abs(sr) + Math.max(0, -sa));
  if (motes > 0.02) {
    const px = Math.max(1, Math.round(kx * 1.5));
    ctx.fillStyle = `rgb(${rgb})`;
    for (let i = 0; i < 40; i++) {
      const h1 = hash(i);
      const h2 = hash(i + 50);
      const h3 = hash(i + 100);
      // Each drifts slowly back and down, wobbling, wrapping round the beam.
      const span = 520;
      const x = 400 + ((h1 * span + t * (4 + 6 * h3) + Math.sin(t * (0.3 + h2 * 0.4) + i) * 14) % span);
      const y = 140 + ((h2 * 500 + t * (2 + 3 * h1) + Math.sin(t * (0.5 + h3 * 0.5) + i * 1.7) * 10) % 500);
      // Inside the beam: a slanting band from the window down toward the seats.
      const across = (x - 400) - (y - 140) * 0.55;
      const inBeam = smooth(-40, 40, across) * (1 - smooth(260, 340, across));
      const twinkle = 0.5 + 0.5 * Math.sin(t * (1.5 + 2 * h3) + i * 2.3);
      const a = motes * inBeam * (0.25 + 0.6 * twinkle);
      if (a < 0.03) continue;
      ctx.globalAlpha = Math.min(0.85, a);
      const s = h3 > 0.8 ? px * 2 : px;
      ctx.fillRect(Math.round(x * kx), Math.round(y * ky), s, s);
    }
  }
  ctx.restore();
}
