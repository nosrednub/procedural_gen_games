// The front half of the painted cabin: the roof lining, the windscreen's frame and
// tint band, the passenger's sun visor folded up and the grab handle over the front
// door, the windscreen pillar, the front door's window (the side mirror outside it),
// the dashboard with the centre stack's vent and clock, and the front door panel
// (almost all of it hidden behind the front seat). All drawn from the cabin box in
// cabin-geom.ts, so its lines run where the world's do. The rear-view mirror, the
// dome light and the driver's side are out of the frame to the left at this angle.
import { Painter, Pt } from './paint';
import { bands, rings, specks, poly, line, oval, within, offset, lerpPt } from './cabin-kit';
import { pr, sideZ, belt, onSide, A, WS, DASH, B, BONNET, A_PILLAR, FRONT_GLASS } from './cabin-geom';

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

/** A rectangle on the dash's face (the vertical face under its lip), across z and up y. */
const onFace = (z0: number, z1: number, y0: number, y1: number): Pt[] => [pr(DASH.lipX, y1, z0), pr(DASH.lipX, y1, z1), pr(DASH.lipX, y0, z1), pr(DASH.lipX, y0, z0)];

/** Where the instruments glow at night: the centre stack's middle, and the lit faces (polygons). */
export const DASH_GLOW: Pt = pr(DASH.lipX, 0.72, 0.06);
export const INSTRUMENTS: Pt[][] = [onFace(0.0, 0.16, 0.695, 0.725), onFace(0.04, 0.07, 0.62, 0.65), onFace(0.1, 0.13, 0.62, 0.65)];
/** The foot of the windscreen, across the car (the dash top's glare, the glow's reflection). */
export const WS_FOOT: Pt[] = [pr(WS.footX, WS.footY, -0.4), pr(WS.footX, WS.footY, 0.74)];
/** The middle of the windscreen's header (the roof by the glass, lit by what comes through it). */
export const WS_HEAD: Pt = pr(WS.headX, WS.headY, 0.2);

export function paintRoof(P: Painter, seed: number, windows: Pt[][]): void {
  // (The whole canvas: the picture, or with the overscan round it.)
  const [bx0, by0, bx1, by1] = P.bounds();
  const all = poly(P, [[bx0 - 2, by0 - 2], [bx1 + 2, by0 - 2], [bx1 + 2, by1 + 2], [bx0 - 2, by1 + 2]]);
  // Light from the windscreen and the side window: brighter low and to the right, darker up in the roof.
  rings(P, all, 300, 200, 640, 330, PAL.roof, [0, 0.3, 0.46, 0.6, 0.74, 0.88]);
  // Soft folds of the lining, running along the car (toward the road's vanishing point).
  const folds: Pt[][] = [0.5, 0.62, 0.74].map((z) => [pr(-0.3, 1.66, z), pr(0.2, 1.66, z), pr(0.66, 1.66, z)]);
  for (const f of folds) {
    // Broad and soft: a lit swell, dithered, over a shadowed trough.
    line(P, f.map(([x, y]) => [x + 9, y] as Pt), '#3e352d', 12, 0.12, true);
    line(P, f, '#b09f86', 14, 0.1, true);
    line(P, f.map(([x, y]) => [x - 2, y] as Pt), '#b09f86', 6, 0.1, true);
  }
  // The weave of the lining: fine flecks of light and dark.
  specks(P, all, '#5a4e42', 0.008, seed + 2);
  P.texture(all, 0.08, 0.1);
  for (const w of windows) P.cut(P.path(w));
}

