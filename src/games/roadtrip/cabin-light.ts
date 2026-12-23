// The light inside the car, painted fresh each frame over the cabin (which is
// painted once): warm patches of sun thrown through the windows onto the door, the
// seats and the child's things, sliding as the road turns and the sun climbs or
// sinks; and dust motes drifting in the beams. The cabin's own lights at night
// (the dashboard's glow, the tablet awake) are painted once by paintGlow into a
// layer of their own, which the frame (compose.ts) adds untinted.
//
// Call it on the overlay right after the interior is drawn and before the hand:
// patches land only on what's painted (source-atop), never in the open windows.
import type { Pt } from './paint';
import { SEAT_BACK, HEADREST, HEAD_RIM, BACK_RIM, TABLET_SCREEN, TABLET_LIT } from './cabin-seat';
import { DASH_GLOW, INSTRUMENTS, WS_FOOT, WS_HEAD } from './cabin-front';
import { paneShape, GLASS_TOP, PILLAR_FACE } from './cabin-side';

// The lowered glass: the light pass leaves it alone (sun patches belong on the cabin, not on the glass).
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

/** The middle of the tablet's lit screen, and where it and its spill of light are (reference x0, y0, x1, y1). */
const TABLET_MID: Pt = [(TABLET_LIT[0][0] + TABLET_LIT[2][0]) / 2, (TABLET_LIT[0][1] + TABLET_LIT[2][1]) / 2];
export const TABLET_BOX = [TABLET_MID[0] - 84, TABLET_MID[1] - 84, TABLET_MID[0] + 84, TABLET_MID[1] + 84] as const;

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
      const edge = 300 - 260 * sr;
      clip([SEAT_BACK, HEADREST], () => {
        // The side window's light, slanting down across the seat, split by the pillar's shadow.
        patch([[edge, top], [edge + 150, top - 24], [edge + 90, 760], [edge - 60, 760]], 0.42 * wB);
        patch([[edge + 180, top - 28], [edge + 320, top - 50], [edge + 260, 760], [edge + 120, 760]], 0.42 * wB);
      });
    }

    // Through our own window (sun on our side): low across the seat in front and the things in its
    // pocket, and up the pillar's lower trim; it slides forward as the sun goes behind.
    const wR = clamp01(sr * 1.4) * strength;
    if (wR > 0.01) {
      const shift = Math.max(-260, Math.min(260, (-sa / Math.max(0.25, sr)) * 120));
      const y0 = 700 - 70 * (1 - el);
      clip(SEAT_BACK, () => {
        patch([[250 + shift, y0], [430 + shift, y0 - 40], [390 + shift, 770], [210 + shift, 770]], 0.4 * wR);
      });
      // ...and a band of it up the pillar's lower trim.
      clip([[541, 480], [604, 500], [600, 560], [590, 760], [541, 760]], () => {
        patch([[470, 560 + 80 * el], [620, 600 + 80 * el], [620, 660 + 80 * el], [470, 620 + 80 * el]], 0.3 * wR);
      });
      // A sliver of light along the headrest's and the bolster's window side.
      used = true;
      g.globalAlpha = 0.9 * wR * clamp01(0.4 + sa);
      g.strokeStyle = `rgb(${rgb})`;
      g.lineWidth = Math.max(1, 3 * kx);
      g.beginPath();
      for (const rim of [HEAD_RIM, BACK_RIM.slice(0, 4)]) rim.forEach(([x, y], i) => (i ? g.lineTo(x * kx, y * ky) : g.moveTo(x * kx, y * ky)));
      g.stroke();
    }

    // Through the windscreen (sun ahead): the pillar's face goes gold as in the pictures,
    // the dash top glares, and the roof by the glass takes the bounce.
    const wF = clamp01(sa * 1.3) * strength;
    if (wF > 0.01) {
      clip(PILLAR_FACE, () => patch([[380, 60], [620, 40], [620, 470], [380, 470]], 0.36 * wF * (0.6 + 0.4 * w)));
      const [fa, fb] = WS_FOOT;
      patch([fa, fb, [fb[0] - 4, fb[1] + 10], [fa[0] - 4, fa[1] + 10]], 0.22 * wF);
      ctx.globalAlpha = 0.16 * wF;
      const gr = ctx.createRadialGradient(WS_HEAD[0] * kx, WS_HEAD[1] * ky, 0, WS_HEAD[0] * kx, WS_HEAD[1] * ky, 260 * kx);
      gr.addColorStop(0, `rgba(${rgb},1)`);
      gr.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, 520 * kx, 420 * ky);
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

  ctx.restore();

  ctx.save();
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

/**
 * The cabin's own lights, painted once at full strength into a layer of their own
 * (the frame adds it on top, untinted, scaled by the night, so it really glows in the
 * dark instead of being dimmed with the rest of the car): the instruments' soft teal
 * on the dash and the door beside it, a wash on the roof lining over the windscreen,
 * a rim of it round the headrest and the seat's shoulder, its reflection along the
 * foot of the windscreen, and the tablet's screen awake (TABLET_BOX marks where; the
 * frame lights that part on its own, when the tablet wakes).
 * @param ctx      the glow layer (same size as the overlay), cleared
 * @param interior the painted cabin (its alpha masks the light onto what's painted)
 */
