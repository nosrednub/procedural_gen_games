// The front half of the painted cabin: the roof lining, the windscreen's frame and tint
// band with the rear-view mirror hanging from it, the passenger's sun visor folded up, the
// windscreen pillar, the front door's window (the side mirror outside it), the dashboard
// with the centre stack's vents, clock and dials, and the front door's panel in the gap
// beside the front seat. All drawn from the cabin box in cabin-geom.ts, so its lines run
// where the world's do. The driver's side (`driver`, lane.ts) is across the car from the child on the
// right seat, out of the frame to the left; on the left seat the child sits behind it, and the wheel
// stands over the dash past the headrest.
import { Painter, Pt } from './paint';
import { bands, loft, rings, specks, poly, line, oval, within, offset, lerpPt, onFaceRect, onFaceOval } from './cabin-kit';
import { pr, sideZ, belt, onSide, A, WS, DASH, B, BONNET, CONSOLE, ROOF_Y, A_PILLAR, FRONT_GLASS } from './cabin-geom';

// The cabin's palette: warm greys and browns, as in the references.
export const PAL = {
  ink: '#1a1512',
  line: '#2a211b',
  roof: ['#8c7c68', '#7e6f5c', '#706251', '#625547', '#55493e', '#483e35'],
  trim: ['#c7ab88', '#b39878', '#9d8468', '#86705a', '#6f5d4c', '#594b3f'],
  plastic: ['#5a524c', '#48423e', '#3a3532', '#2e2a28', '#242120'],
  dash: ['#4a4644', '#3a3735', '#2e2c2b', '#242322', '#1b1a1a'],
  cloth: ['#827260', '#746452', '#665848', '#584c3f', '#4a4037', '#3c342d'],
  rubber: '#151315',
  rubberHi: '#4b4750',
  chrome: ['#e6e4de', '#b9b6b0', '#85827e', '#57554f'],
};

/** The dash's face (the vertical face under its lip), across z and up y. */
export const dashFace = (z: number, y: number): Pt => pr(DASH.lipX, y, z);
/** The centre stack: two vents side by side, the clock under them, two dials under that (z and y, metres). */
export const STACK = {
  vents: [[-0.13, -0.008], [0.008, 0.13]] as Pt[],
  ventY: [0.795, 0.845] as Pt,
  /** The clock (z, z, y, y), and the radio beside it (z, z). */
  lcd: [0.045, 0.135, 0.735, 0.775] as const,
  radio: [-0.135, 0.032] as const,
  dials: [-0.09, 0, 0.09],
  dialY: 0.685,
};
/** The clock's four digits (z), two and two. */
export const CLOCK = [0.06, 0.077, 0.102, 0.119];

/** Where the instruments glow at night: the centre stack's middle, and the lit faces (polygons). */
export const DASH_GLOW: Pt = dashFace(0.09, 0.75);
export const INSTRUMENTS: Pt[][] = [onFaceRect(dashFace, STACK.lcd[0] + 0.006, 0.742, STACK.lcd[1] - 0.006, 0.768, 0.004), ...STACK.dials.map((z) => onFaceOval(dashFace, z, STACK.dialY, 0.011, 0.011, 12))];
/** The foot of the windscreen, across the car (the dash top's glare, the glow's reflection). */
export const WS_FOOT: Pt[] = [pr(WS.footX, WS.footY, -0.4), pr(WS.footX, WS.footY, 0.76)];
/** The middle of the windscreen's header (the roof by the glass, lit by what comes through it). */
export const WS_HEAD: Pt = pr(WS.headX, WS.headY, 0.2);