export function paintWindscreen(P: Painter, ws: Pt[]): void {
  const glass = poly(P, ws);
  // The tinted sun band across the top of the glass (see-through: it stays translucent).
  const g = (t: number, z: number) => pr(WS.headX + (WS.footX - WS.headX) * t, WS.headY + (WS.footY - WS.headY) * t, z);
  within(P, glass, () => {
    const band = poly(P, [g(-0.05, -0.6), g(-0.05, 0.9), g(0.11, 0.9), g(0.11, -0.6)]);
    P.fill(band, 'rgba(58,74,92,0.34)');
    // A dithered lower edge so the band fades in pixels, not a gradient.
    const edge = [g(0.11, -0.6), g(0.11, 0.9)];
    line(P, edge, 'rgba(58,74,92,0.3)', 4, 1);
    // A faint sheen across the glass, the windscreen's own reflection of the dash.
    P.fill(poly(P, [g(0.1, 0.05), g(0.1, 0.2), g(1, -0.05), g(1, -0.2)]), 'rgba(255,248,236,0.06)');
  });
  // The lip of the lining folding down over the top of the glass, and the seal.
  const head: Pt[] = [ws[0], ws[1]];
  const up = offset(head, -14);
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
 * The bonnet, out through the windscreen: the car's own paint from the foot of the glass to
 * its nose, the sky in its lacquer toward the front, the two creases along it, and the
 * wipers parked along the foot. Without it the road would run straight up under the dash.
 */
export function paintBonnet(P: Painter, ws: Pt[], paint: number): void {
  const { rearX, rearY, noseX, noseY, halfW } = BONNET;
  const at = (x: number, z: number) => pr(x, rearY + (noseY - rearY) * ((x - rearX) / (noseX - rearX)) + 0.03 * (1 - (z / halfW) ** 2), z);
  const outline: Pt[] = [];
  for (let i = 0; i <= 8; i++) outline.push(at(rearX, -halfW - 0.3 + ((2 * halfW + 0.3) * i) / 8));
  for (let i = 0; i <= 6; i++) outline.push(at(rearX + ((noseX - 0.25 - rearX) * i) / 6, halfW));
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI;
    const z = halfW * Math.cos(a);
    outline.push(at(noseX - 0.25 + 0.25 * Math.sin(a) ** 0.6, z));
  }
  for (let i = 0; i <= 4; i++) outline.push(at(noseX - 0.25 - ((noseX - 0.25 - rearX) * i) / 4, -halfW - 0.3));
  const glass = poly(P, ws);
  within(P, glass, () => {
    const bon = poly(P, outline, true, 0.2);
    const near = at(rearX, 0.2);
    const far = at(noseX, 0.2);
    // Darker close to the glass (the dash's shadow in the paint), the sky reflected toward the nose.
    bands(P, bon, near[0], near[1], far[0], far[1], [shade(paint, 0.55), shade(paint, 0.72), shade(paint, 0.86), shade(paint, 1.0), shade(paint, 1.18)], [0, 0.2, 0.45, 0.7, 0.9], 2);
    P.texture(bon, 0.06, 0.15);
    // The two creases running out along it, each a lit edge over a shadowed one.
    for (const z of [-0.38, 0.38]) {
      const c = [at(rearX + 0.05, z), at(noseX - 0.4, z * 0.92)];
      line(P, c, shade(paint, 0.5), 2, 0.6);
      line(P, c.map(([x, y]) => [x, y - 1.5] as Pt), shade(paint, 1.35), 1, 0.7);
    }
    // Its nose: a lit lip against the road.
    line(P, outline.slice(15, 26), shade(paint, 1.45), 1.5, 0.8, true);
    P.stroke(bon, PAL.ink, 1.5, 0.7);
    // The wipers, parked along the foot of the glass: dark arms and their rubber blades.
    for (const [z0, z1] of [[-0.62, 0.05], [0.0, 0.62]] as Pt[]) {
      const arm = [pr(rearX - 0.04, rearY + 0.035, z0), pr(rearX - 0.07, rearY + 0.05, z1)];
      line(P, arm, '#151414', 4);
      line(P, arm.map(([x, y]) => [x, y - 2] as Pt), '#5a5858', 1, 0.8);
    }
  });
}