export function paintGlow(ctx: CanvasRenderingContext2D, interior: HTMLCanvasElement): void {
  const kx = ctx.canvas.width / W;
  const ky = ctx.canvas.height / H;
  ctx.save();
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  // On the dash and the front door beside it.
  ctx.globalAlpha = 0.8;
  const [gx, gy] = DASH_GLOW;
  const gr = ctx.createRadialGradient(gx * kx, gy * ky, 0, gx * kx, gy * ky, 150 * kx);
  gr.addColorStop(0, 'rgba(160,244,230,0.85)');
  gr.addColorStop(0.4, 'rgba(110,210,200,0.4)');
  gr.addColorStop(1, 'rgba(90,180,180,0)');
  ctx.fillStyle = gr;
  ctx.fillRect((gx - 160) * kx, (gy - 160) * ky, 320 * kx, 320 * ky);
  // The instrument faces themselves: small bright dials and a strip of digits.
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(190,255,240,0.9)';
  for (const q of INSTRUMENTS) {
    ctx.beginPath();
    q.forEach(([x, y], i) => (i ? ctx.lineTo(x * kx, y * ky) : ctx.moveTo(x * kx, y * ky)));
    ctx.closePath();
    ctx.fill();
  }
  // A faint wash up on the roof lining over the windscreen.
  ctx.globalAlpha = 0.35;
  const gr2 = ctx.createRadialGradient(WS_HEAD[0] * kx, WS_HEAD[1] * ky, 0, WS_HEAD[0] * kx, WS_HEAD[1] * ky, 200 * kx);
  gr2.addColorStop(0, 'rgba(140,230,220,0.6)');
  gr2.addColorStop(1, 'rgba(140,230,220,0)');
  ctx.fillStyle = gr2;
  ctx.fillRect(0, 0, 480 * kx, (WS_HEAD[1] + 120) * ky);
  // The front seat's back and headrest face us, away from the dash: no light on them.
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-out';
  for (const shape of [SEAT_BACK, HEADREST]) {
    ctx.beginPath();
    shape.forEach(([x, y], i) => (i ? ctx.lineTo(x * kx, y * ky) : ctx.moveTo(x * kx, y * ky)));
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  // Rim light round the headrest and the seat's shoulder, silhouetted against the dash.
  ctx.globalAlpha = 0.6;
  ctx.strokeStyle = 'rgb(170,250,236)';
  ctx.lineWidth = Math.max(1, 2 * kx);
  ctx.beginPath();
  for (const rim of [HEAD_RIM, BACK_RIM.slice(0, 3)]) rim.forEach(([x, y], i) => (i ? ctx.lineTo(x * kx, y * ky) : ctx.moveTo(x * kx, y * ky)));
  ctx.stroke();
  // The tablet awake: its glow spilling on the seat round it, then the screen (painted after the mask).
  ctx.globalAlpha = 0.7;
  const [tx, ty] = TABLET_MID;
  const gt = ctx.createRadialGradient(tx * kx, ty * ky, 0, tx * kx, ty * ky, 84 * kx);
  gt.addColorStop(0, 'rgba(170,210,255,0.7)');
  gt.addColorStop(1, 'rgba(170,210,255,0)');
  ctx.fillStyle = gt;
  ctx.fillRect(TABLET_BOX[0] * kx, TABLET_BOX[1] * ky, (TABLET_BOX[2] - TABLET_BOX[0]) * kx, (TABLET_BOX[3] - TABLET_BOX[1]) * ky);
  // Only on what's painted.
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(interior, 0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.globalCompositeOperation = 'source-over';
  // The glow's reflection along the foot of the windscreen (over the open glass).
  ctx.globalAlpha = 0.5;
  const [wx, wy] = [WS_FOOT[0][0] + (WS_FOOT[1][0] - WS_FOOT[0][0]) * 0.4, WS_FOOT[0][1] + (WS_FOOT[1][1] - WS_FOOT[0][1]) * 0.4];
  const gw = ctx.createRadialGradient(wx * kx, wy * ky, 0, wx * kx, wy * ky, 120 * kx);
  gw.addColorStop(0, 'rgba(160,250,236,0.8)');
  gw.addColorStop(1, 'rgba(160,250,236,0)');
  ctx.fillStyle = gw;
  ctx.fillRect((wx - 130) * kx, (wy - 40) * ky, 260 * kx, 40 * ky);
  // The tablet's screen: a pale page with a picture and a few rows of text on it.
  ctx.globalAlpha = 1;
  const quad = (pts: Pt[], color: string) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * kx, y * ky) : ctx.moveTo(x * kx, y * ky)));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  // (On the screen as painted, cabin-seat.ts, and only as far down as it stands out of the pocket.)
  const [q0, q1, q2, q3] = TABLET_SCREEN;
  const at = (u: number, v: number): Pt => {
    const top: Pt = [q0[0] + (q1[0] - q0[0]) * u, q0[1] + (q1[1] - q0[1]) * u];
    const bot: Pt = [q3[0] + (q2[0] - q3[0]) * u, q3[1] + (q2[1] - q3[1]) * u];
    return [top[0] + (bot[0] - top[0]) * v, top[1] + (bot[1] - top[1]) * v];
  };
  ctx.beginPath();
  TABLET_LIT.forEach(([x, y], i) => (i ? ctx.lineTo(x * kx, y * ky) : ctx.moveTo(x * kx, y * ky)));
  ctx.closePath();
  ctx.clip();
  const rect = (u0: number, v0: number, u1: number, v1: number, color: string) => quad([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], color);
  rect(0.02, 0.05, 0.98, 0.95, 'rgb(120,160,210)');
  rect(0.06, 0.14, 0.42, 0.62, 'rgb(150,210,170)');
  rect(0.1, 0.42, 0.38, 0.6, 'rgb(110,170,120)');
  for (let i = 0; i < 4; i++) rect(0.5, 0.16 + i * 0.18, 0.92 - (i % 2) * 0.16, 0.24 + i * 0.18, 'rgb(200,224,250)');
  rect(0.06, 0.74, 0.42, 0.84, 'rgb(250,210,120)');
  ctx.restore();
}