export function paintRoof(P: Painter, seed: number): void {
  // (The whole canvas: the picture, or with the overscan round it.)
  const [bx0, by0, bx1, by1] = P.bounds();
  const all = poly(P, [[bx0 - 2, by0 - 2], [bx1 + 2, by0 - 2], [bx1 + 2, by1 + 2], [bx0 - 2, by1 + 2]]);
  // Light from the windscreen and the side window: brighter low and to the right, darker up in the roof.
  rings(P, all, 300, 200, 640, 330, PAL.roof, [0, 0.3, 0.46, 0.6, 0.74, 0.88]);
  // Soft folds of the lining, running along the car (toward the road's vanishing point).
  const folds: Pt[][] = [0.5, 0.62, 0.74].map((z) => [pr(-0.3, ROOF_Y, z), pr(0.1, ROOF_Y, z), pr(WS.headX - 0.04, ROOF_Y, z)]);
  for (const f of folds) {
    // Broad and soft: a lit swell, dithered, over a shadowed trough.
    line(P, f.map(([x, y]) => [x + 9, y] as Pt), '#3e352d', 12, 0.12, true);
    line(P, f, '#b09f86', 14, 0.1, true);
    line(P, f.map(([x, y]) => [x - 2, y] as Pt), '#b09f86', 6, 0.1, true);
  }
  // The weave of the lining: fine flecks of light and dark.
  specks(P, all, '#5a4e42', 0.008, seed + 2);
  P.texture(all, 0.08, 0.1);
}

export function paintWindscreen(P: Painter, ws: Pt[]): void {
  const glass = poly(P, ws);
  // The tinted sun band across the top of the glass (see-through: it stays translucent).
  const g = (t: number, z: number) => pr(WS.headX + (WS.footX - WS.headX) * t, WS.headY + (WS.footY - WS.headY) * t, z);
  within(P, glass, () => {
    const band = poly(P, [g(-0.05, -0.6), g(-0.05, 0.9), g(0.05, 0.9), g(0.05, -0.6)]);
    P.fill(band, 'rgba(58,74,92,0.3)');
    // A dithered lower edge so the band fades in pixels, not a gradient.
    const edge = [g(0.05, -0.6), g(0.05, 0.9)];
    line(P, edge, 'rgba(58,74,92,0.26)', 4, 1);
    // A faint sheen across the glass, the windscreen's own reflection of the dash.
    P.fill(poly(P, [g(0.1, 0.05), g(0.1, 0.2), g(1, -0.05), g(1, -0.2)]), 'rgba(255,248,236,0.06)');
  });
  // The lip of the lining folding down over the top of the glass, and the seal.
  const head: Pt[] = [ws[0], ws[1]];
  const up = offset(head, -9);
  const lip = poly(P, [...up, ...head.slice().reverse()]);
  const la = lerpPt(up[0], up[1], 0.6);
  const lb = lerpPt(head[0], head[1], 0.6);
  bands(P, lip, la[0], la[1], lb[0], lb[1], ['#9c8b74', '#85755f', '#6a5c4c'], [0, 0.4, 0.75], 2);
  line(P, head, PAL.rubber, 5);
  line(P, offset(head, -2), '#3a3436', 1.2, 0.8);
  // The seal down the windscreen's right edge, and along its foot.
  line(P, [ws[1], ws[2]], PAL.rubber, 5);
  P.stroke(P.path(ws), PAL.ink, 2, 0.8);
}

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
/** A paint colour shaded toward black (k < 1) or white (k > 1). */
function shade(c: number, k: number): string {
  const ch = [(c >> 16) & 255, (c >> 8) & 255, c & 255].map((v) => Math.round(k <= 1 ? v * k : v + (255 - v) * (k - 1)));
  return hex((ch[0] << 16) | (ch[1] << 8) | ch[2]);
}

/**
 * The bonnet, out over the dash and through the windscreen: the car's own paint from the foot of
 * the glass to its nose, a raised middle with a crease down each side of it running at the road's
 * vanishing point, the sky in its lacquer, and the wipers parked along the foot. The child sits
 * low, so it is a shallow band; without it the road would run straight up under the dash.
 */