export function paintAPillar(P: Painter): void {
  // The front door's window: its frame, and the side mirror outside it.
  const fg = FRONT_GLASS;
  // The side mirror: its housing on its arm, and the road behind in its glass.
  const h0 = pr(1.06, 0.92, 0.97);
  const h1 = pr(1.06, 1.07, 0.97);
  const h2 = pr(1.15, 1.07, 1.2);
  const h3 = pr(1.15, 0.92, 1.2);
  const housing = poly(P, [h0, h1, lerpPt(h1, h2, 0.5), h2, h3, lerpPt(h3, h0, 0.5)], true, 0.3);
  bands(P, housing, h1[0], h1[1], h3[0], h3[1], ['#3a383c', '#2a282c', '#1c1b1e'], [0, 0.35, 0.7]);
  const mg = [pr(1.075, 0.935, 0.99), pr(1.075, 1.055, 0.99), pr(1.14, 1.055, 1.18), pr(1.14, 0.935, 1.18)];
  const glass = poly(P, mg, true, 0.3);
  const c = lerpPt(mg[0], mg[2], 0.5);
  mirrorView(P, glass, c[0], c[1], Math.abs(mg[2][0] - mg[0][0]), Math.abs(mg[0][1] - mg[1][1]), 0.9);
  P.stroke(glass, '#0e0d0f', 1.5);
  P.stroke(housing, PAL.ink, 2);
  // The window's frame: a fat rubber channel with a lighter lip inside.
  P.stroke(P.path(fg), PAL.rubber, 10);
  P.stroke(P.path(fg), '#3c383e', 5);
  P.stroke(P.path(fg), '#1c1a1d', 2);
  line(P, offset([fg[0], fg[1]], -6), '#5e5a64', 1.2, 0.9);

  // The pillar: a padded trim from the dash up to the header, lit from the side glass.
  const pil = poly(P, A_PILLAR);
  const [t0, t1, b1, b0] = A_PILLAR;
  bands(P, pil, t0[0], t0[1], t1[0], t1[1], ['#a48c70', '#8f7a62', '#786652', '#5f5144'], [0, 0.3, 0.6, 0.85]);
  P.texture(pil, 0.08, 0.18);
  // Its crest, catching the light, and the shadowed side by the windscreen.
  line(P, [lerpPt(t0, t1, 0.35), lerpPt(b0, b1, 0.3)], '#c2a986', 1.5, 0.7);
  line(P, [lerpPt(t0, t1, 0.08), lerpPt(b0, b1, 0.08)], '#5a4a3c', 2, 0.6);
  P.stroke(pil, PAL.line, 2, 0.9);
}

/** The road behind, seen in a mirror: sky, a strip of land, the road narrowing to a point. */
export function mirrorView(P: Painter, glass: Path2D, cx: number, cy: number, w: number, h: number, flip = 1): void {
  within(P, glass, () => {
    const top = cy - h / 2;
    const hz = cy - h * 0.08;
    P.fill(glass, P.lin(0, top, 0, hz, [[0, '#a9bfcc'], [0.6, '#d8cdb8'], [1, '#e8c9a0']]));
    // Fields to the horizon.
    const land = poly(P, [[cx - w, hz], [cx + w, hz], [cx + w, cy + h], [cx - w, cy + h]]);
    bands(P, land, 0, hz, 0, cy + h / 2, ['#8a8a5a', '#76784c', '#5e6440'], [0, 0.3, 0.7], 2);
    // The road, widening toward the mirror.
    const vx = cx + flip * w * 0.08;
    const road = poly(P, [[vx - 1, hz], [vx + 1, hz], [vx + flip * w * 0.5, cy + h], [vx - flip * w * 0.5, cy + h]]);
    P.fill(road, '#5b5a5c');
    line(P, [[vx, hz + 2], [vx + flip * w * 0.04, cy + h]], '#d8c060', 1, 0.8);
    // Glare across the glass.
    P.fill(poly(P, [[cx - w * 0.2, top], [cx + w * 0.05, top], [cx - w * 0.4, cy + h / 2], [cx - w * 0.65, cy + h / 2]]), 'rgba(255,255,255,0.16)');
  });
}

