// The front seat, right ahead of the child: its reclined back in cloth, with bolsters and
// piping, the headrest on its chrome posts, and the elastic pocket on its back that holds the
// child's things: a juice box, a picture book, a pencil and the tablet, asleep; a toy dinosaur
// keeps watch from the seat's shoulder. All placed on the seat's own planes (cabin-geom.ts), so
// they lean and turn with it.
import { Painter, Pt } from './paint';
import { bands, specks, poly, line, oval, within, onFaceRect, onFaceOval, type Face } from './cabin-kit';
import { PAL } from './cabin-front';
import { SEAT_BACK, HEADREST, seatPt, headPt, pr, SEAT, HEAD, DINO } from './cabin-geom';

/** Outlines of the front seat back and the headrest (cabin-geom), for the light to fall on. */
export { SEAT_BACK, HEADREST };
/** The lit rims down the window side of the headrest and of the seat back's shoulder (the light traces them). */
const rim = (outline: Pt[], x0: number, y1: number): Pt[] => outline.filter(([x, y]) => x > x0 && y < y1).sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(([x, y]) => [x - 2.4, y + 1.4] as Pt);
export const HEAD_RIM: Pt[] = rim(HEADREST, headPt(0.86, 0)[0], headPt(1, 0.1)[1]);
export const BACK_RIM: Pt[] = [...rim(SEAT_BACK, seatPt(0.9, 0)[0], seatPt(1, 0.2)[1]), ...[0.25, 0.5, 0.8].map((d): Pt => [seatPt(1, d)[0] - 2.4, seatPt(1, d)[1]])];

/** The seat back's rear face in metres: z across, d down from its top, f in front of it (toward us). */
const W = SEAT.zo - SEAT.zi;
const back = (f = 0): Face => (z, d) => seatPt((z - SEAT.zi) / W, d, -f);
/** The tablet in the pocket: its screen's place on the seat's back (z, z, d, d). */
const TABLET = { z0: 0.445, z1: 0.615, d0: 0.105, d1: 0.3 };
/** The tablet's screen (top left, top right, bottom right, bottom left), for its light at night (cabin-light.ts). */
export const TABLET_SCREEN: Pt[] = (() => {
  const f = back(0.02);
  const { z0, z1, d0, d1 } = TABLET;
  return [f(z0 + 0.01, d0 + 0.01), f(z1 - 0.01, d0 + 0.01), f(z1 - 0.01, d1), f(z0 + 0.01, d1)];
})();
/** The pocket's top edge (d), stretched down a little in the middle by what's in it. */
const hemD = (z: number) => 0.232 + 0.008 * Math.sin(((z - 0.21) / 0.4) * Math.PI);
/** The tablet's screen where it shows above the pocket's hem. */
export const TABLET_LIT: Pt[] = (() => {
  const f = back(0.02);
  const { z0, z1, d0 } = TABLET;
  return [f(z0 + 0.01, d0 + 0.01), f(z1 - 0.01, d0 + 0.01), f(z1 - 0.01, hemD(z1) - 0.004), f(z0 + 0.01, hemD(z0) - 0.004)];
})();