export function paintBonnet(P: Painter, ws: Pt[], paint: number): void {
  const { rearX, rearY, noseX, noseY, halfW } = { ...BONNET, ...P.inside?.bonnet };
  // Its height: falling to the nose, the middle standing up a little, the wings' crests up again at the sides.
  const at = (x: number, z: number) => {
    const u = Math.abs(z) / halfW;
    const crown = u < 0.5 ? 0.02 : u < 0.62 ? 0.02 - (u - 0.5) * 0.1 : u > 0.85 ? 0.008 + (0.15 - Math.abs(u - 0.92)) * 0.05 : 0.008;
    const t = (x - rearX) / (noseX - rearX);
    return pr(x, rearY + (noseY - rearY) * t ** 1.4 + crown * (1 - 0.6 * t), z);
  };
  const zs = Array.from({ length: 33 }, (_, i) => -halfW + (2 * halfW * i) / 32);
  // The nose: rounded away at its corners, seen from behind as the far edge.
  const noseAt = (z: number) => noseX - 0.5 * Math.max(0, Math.abs(z) / halfW - 0.55) ** 2 * 4;
  const far = zs.map((z) => at(noseAt(z), z));
  const near = zs.map((z) => at(rearX, z));
  within(P, poly(P, ws), () => P.part('bonnet', () => {
    const bon = poly(P, [...near, ...far.slice().reverse()]);
    // Darker close to the glass (the dash's shadow in the paint), the sky reflected toward the nose.
    loft(P, near, far, [shade(paint, 0.5), shade(paint, 0.68), shade(paint, 0.86), shade(paint, 1.0), shade(paint, 1.22)], [0, 0.18, 0.42, 0.68, 0.86], 1.5);
    // The raised middle's side falls away in shade; its edge and the wing's crest are lit.
    const run = (z: number, x0 = rearX, x1 = noseX - 0.06) => Array.from({ length: 9 }, (_, i) => at(x0 + ((x1 - x0) * i) / 8, z * (1 - 0.1 * (i / 8))));
    for (const s of [-1, 1]) {
      const c0 = run(s * halfW * 0.5);
      const c1 = run(s * halfW * 0.62);
      P.fill(poly(P, [...c0, ...c1.slice().reverse()]), shade(paint, 0.45), 0.55);
      line(P, c0, shade(paint, 1.5), 1.4, 0.8);
      line(P, run(s * halfW * 0.8), PAL.ink, 1, 0.55);
      line(P, run(s * halfW * 0.92), shade(paint, 1.45), 1.4, 0.7);
    }
    line(P, far, shade(paint, 1.55), 1.6, 0.85);
    P.stroke(bon, PAL.ink, 1.5, 0.8);
    // The black louvres under the glass, and the wipers parked across them.
    const cowl = poly(P, [...near, ...zs.slice().reverse().map((z) => pr(WS.footX, WS.footY, z))]);
    P.fill(cowl, '#1b1a1c');
    for (const [z0, z1] of [[-0.62, 0.02], [0.02, 0.62]] as Pt[]) {
      const arm = [pr(rearX - 0.02, rearY + 0.012, z0), pr(rearX - 0.05, rearY + 0.03, (z0 + z1) / 2), pr(rearX - 0.04, rearY + 0.014, z1)];
      line(P, arm, '#111012', 3.5);
      line(P, arm.map(([x, y]) => [x, y - 1.4] as Pt), '#6a686a', 1, 0.9);
    }
  }));
}

/** The rear-view mirror, hanging from the windscreen's header in the middle of the car: its right end shows, the rest when the head turns to the front. */
export function paintMirror(P: Painter, driver: 1 | -1): void {
  const x = WS.headX + 0.04;
  const f = (z: number, y: number) => pr(x - 0.25 * driver * z, y, z + 0.04); // (turned a little to the driver)
  const stem = [pr(WS.headX + 0.03, WS.headY - 0.03, 0), pr(x + 0.02, 1.575, 0)];
  line(P, stem, PAL.ink, 11);
  line(P, stem, '#3a3638', 7);
  const body = poly(P, onFaceRect(f, -0.132, 1.488, 0.132, 1.572, 0.026));
  bands(P, body, ...f(0, 1.572), ...f(0, 1.488), ['#4c484a', '#302d30', '#1e1c1f'], [0, 0.3, 0.7], 1);
  const glass = poly(P, onFaceRect(f, -0.122, 1.498, 0.122, 1.562, 0.02));
  const [cx, cy] = f(0, 1.53);
  mirrorView(P, glass, cx, cy, f(0.122, 1.53)[0] - f(-0.122, 1.53)[0], f(0, 1.498)[1] - f(0, 1.562)[1], -1);
  P.stroke(glass, '#0e0d0f', 1.5);
  P.stroke(body, PAL.ink, 2);
}