export function paintDash(P: Painter): void {
  // The top, from the foot of the glass back to the lip, and the face under the lip.
  const zL = -0.6;
  const zR = sideZ(DASH.topY) - 0.06;
  const top = poly(P, [pr(WS.footX + 0.02, DASH.topY, zL), pr(WS.footX + 0.02, DASH.topY, zR), pr(DASH.lipX, DASH.topY - 0.02, zR), pr(DASH.lipX, DASH.topY - 0.02, zL)]);
  const face = poly(P, [pr(DASH.lipX, DASH.topY - 0.02, zL), pr(DASH.lipX, DASH.topY - 0.02, zR), pr(DASH.lipX, 0.2, zR), pr(DASH.lipX, 0.2, zL)]);
  const f0 = pr(DASH.lipX, 0.86, 0.2);
  const f1 = pr(DASH.lipX, 0.4, 0.2);
  bands(P, face, f0[0], f0[1], f1[0], f1[1], PAL.dash, [0, 0.07, 0.2, 0.5, 0.8]);
  specks(P, face, '#3e3b39', 0.02, 11);
  const a = pr(WS.footX, DASH.topY, 0.2);
  const b = pr(DASH.lipX, DASH.topY, 0.2);
  bands(P, top, a[0], a[1], b[0], b[1], ['#5a5654', '#4a4644', '#3e3b39'], [0, 0.4, 0.8], 2);
  // The lip catches the sky: a pale line along its edge, and its shadow under it.
  const lip = [pr(DASH.lipX, DASH.topY - 0.02, zL), pr(DASH.lipX, DASH.topY - 0.02, zR)];
  line(P, lip, '#7a7470', 2);
  line(P, lip.map(([x, y]) => [x, y + 3] as Pt), '#2a2828', 1, 0.8);
  // The centre stack: a pair of vents, the clock's little amber display, and a dial.
  for (const [z0, z1] of [[-0.12, -0.01], [0.01, 0.12]]) {
    const v = poly(P, onFace(z0, z1, 0.75, 0.81));
    P.fill(v, '#141314');
    within(P, v, () => {
      for (let y = 0.755; y < 0.81; y += 0.012) {
        line(P, [pr(DASH.lipX, y, z0), pr(DASH.lipX, y, z1)], '#4e4b4a', 2.5);
        line(P, [pr(DASH.lipX, y + 0.003, z0), pr(DASH.lipX, y + 0.003, z1)], '#6e6a66', 1, 0.8);
      }
    });
    P.stroke(v, '#5c5856', 2);
    P.stroke(v, PAL.ink, 1);
  }
  const lcd = poly(P, onFace(0.0, 0.16, 0.69, 0.73));
  P.fill(lcd, '#141210');
  for (let i = 0; i < 4; i++) {
    const z = 0.02 + i * 0.033 + (i > 1 ? 0.012 : 0);
    P.fill(poly(P, onFace(z, z + 0.022, 0.698, 0.722)), '#c88a3a');
  }
  P.stroke(lcd, '#4a4644', 1.2);
  for (const z of [0.055, 0.115]) {
    const [x, y] = pr(DASH.lipX, 0.635, z);
    const dial = oval(P, x, y, 8, 9);
    bands(P, dial, x - 8, y - 9, x + 8, y + 9, ['#6a6662', '#3e3b39', '#262423'], [0, 0.4, 0.75], 1);
    line(P, [[x, y], [x + 4, y - 6]], '#d8d4ce', 1.2);
    P.stroke(dial, PAL.ink, 1.2);
  }
  // The passenger's vent at the far end (mostly behind the seat), and the glovebox seam.
  const pv = poly(P, onFace(0.5, 0.68, 0.76, 0.81));
  P.fill(pv, '#141314');
  P.stroke(pv, '#5c5856', 1.5);
  line(P, [pr(DASH.lipX, 0.66, 0.24), pr(DASH.lipX, 0.66, zR)], '#121112', 1.5, 0.9);
  P.stroke(top, PAL.ink, 1.5, 0.8);
  P.stroke(face, PAL.ink, 2, 0.8);
}

export function paintFrontDoor(P: Painter): void {
  // Almost all of it behind the front seat: the panel under the window, its padded rail along the belt.
  const z = 0.8;
  const x0 = B.front;
  const x1 = A.rearBase;
  const door = poly(P, [pr(x0, belt(x0) - 0.01, z), pr(x1, belt(x1) - 0.01, z), pr(x1, 0.2, z), pr(x0, 0.2, z)]);
  const d0 = pr(x0, belt(x0), z);
  const d1 = pr(x0, 0.4, z);
  bands(P, door, d0[0], d0[1], d1[0], d1[1], ['#7a6e60', '#6c6155', '#5c534a', '#4c453e', '#3e3833'], [0, 0.12, 0.3, 0.55, 0.8]);
  P.texture(door, 0.1, 0.2);
  const rail = poly(P, [pr(x0, belt(x0) - 0.005, z), pr(x1, belt(x1) - 0.005, z), pr(x1, belt(x1) - 0.06, z), pr(x0, belt(x0) - 0.06, z)]);
  bands(P, rail, d0[0], d0[1], d0[0], d0[1] + 20, ['#a09080', '#847566', '#665a4e'], [0, 0.35, 0.7], 2);
  P.stroke(rail, PAL.line, 1.5, 0.9);
  // The armrest's top edge.
  line(P, [pr(x0, 0.62, z - 0.04), pr(x1, 0.6, z - 0.04)], '#a69482', 3);
  P.stroke(door, PAL.line, 2, 0.9);
  // The window's sill seal along the belt.
  line(P, [onSide(x0, belt(x0)), onSide(x1, belt(x1))], PAL.rubber, 8);
}