export function paintFrontSeat(P: Painter, seed: number): void {
  const F = back();
  const row = (d: number, z0 = SEAT.zi, z1 = SEAT.zo, f = 0, n = 8): Pt[] => Array.from({ length: n + 1 }, (_, i) => back(f)(z0 + ((z1 - z0) * i) / n, d));
  // ---- The seat back: cloth, lit from the window side ----
  const shape = poly(P, SEAT_BACK);
  const l0 = F(0.62, 0);
  const l1 = F(0.3, 0.5);
  P.part('back', () => {
    bands(P, shape, l0[0], l0[1], l1[0], l1[1], PAL.cloth, [0, 0.16, 0.36, 0.56, 0.74, 0.9]);
    P.texture(shape, 0.08, 0.5);
    specks(P, shape, '#8e7c66', 0.008, seed + 21);
    within(P, shape, () => {
      // The top of its shoulders, seen from above, turning over into the back.
      const roll = poly(P, [...row(0, SEAT.zi - 0.05, SEAT.zo + 0.05, -SEAT.depth), ...row(0.022, SEAT.zi - 0.05, SEAT.zo + 0.05).reverse()]);
      const r0 = back(-SEAT.depth)(0.45, 0);
      const r1 = F(0.45, 0.022);
      bands(P, roll, r0[0], r0[1], r1[0], r1[1], ['#8d7b65', '#a08c73', '#86745f'], [0, 0.35, 0.8], 2);
      P.texture(roll, 0.06, 0.4);
      // The side bolsters: a padded roll down each side, the inner side of each in shade.
      for (const s of [-1, 1]) {
        const z = s < 0 ? SEAT.zi : SEAT.zo;
        const b = poly(P, [F(z, 0.02), F(z - s * 0.065, 0.045), F(z - s * 0.06, 0.9), F(z, 0.9)]);
        const m = F(z - s * 0.065, 0.3);
        const e = F(z, 0.3);
        bands(P, b, m[0], m[1], e[0], e[1], s > 0 ? ['#5e5143', '#75654f', '#927e67'] : ['#3a322a', '#463c33', '#52463b'], [0, 0.3, 0.65], 2);
        P.texture(b, 0.06, 0.5);
      }
    });
  });
  // Piping: along the turn of the shoulders and down inside each bolster.
  const piping = (pts: Pt[]) => {
    line(P, pts, '#2e261f', 3.4, 0.95, true);
    line(P, pts.map(([x, y]) => [x - 0.6, y - 0.8] as Pt), '#b49e82', 1.4, 0.8, true);
  };
  piping(row(0.024, SEAT.zi + 0.05, SEAT.zo - 0.05));
  for (const s of [-1, 1]) {
    const z = s < 0 ? SEAT.zi : SEAT.zo;
    piping([F(z - s * 0.066, 0.026), F(z - s * 0.067, 0.1), F(z - s * 0.064, 0.4), F(z - s * 0.06, 0.9)]);
  }
  line(P, BACK_RIM, '#ccb492', 2, 0.8, true);

  // ---- What's in the pocket, back to front, each standing on its floor behind the hem ----
  // A juice box: orange card, a white band, its bent straw.
  P.part('things', () => {
    {
      const f = back(0.012);
      const box = poly(P, onFaceRect(f, 0.225, 0.15, 0.275, 0.3, 0.002));
      bands(P, box, ...f(0.225, 0.2), ...f(0.275, 0.2), ['#c07a30', '#dd9a48', '#eeb566'], [0, 0.4, 0.8], 1);
      P.fill(poly(P, onFaceRect(f, 0.225, 0.168, 0.275, 0.178)), '#fbf0d8');
      P.fill(poly(P, onFaceOval(f, 0.25, 0.2, 0.013, 0.014, 18)), '#d0552e');
      P.fill(poly(P, onFaceOval(f, 0.246, 0.196, 0.004, 0.004, 10)), '#f6b48c');
      const lid = poly(P, [f(0.225, 0.15), f(0.275, 0.15), f(0.27, 0.142), f(0.23, 0.142)]);
      P.fill(lid, '#f6d49c');
      P.stroke(lid, PAL.ink, 1.4);
      P.stroke(box, PAL.ink, 1.8);
      const straw = [f(0.262, 0.145), f(0.264, 0.112), f(0.283, 0.1)];
      line(P, straw, PAL.ink, 5.5);
      line(P, straw, '#f4eee4', 3);
      line(P, [f(0.263, 0.133), f(0.2635, 0.126)], '#c8402e', 3);
    }
    // The picture book: a teal cover with a sun over a hill, its yellow spine, the pages' edge.
    {
      const f = back(0.016);
      const book = poly(P, onFaceRect(f, 0.3, 0.118, 0.405, 0.3, 0.003));
      bands(P, book, ...f(0.4, 0.12), ...f(0.31, 0.3), ['#5aa09e', '#458585', '#366c6c'], [0, 0.4, 0.75], 1);
      P.fill(poly(P, onFaceRect(f, 0.3, 0.118, 0.314, 0.3)), '#e6b84c');
      line(P, [f(0.314, 0.118), f(0.314, 0.3)], PAL.ink, 1.2);
      line(P, [f(0.316, 0.115), f(0.404, 0.115)], '#f6eeda', 2.6);
      P.fill(poly(P, onFaceOval(f, 0.366, 0.172, 0.019, 0.02, 20)), '#f6cf6a');
      within(P, book, () => {
        const hill = poly(P, [f(0.315, 0.2), f(0.34, 0.186), f(0.365, 0.197), f(0.385, 0.182), f(0.41, 0.196), f(0.41, 0.31), f(0.315, 0.31)], true, 0.4);
        P.fill(hill, '#e0744a');
      });
      line(P, [f(0.33, 0.137), f(0.39, 0.137)], '#f2ead6', 3);
      P.stroke(book, PAL.ink, 1.8);
    }
    // A pencil, its point up.
    {
      const f = back(0.018);
      const z = 0.425;
      const w = 0.0042;
      P.fill(poly(P, onFaceRect(f, z - w, 0.128, z + w, 0.3)), '#d2503c');
      line(P, [f(z + w * 0.4, 0.13), f(z + w * 0.4, 0.3)], '#f08a6c', 1.4);
      P.fill(poly(P, [f(z - w, 0.128), f(z + w, 0.128), f(z, 0.103)]), '#eccb9c');
      P.fill(poly(P, [f(z - w * 0.36, 0.112), f(z + w * 0.36, 0.112), f(z, 0.103)]), '#231d1d');
      P.stroke(poly(P, [f(z - w, 0.3), f(z - w, 0.128), f(z, 0.103), f(z + w, 0.128), f(z + w, 0.3)]), PAL.ink, 1.5);
    }
    // The tablet: a rounded rubber case, the dark screen with the window lying across it.
    {
      const f = back(0.02);
      const { z0, z1, d0, d1 } = TABLET;
      const shell = poly(P, onFaceRect(f, z0, d0, z1, d1, 0.012));
      bands(P, shell, ...f(z1, d0), ...f(z0, d1), ['#a9bac4', '#8597a3', '#647581'], [0, 0.35, 0.7], 1);
      const scr = poly(P, TABLET_SCREEN);
      bands(P, scr, ...f(z1, d0), ...f(z0, d1), ['#33475c', '#273648', '#1c2734'], [0, 0.35, 0.7], 1);
      within(P, scr, () => P.fill(poly(P, [f(0.53, d0), f(0.565, d0), f(0.51, d1), f(0.475, d1)]), 'rgba(222,238,250,0.2)'));
      P.stroke(scr, '#0c1016', 1.6);
      P.stroke(shell, PAL.ink, 2);
    }
  });
  // ---- The pocket: a cloth panel sewn on down its sides, bulging, its elastic hem gathered along the top ----
  P.part('pocket', () => {
    const pz0 = 0.21;
    const pz1 = 0.61;
    const hem = (k: number): Pt[] => Array.from({ length: 13 }, (_, i) => {
      const z = pz0 + ((pz1 - pz0) * i) / 12;
      return back(0.024)(z, hemD(z) + k);
    });
    const pocket = poly(P, [...hem(0.01), F(pz1, 0.62), F(pz0, 0.62)]);
    bands(P, pocket, ...F(0.58, 0.24), ...F(0.3, 0.56), ['#74644f', '#665746', '#574a3d', '#483d33'], [0, 0.28, 0.58, 0.84]);
    P.texture(pocket, 0.08, 0.5);
    // What's inside shows through as soft folds down from the hem.
    for (const [z, d] of [[0.3, 0.33], [0.408, 0.35], [0.45, 0.36]] as Pt[]) {
      const w = [back(0.02)(z, hemD(z) + 0.03), back(0.02)(z + 0.003, d)];
      line(P, w, '#3a3128', 2, 0.7);
      line(P, w.map(([x, y]) => [x + 2.4, y] as Pt), '#94816a', 1.2, 0.6);
    }
    for (const z of [pz0, pz1]) line(P, [F(z, hemD(z)), F(z, 0.62)], '#2e261f', 2, 0.9);
    const band = poly(P, [...hem(-0.004), ...hem(0.018).reverse()]);
    bands(P, band, ...back(0.024)(0.4, 0.232), ...back(0.024)(0.4, 0.258), ['#a8947a', '#8a7862', '#6c5d4c'], [0, 0.35, 0.72], 1);
    within(P, band, () => {
      for (let z = pz0; z < pz1; z += 0.0085) line(P, [back(0.024)(z, hemD(z) - 0.005), back(0.024)(z, hemD(z) + 0.02)], '#4e4236', 1, 0.55);
    });
    P.stroke(band, PAL.ink, 1.6);
  });
  P.stroke(shape, PAL.line, 2.6);

  // ---- The dinosaur, sat on the seat's shoulder by the window ----
  P.part('things', () => paintDinosaur(P));

  // ---- The headrest's posts, in their collars, then the headrest ----
  P.part('posts', () => {
    for (const z of [0.355, 0.465]) {
      const t = pr(HEAD.x0 + 0.05, HEAD.bot + 0.02, z);
      const b = pr(SEAT.x0 + 0.05, SEAT.top, z);
      const p = poly(P, [[t[0] - 5, t[1]], [t[0] + 5, t[1]], [b[0] + 5, b[1]], [b[0] - 5, b[1]]]);
      bands(P, p, t[0] - 5, 0, t[0] + 5, 0, PAL.chrome, [0, 0.35, 0.6, 0.82], 1);
      P.stroke(p, PAL.ink, 1.5);
      const collar = oval(P, b[0], b[1] + 1, 11, 4.5, -0.15);
      bands(P, collar, 0, b[1] - 4, 0, b[1] + 6, ['#4e4640', '#332d29', '#221e1b'], [0, 0.4, 0.8], 1);
      P.stroke(collar, PAL.ink, 1.4);
    }
  });
  const H = (u: number, d: number, f = 0) => headPt(u, d, f);
  const h = HEAD.top - HEAD.bot;
  const head = poly(P, HEADREST);
  P.part('head', () => {
    bands(P, head, ...H(1.02, 0.02), ...H(0, h * 1.15), ['#927f69', '#816f5c', '#705f4f', '#5e5043', '#4c4137'], [0, 0.12, 0.36, 0.64, 0.86], 3);
    P.texture(head, 0.08, 0.5);
    specks(P, head, '#96846d', 0.008, seed + 23);
    within(P, head, () => {
      // Its top, seen from above, catching the light from both windows.
      const crown = poly(P, [H(-0.1, -0.002, 0.12), H(1.1, -0.002, 0.12), H(1.1, 0.016), H(-0.1, 0.016)]);
      P.fill(crown, 'rgba(206,182,148,0.42)');
    });
  });
  piping([H(0.045, 0.05), H(0.075, 0.026), H(0.18, 0.017), H(0.5, 0.015), H(0.82, 0.017), H(0.925, 0.026), H(0.955, 0.05), H(0.95, h - 0.035), H(0.9, h - 0.015)]);
  piping([H(0.045, 0.05), H(0.05, h - 0.035), H(0.1, h - 0.015)]);
  line(P, HEAD_RIM, '#dcc4a0', 2, 0.85, true);
  P.stroke(head, PAL.line, 2.6);
}