/** The front door's window: the mirror out beyond it, then its rubber and the little trim it stands on. */
export function paintFrontWindow(P: Painter): void {
  const fg = FRONT_GLASS;
  within(P, poly(P, fg), () => {
    // The side mirror, on its arm by the pillar's foot: its painted-black shell, and the road behind in its glass.
    const f = (u: number, y: number) => pr(1.17 + u * 0.25, y, 0.93 + u);
    const arm = poly(P, [pr(1.22, 0.86, 0.87), pr(1.22, 0.9, 0.87), f(0.06, 0.93), f(0.08, 0.88)]);
    P.fill(arm, '#1c1b1e');
    P.stroke(arm, PAL.ink, 1.5);
    const shell = poly(P, onFaceRect(f, 0, 0.875, 0.2, 1.02, 0.035));
    bands(P, shell, ...f(0.1, 1.02), ...f(0.1, 0.875), ['#4a474c', '#2f2d31', '#1c1b1e'], [0, 0.25, 0.7], 1);
    const glass = poly(P, onFaceRect(f, 0.014, 0.888, 0.186, 1.007, 0.026));
    const [cx, cy] = f(0.1, 0.95);
    mirrorView(P, glass, cx, cy, f(0.186, 0.95)[0] - f(0.014, 0.95)[0], f(0.1, 0.888)[1] - f(0.1, 1.007)[1], -1);
    P.stroke(glass, '#0e0d0f', 1.5);
    P.stroke(shell, PAL.ink, 2);
  });
  // The window's rubber, in from its frame all round, with one lit bead.
  P.stroke(P.path(fg), PAL.rubber, 8);
  P.stroke(P.path(fg), '#4b4750', 1.4, 0.9);
}

export function paintAPillar(P: Painter): void {
  // The pillar: a hard moulded trim from the dash up to the header, its rear edge lit from the side glass.
  const pil = poly(P, A_PILLAR);
  const [t0, t1, b1, b0] = A_PILLAR;
  loft(P, [t0, b0], [t1, b1], ['#6a5a4a', '#8c775f', '#ab9274', '#c0a684'], [0, 0.2, 0.5, 0.8]);
  P.texture(pil, 0.06, 0.1);
  // Where its face turns: a crease, lit along one side.
  line(P, [lerpPt(t0, t1, 0.36), lerpPt(b0, b1, 0.36)], '#5e4e40', 1.5, 0.8);
  line(P, [lerpPt(t0, t1, 0.43), lerpPt(b0, b1, 0.43)], '#dcc4a0', 1.2, 0.6);
  P.stroke(pil, PAL.line, 2, 0.95);
}

/** What lies behind the car, as the mirrors show it: the sky from its top down to the horizon, and the land from there toward us (a special trip has its own: trips.ts `mirror`). */
export const MIRROR: { sky: readonly [string, string, string]; land: readonly [string, string, string] } = {
  sky: ['#a9bfcc', '#d8cdb8', '#e8c9a0'],
  land: ['#8a8a5a', '#76784c', '#5e6440'],
};
/** The road behind, seen in a mirror: sky, a strip of land, the road narrowing to a point. */
export function mirrorView(P: Painter, glass: Path2D, cx: number, cy: number, w: number, h: number, flip = 1): void {
  within(P, glass, () => {
    const top = cy - h / 2;
    const hz = cy - h * 0.08;
    P.fill(glass, P.lin(0, top, 0, hz, [[0, MIRROR.sky[0]], [0.6, MIRROR.sky[1]], [1, MIRROR.sky[2]]]));
    // Fields to the horizon.
    const land = poly(P, [[cx - w, hz], [cx + w, hz], [cx + w, cy + h], [cx - w, cy + h]]);
    bands(P, land, 0, hz, 0, cy + h / 2, [...MIRROR.land], [0, 0.3, 0.7], 2);
    // The road, widening toward the mirror.
    const vx = cx + flip * w * 0.08;
    const road = poly(P, [[vx - 1, hz], [vx + 1, hz], [vx + flip * w * 0.5, cy + h], [vx - flip * w * 0.5, cy + h]]);
    P.fill(road, '#5b5a5c');
    line(P, [[vx, hz + 2], [vx + flip * w * 0.04, cy + h]], '#d8c060', 1, 0.8);
    // Glare across the glass.
    P.fill(poly(P, [[cx - w * 0.2, top], [cx + w * 0.05, top], [cx - w * 0.4, cy + h / 2], [cx - w * 0.65, cy + h / 2]]), 'rgba(255,255,255,0.16)');
  });
}