export function paintVisor(P: Painter): void {
  // The passenger's sun visor, folded up flat against the lining just behind the header.
  const zi = 0.1;
  const zo = 0.66;
  const v = (x: number, z: number) => pr(x, 1.62, z);
  const vis = [v(0.52, zi), v(0.52, zo), v(0.73, zo), v(0.73, zi)];
  const visor = poly(P, [vis[0], lerpPt(vis[0], vis[1], 0.5), vis[1], lerpPt(vis[1], vis[2], 0.5), vis[2], lerpPt(vis[2], vis[3], 0.5), vis[3], lerpPt(vis[3], vis[0], 0.5)], true, 0.15);
  bands(P, visor, vis[0][0], vis[0][1], vis[3][0], vis[3][1], ['#b3a184', '#9e8d73', '#887962', '#716452', '#5c5144'], [0, 0.12, 0.4, 0.7, 0.88]);
  P.texture(visor, 0.08, 0.25);
  // Its stitched edge, the vanity mirror's cover, its lit front edge.
  P.stroke(P.path([v(0.535, zi + 0.02), v(0.535, zo - 0.02), v(0.715, zo - 0.02), v(0.715, zi + 0.02)]), '#5e5244', 1, 0.6);
  const cover = poly(P, [v(0.57, 0.28), v(0.57, 0.5), v(0.68, 0.5), v(0.68, 0.28)]);
  bands(P, cover, vis[0][0], vis[0][1], vis[3][0], vis[3][1], ['#a8977c', '#8e7f68', '#7a6c58'], [0, 0.3, 0.75], 2);
  P.stroke(cover, '#4e443a', 1.5);
  line(P, [vis[3], vis[2]], '#d0bd9c', 1.5, 0.8);
  P.stroke(visor, PAL.line, 2.5);
  // The hinge at its outboard end, the clip at its inboard end.
  for (const [x, z] of [[0.6, zo + 0.02], [0.62, zi - 0.02]] as Pt[]) {
    const [cx, cy] = v(x, z);
    const h = oval(P, cx, cy, 9, 6, -0.6);
    bands(P, h, cx, cy - 6, cx, cy + 6, ['#9a8c7a', '#6e6458', '#4e4640'], [0, 0.4, 0.75], 1);
    P.stroke(h, PAL.line, 1.5);
  }

  // The grab handle over the front door: a squared C of moulded plastic on the roof rail.
  const z = sideZ(1.58) - 0.09;
  const C: Pt[] = [pr(0.4, 1.615, z + 0.01), pr(0.41, 1.565, z), pr(0.45, 1.55, z - 0.005), pr(0.51, 1.55, z - 0.005), pr(0.55, 1.565, z), pr(0.56, 1.615, z + 0.01)];
  line(P, C, PAL.line, 14, 1, true);
  line(P, C, '#6e604e', 10, 1, true);
  line(P, C.map(([x, y]) => [x + 1, y - 1] as Pt), '#8e7d66', 6, 1, true);
  line(P, C.map(([x, y]) => [x + 1.5, y - 2] as Pt), '#b8a486', 2, 0.9, true);
  for (const p of [C[0], C[5]]) {
    const pad = oval(P, p[0], p[1], 7, 5);
    bands(P, pad, 0, p[1] - 5, 0, p[1] + 5, ['#a08e74', '#7c6c58', '#5e5244'], [0, 0.4, 0.75], 1);
    P.stroke(pad, PAL.line, 1.5);
  }
}