/** The child's dinosaur (a small plastic one): four legs on the seat's shoulder, its long neck up, looking out of the front window. */
function paintDinosaur(P: Painter): void {
  // Drawn side-on in its own centimetres (x along it, y up), standing where its feet touch the seat.
  const [ox, oy] = pr(SEAT.x0 + 0.06, SEAT.top, DINO.z);
  const k = DINO.px;
  const q = (x: number, y: number): Pt => [ox + x * k, oy - y * k + x * k * -0.1];
  P.fill(oval(P, ...q(0, -0.05), 4.1 * k, 0.75 * k, -0.1), 'rgba(24,17,13,0.45)');
  // The far legs, darker, then the body in one line: tail, back, neck, head, belly.
  for (const x of [-1.2, 1.35]) P.fill(poly(P, [q(x, 1.6), q(x + 0.9, 1.6), q(x + 0.75, 0.1), q(x + 0.05, 0.1)]), '#4e7340');
  const body = poly(P, [q(-4.6, 0.9), q(-3.4, 1.5), q(-2.2, 2.5), q(-0.7, 3.2), q(0.7, 3.0), q(1.7, 3.3), q(2.2, 4.7), q(2.7, 5.7), q(3.7, 6.0), q(4.7, 5.4), q(4.6, 4.8), q(3.5, 4.7), q(3.2, 3.6), q(2.7, 1.9), q(1.6, 1.2), q(-0.6, 1.1), q(-2.2, 1.2), q(-3.4, 0.8)], true, 0.5);
  bands(P, body, ...q(0.6, 4.6), ...q(0, 0.9), ['#a6cf80', '#83b163', '#67934d'], [0, 0.45, 0.78], 1);
  P.stroke(body, PAL.ink, 1.8);
  for (const x of [-1.9, 2.0]) {
    const leg = poly(P, [q(x - 0.1, 1.9), q(x + 0.95, 1.9), q(x + 0.85, 0), q(x - 0.05, 0)], true, 0.15);
    P.fill(leg, '#7aa85c');
    P.stroke(leg, PAL.ink, 1.5);
  }
  // Plates down its back, orange.
  for (const [x, y] of [[-2.7, 2.2], [-1.6, 3.0], [-0.4, 3.3], [0.8, 3.1]] as Pt[]) {
    const s = poly(P, [q(x - 0.5, y - 0.1), q(x + 0.05, y + 1), q(x + 0.55, y - 0.05)]);
    P.fill(s, '#ee9c40');
    P.stroke(s, PAL.ink, 1.3);
  }
  P.fill(oval(P, ...q(3.7, 5.45), 1.7, 1.9), '#141010');
}