export function paintDash(P: Painter, driver: 1 | -1): void {
  // The top, from the foot of the glass back to the lip, and the face under the lip.
  const zL = -0.8;
  const zR = sideZ(DASH.topY) - 0.05;
  const T = DASH.topY;
  const X = DASH.lipX;
  const top = poly(P, [pr(WS.footX + 0.02, T, zL), pr(WS.footX + 0.02, T, zR), pr(X, T, zR), pr(X, T, zL)]);
  const face = poly(P, [pr(X, T, zL), pr(X, T, zR), pr(X, 0.2, zR), pr(X, 0.2, zL)]);
  const f0 = dashFace(0.2, T);
  const f1 = dashFace(0.2, 0.4);
  P.part('dash', () => {
    bands(P, face, f0[0], f0[1], f1[0], f1[1], PAL.dash, [0, 0.12, 0.3, 0.55, 0.8]);
    specks(P, face, '#3e3b39', 0.01, 11);
  });
  P.part('dashtop', () => {
    // (Soft grained vinyl: the sky lies on it toward the glass.)
    loft(P, [pr(WS.footX + 0.02, T, zL), pr(WS.footX + 0.02, T, zR)], [pr(X, T, zL), pr(X, T, zR)], ['#77716c', '#625d5a', '#524d4b', '#454140'], [0, 0.35, 0.65, 0.88]);
    P.texture(top, 0.06, 0.15);
    // The defroster's slot along the glass.
    line(P, [pr(1.31, T, 0.02), pr(1.31, T, zR - 0.08)], '#1a1819', 3);
    line(P, [pr(1.3, T, 0.02), pr(1.3, T, zR - 0.08)], '#8a847e', 1, 0.6);
  });
  // The hood over the driver's instruments.
  P.part('hood', () => {
    const hood = (z: number, y: number) => pr(X - 0.03, y, z);
    const h = poly(P, onFaceRect(hood, WHEEL.z * driver - 0.21, 0.72, WHEEL.z * driver + 0.21, 0.965, 0.05));
    bands(P, h, ...hood(WHEEL.z * driver, 0.965), ...hood(WHEEL.z * driver, 0.72), ['#5c5754', '#3a3735', '#262423'], [0, 0.15, 0.5], 2);
    P.stroke(h, PAL.ink, 2);
  });
  // The lip: a padded roll, lit along its crown, its shadow under it, and a thin bright strip below.
  P.part('lip', () => {
    loft(P, [pr(X, T + 0.004, zL), pr(X, T + 0.004, zR)], [dashFace(zL, T - 0.026), dashFace(zR, T - 0.026)], ['#6e6864', '#4c4846', '#2c2a29'], [0, 0.35, 0.75], 1.5);
    line(P, [pr(X, T + 0.002, zL), pr(X, T + 0.002, zR)], '#9a928a', 1.5, 0.9);
    line(P, [dashFace(zL, T - 0.028), dashFace(zR, T - 0.028)], PAL.ink, 2);
  });
  // ---- The centre stack: a panel a shade lighter, standing out by its outline ----
  P.part('stack', () => {
    const stack = poly(P, onFaceRect(dashFace, -0.16, 0.845, 0.16, 0.5, 0.012));
    bands(P, stack, ...dashFace(0, 0.845), ...dashFace(0, 0.5), ['#57524f', '#4a4644', '#3a3735', '#2b2928'], [0, 0.25, 0.55, 0.8], 2);
    P.stroke(stack, PAL.ink, 1.8);
    for (const [z0, z1] of STACK.vents) {
      const [y0, y1] = STACK.ventY;
      const v = poly(P, onFaceRect(dashFace, z0, y1, z1, y0, 0.006));
      P.fill(v, '#0f0e0f');
      within(P, v, () => {
        for (let i = 0; i < 4; i++) {
          const y = y0 + ((y1 - y0) * (i + 0.5)) / 4;
          line(P, [dashFace(z0, y), dashFace(z1, y)], '#5a5553', 3);
          line(P, [dashFace(z0, y + 0.003), dashFace(z1, y + 0.003)], '#8c8580', 1, 0.9);
        }
        line(P, [dashFace((z0 + z1) / 2, y0), dashFace((z0 + z1) / 2, y1)], '#2a2827', 2);
      });
      P.stroke(v, PAL.ink, 1.5);
    }
    // The radio, and the clock beside it: four amber digits behind dark glass.
    const [c0, c1, cy0, cy1] = STACK.lcd;
    const radio = poly(P, onFaceRect(dashFace, STACK.radio[0], cy1, STACK.radio[1], cy0, 0.004));
    P.fill(radio, '#1a1817');
    for (const z of [STACK.radio[0] + 0.02, STACK.radio[1] - 0.02]) {
      const k = poly(P, onFaceOval(dashFace, z, (cy0 + cy1) / 2, 0.012, 0.012, 16));
      P.fill(k, '#8a857e');
      P.stroke(k, PAL.ink, 1);
    }
    P.stroke(radio, PAL.ink, 1.5);
    const lcd = poly(P, onFaceRect(dashFace, c0, cy1, c1, cy0, 0.004));
    P.fill(lcd, '#141210');
    for (const z of CLOCK) digit(P, z, '#d8963e');
    P.stroke(lcd, '#8a837c', 1);
    // The heater's three dials: a ring, a cap, a pointer.
    STACK.dials.forEach((z, i) => {
      const rim = poly(P, onFaceOval(dashFace, z, STACK.dialY, 0.022, 0.022));
      P.fill(rim, '#1c1a1a');
      const cap = poly(P, onFaceOval(dashFace, z, STACK.dialY, 0.016, 0.016));
      bands(P, cap, ...dashFace(z, STACK.dialY + 0.016), ...dashFace(z, STACK.dialY - 0.016), ['#8a847e', '#5a5552', '#3a3735'], [0, 0.35, 0.7], 1);
      P.stroke(cap, PAL.ink, 1);
      const t = 0.6 + i * 1.1;
      line(P, [dashFace(z, STACK.dialY), dashFace(z + 0.013 * Math.cos(t), STACK.dialY + 0.013 * Math.sin(t))], '#f0ece4', 1.6);
    });
  });
  // The glovebox, before the passenger (from the right seat mostly behind the seat).
  P.part('glovebox', () => {
    const gb = poly(P, onFaceRect(dashFace, 0.42 * -driver - 0.2, 0.77, 0.42 * -driver + 0.2, 0.56, 0.015));
    P.stroke(gb, '#121112', 1.5);
  });
  P.stroke(top, PAL.ink, 1.5, 0.8);
  P.stroke(face, PAL.ink, 2, 0.8);
  // ---- The centre console, running back between the seats: its lit top, its side toward us ----
  P.part('console', () => {
    const C = CONSOLE;
    const c = (x: number, y: number, z: number) => pr(x, y, z);
    loft(P, [c(X, C.top, -C.half), c(C.back, C.top, -C.half)], [c(X, C.top, C.half), c(C.back, C.top, C.half)], ['#4a4542', '#5c5651'], [0, 0.5]);
    P.fill(poly(P, [c(X, C.top, C.half), c(C.back, C.top, C.half), c(C.back, 0.25, C.half), c(X, 0.25, C.half)]), '#2d2a28');
    line(P, [c(X, C.top, C.half), c(C.back, C.top, C.half)], '#8a827a', 1.6, 0.8);
    P.stroke(poly(P, [c(X, C.top, C.half), c(C.back, C.top, C.half), c(C.back, 0.25, C.half), c(X, 0.25, C.half)]), PAL.ink, 1.8);
  });
}

/** The steering wheel: how far across the car its middle is, its place along and up, and its size (as car-body.ts has it). */
const WHEEL = { z: 0.41, x: 0.8, y: 0.93, r: 0.185 };
/** The wheel on its column: a grained rim, thick as a thumb, two spokes and the pad in the middle, its top leaning away. */
export function paintWheel(P: Painter, driver: 1 | -1): void {
  const zc = WHEEL.z * driver;
  // (Its face: u across, v up it; it leans forward at the top by 30 degrees or so.)
  const f = (u: number, v: number): Pt => pr(WHEEL.x + 0.52 * v, WHEEL.y + 0.85 * v, zc + u);
  const ring = (r: number, n = 48): Pt[] => Array.from({ length: n + 1 }, (_, i) => f(r * Math.cos((i / n) * Math.PI * 2), r * Math.sin((i / n) * Math.PI * 2)));
  // The column, down into the dash.
  P.fill(poly(P, [f(-0.03, -0.02), f(0.03, -0.02), dashFace(zc + 0.03, 0.8), dashFace(zc - 0.03, 0.8)]), '#1b1a1a');
  // The spokes, and the pad.
  for (const s of [-1, 1]) {
    const spoke = poly(P, [f(s * 0.05, 0.025), f(s * (WHEEL.r - 0.01), 0.035), f(s * (WHEEL.r - 0.01), 0.002), f(s * 0.05, -0.03)]);
    P.fill(spoke, '#2e2a28');
    line(P, [f(s * 0.05, 0.025), f(s * (WHEEL.r - 0.01), 0.035)], '#7a726b', 1.2, 0.8);
    P.stroke(spoke, PAL.ink, 1.4);
  }
  const pad = poly(P, onFaceRect(f, -0.07, 0.045, 0.07, -0.06, 0.03));
  bands(P, pad, ...f(0, 0.045), ...f(0, -0.06), ['#57504b', '#3f3a37', '#2b2826'], [0, 0.3, 0.7], 1);
  P.stroke(pad, PAL.ink, 1.6);
  // The rim: inked round, dark, its upper half lit from the glass.
  const mid = ring(WHEEL.r);
  const w = Math.hypot(f(WHEEL.r + 0.013, 0)[0] - f(WHEEL.r - 0.013, 0)[0], f(WHEEL.r + 0.013, 0)[1] - f(WHEEL.r - 0.013, 0)[1]);
  line(P, mid, PAL.ink, w + 3);
  line(P, mid, '#332e2b', w);
  line(P, ring(WHEEL.r + 0.004).slice(2, 23), '#5d5650', w * 0.45);
  line(P, ring(WHEEL.r + 0.008).slice(4, 21), '#a89c90', 1.4, 0.9);
}

/** One of the clock's digits: a slim block on the dash's face, its middle at z. */
export function digit(P: Painter, z: number, color: string): void {
  const y = (STACK.lcd[2] + STACK.lcd[3]) / 2;
  P.fill(poly(P, onFaceRect(dashFace, z - 0.0055, y + 0.012, z + 0.0055, y - 0.012)), color);
  P.fill(poly(P, onFaceRect(dashFace, z - 0.0025, y + 0.008, z + 0.0025, y + 0.002)), '#141210');
  P.fill(poly(P, onFaceRect(dashFace, z - 0.0025, y - 0.002, z + 0.0025, y - 0.008)), '#141210');
}

export function paintFrontDoor(P: Painter): void {
  // The front door in the gap beside the seat: its padded cap along the belt, the panel, the armrest.
  const out = sideZ(0.86) - 0.03;
  const x0 = B.front - 0.1; // (its rear end runs in behind the pillar)
  const x1 = A.rearBase + 0.05;
  const f = (x: number, d: number) => pr(x, belt(x) - d, out);
  const door = poly(P, [f(x0, 0), f(x1, 0), pr(x1, 0.2, out), pr(x0, 0.2, out)]);
  const d0 = f(0.5, 0);
  const d1 = f(0.5, 0.45);
  bands(P, door, d0[0], d0[1], d1[0], d1[1], ['#6c5e51', '#5f5247', '#4f453c', '#403832', '#332d29'], [0, 0.18, 0.38, 0.6, 0.82]);
  P.texture(door, 0.08, 0.25);
  // The cap: its top out to the glass, its face turning down.
  const capTop = poly(P, [onSide(x0, belt(x0)), onSide(x1, belt(x1)), f(x1, 0), f(x0, 0)]);
  P.fill(capTop, '#a08c76');
  loft(P, [f(x0, 0), f(x1, 0)], [f(x0, 0.045), f(x1, 0.045)], ['#8f7a66', '#725f4e', '#554639'], [0, 0.4, 0.75], 1.5);
  line(P, [f(x0, 0), f(x1, 0)], '#cbb394', 1.4, 0.8);
  line(P, [f(x0, 0.045), f(x1, 0.045)], PAL.ink, 1.6, 0.9);
  // The armrest: its lit top standing in from the door, its face under it.
  const arm = (x: number, y: number, i: number) => pr(x, y, out - i);
  P.fill(poly(P, [arm(x0, 0.64, 0), arm(1, 0.64, 0), arm(1, 0.64, 0.07), arm(x0, 0.64, 0.07)]), '#7c6a57');
  P.fill(poly(P, [arm(x0, 0.64, 0.07), arm(1, 0.64, 0.07), arm(1, 0.59, 0.07), arm(x0, 0.59, 0.07)]), '#463b33');
  line(P, [arm(x0, 0.59, 0.07), arm(1, 0.59, 0.07)], PAL.ink, 1.4, 0.8);
  line(P, [arm(x0, 0.64, 0.07), arm(1, 0.64, 0.07)], '#c2a888', 1.4, 0.8);
  P.stroke(door, PAL.line, 2, 0.9);
  // The window's sill seal along the belt.
  line(P, [onSide(x0, belt(x0)), onSide(x1, belt(x1))], PAL.rubber, 6);
}

export function paintVisor(P: Painter): void {
  // The passenger's sun visor, folded up flat against the lining behind the header: a stitched vinyl
  // pad on its hinge at the outer end, only its near corner inside the picture.
  const y = ROOF_Y - 0.02;
  const v = (z: number, x: number) => pr(x, y, z);
  const outline = onFaceRect(v, 0.08, WS.headX - 0.04, 0.64, WS.headX - 0.24, 0.03);
  const visor = poly(P, outline);
  bands(P, visor, ...v(0.5, WS.headX - 0.24), ...v(0.5, WS.headX - 0.04), ['#b3a184', '#a08f75', '#8a7a63', '#766854'], [0, 0.2, 0.55, 0.85], 2);
  P.texture(visor, 0.06, 0.12);
  P.stroke(poly(P, onFaceRect(v, 0.095, WS.headX - 0.055, 0.625, WS.headX - 0.225, 0.022)), '#5e5244', 1, 0.7);
  line(P, [v(0.11, WS.headX - 0.24), v(0.61, WS.headX - 0.24)], '#d8c6a6', 1.5, 0.8);
  P.stroke(visor, PAL.line, 2.2);
  const [hx, hy] = v(0.655, WS.headX - 0.07);
  const hinge = oval(P, hx, hy, 8, 5, 0.3);
  bands(P, hinge, hx, hy - 5, hx, hy + 5, ['#9a8c7a', '#6e6458', '#4e4640'], [0, 0.4, 0.75], 1);
  P.stroke(hinge, PAL.line, 1.5);
}
