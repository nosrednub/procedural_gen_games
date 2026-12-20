// The seats: the front passenger's seat back and headrest (cloth, stitched, on
// chrome posts) with its belt running diagonally from the pillar behind it, a
// pocket on its back with a picture book, and the edge of the child's own seat
// with a few of their things: the belt buckle, a juice box, a toy dinosaur and the
// tablet resting on the corner. Reference coordinates.
import { Painter, Pt } from './paint';
import { bands, rings, specks, poly, line, rrect, oval, within } from './cabin-kit';
import { PAL } from './cabin-front';
import { SEAT_BACK, HEADREST, seatPt, headPt, pr, SEAT, HEAD } from './cabin-geom';

/** Outlines of the front seat back, the headrest (cabin-geom) and the child's seat (for the light to fall on). */
export { SEAT_BACK, HEADREST };
export const CHILD_SEAT: Pt[] = [[352, 760], [362, 724], [398, 708], [470, 702], [540, 706], [600, 718], [636, 738], [648, 760]];
/** The lit rims down the window side of the headrest and of the seat back's shoulder (the light traces them). */
export const HEAD_RIM: Pt[] = [headPt(0.72, -0.004, 0.03), headPt(0.93, 0.01), headPt(1.0, 0.05), headPt(1.0, 0.12)];
export const BACK_RIM: Pt[] = [seatPt(0.78, -0.003, SEAT.depth * 0.6), seatPt(0.95, 0.02, 0.03), seatPt(1.0, 0.12), seatPt(1.0, 0.4), seatPt(1.0, 0.8)];
/** Where the front belt leaves the pillar (the D-ring's cover, cabin-side) and where it goes over the passenger's shoulder. */
const D_RING: Pt = [489, 232];
const SHOULDER: Pt = pr(0.44, 0.97, 0.6);

export function paintFrontBelt(P: Painter): void {
  // From the D-ring on the pillar down and across, in front of the seat back (it hides the rest).
  const [ax, ay] = D_RING;
  const dx = SHOULDER[0] - ax;
  const dy = SHOULDER[1] - ay;
  const L = Math.hypot(dx, dy);
  const nx = -dy / L;
  const ny = dx / L;
  const end: Pt = [ax + dx * 1.6, ay + dy * 1.6];
  const w0 = 9;
  const w1 = 14;
  const belt = poly(P, [[ax + nx * w0, ay + ny * w0], [end[0] + nx * w1, end[1] + ny * w1], [end[0] - nx * w1, end[1] - ny * w1], [ax - nx * w0, ay - ny * w0]]);
  bands(P, belt, ax + nx * 10, ay + ny * 10, ax - nx * 10, ay - ny * 10, ['#5a524b', '#48413b', '#3a342f', '#2c2724'], [0, 0.25, 0.55, 0.8], 1);
  within(P, belt, () => {
    // The weave: fine lines across the strap.
    for (let k = 0; k < 90; k++) {
      const t = (k / 90) * 1.6;
      const x = ax + dx * t;
      const y = ay + dy * t;
      line(P, [[x - nx * 16 - dx * 0.02, y - ny * 16 - dy * 0.02], [x + nx * 16 + dx * 0.02, y + ny * 16 + dy * 0.02]], '#221e1b', 0.8, 0.35);
    }
  });
  line(P, [[ax - nx * 8, ay - ny * 8], [end[0] - nx * 12, end[1] - ny * 12]], '#7e746a', 1.5, 0.9);
  P.stroke(belt, PAL.ink, 1.5);
  // The stop button on the webbing, just below the ring.
  const [sx, sy] = [ax + dx * 0.16, ay + dy * 0.16];
  P.fill(oval(P, sx, sy, 5, 4), '#2a2624');
  P.stroke(oval(P, sx, sy, 5, 4), '#7a706a', 1);
}

export function paintFrontSeat(P: Painter, seed: number): void {
  const S = (u: number, d: number, f = 0) => seatPt(u, d, f);
  const row = (d: number, u0 = 0, u1 = 1, n = 6, f = 0): Pt[] => Array.from({ length: n + 1 }, (_, i) => S(u0 + ((u1 - u0) * i) / n, d, f));
  // ---- The seat back ----
  const back = poly(P, SEAT_BACK, true, 0.4);
  const l0 = S(0.85, 0);
  const l1 = S(0.35, 0.55);
  bands(P, back, l0[0], l0[1], l1[0], l1[1], PAL.cloth, [0, 0.12, 0.3, 0.5, 0.7, 0.88]);
  // Shade falling off toward the middle of the car, away from the window.
  const m0 = S(1, 0.3);
  const m1 = S(-0.1, 0.3);
  bands(P, back, m0[0], m0[1], m1[0], m1[1], ['rgba(0,0,0,0)', 'rgba(30,24,20,0.12)', 'rgba(30,24,20,0.24)'], [0, 0.45, 0.8], 3);
  P.texture(back, 0.1, 0.45);
  specks(P, back, '#8e7c66', 0.015, seed + 21);
  specks(P, back, '#3a3129', 0.015, seed + 22);
  // The top roll (its top and the first fold over the back) and its seam; the side bolsters' seams.
  within(P, back, () => {
    const roll = poly(P, [...row(-0.2, -0.2, 1.2, 6, SEAT.depth), ...row(0.07, -0.2, 1.2).reverse()]);
    const r0 = S(0.5, -0.02, SEAT.depth);
    const r1 = S(0.5, 0.07);
    bands(P, roll, r0[0], r0[1], r1[0], r1[1], ['#96836c', '#84735f', '#716252'], [0, 0.35, 0.75], 2);
  });
  line(P, row(0.075, 0.03, 0.97), '#3e352d', 2, 0.9, true);
  line(P, row(0.075, 0.03, 0.97).map(([x, y]) => [x, y + 3] as Pt), '#9a876f', 1, 0.6, true);
  for (const u of [0.13, 0.87]) {
    const seam = [S(u, 0.08), S(u, 0.4), S(u, 0.9)];
    line(P, seam, '#3e352d', 2, 0.9, true);
    line(P, seam.map(([x, y]) => [x + 3, y] as Pt), '#9a876f', 1, 0.5, true);
  }
  // The bolster's edge catches the window light.
  line(P, BACK_RIM, '#c4ad8e', 2, 0.8, true);

  // ---- The pocket on its back, with a picture book and a pencil ----
  const book = poly(P, [S(0.3, 0.13), S(0.5, 0.12), S(0.5, 0.26), S(0.3, 0.27)]);
  const bk0 = S(0.3, 0.2);
  const bk1 = S(0.5, 0.2);
  bands(P, book, bk0[0], bk0[1], bk1[0], bk1[1], ['#4a8a8c', '#3e7678', '#33625f'], [0, 0.4, 0.8], 1);
  P.fill(poly(P, [S(0.3, 0.13), S(0.33, 0.13), S(0.33, 0.27), S(0.3, 0.27)]), '#e0b44a');
  line(P, [S(0.335, 0.135), S(0.49, 0.125)], '#f2ead6', 2);
  const pic = S(0.42, 0.17);
  P.fill(oval(P, pic[0], pic[1], 11, 8), '#f0d080');
  P.fill(oval(P, pic[0] - 3, pic[1] - 2, 4, 3), '#e07a4a');
  P.stroke(book, '#1e2a2a', 1.5);
  const pencil = poly(P, [S(0.55, 0.12), S(0.565, 0.12), S(0.565, 0.26), S(0.55, 0.26)]);
  P.fill(pencil, '#c84a3a');
  P.fill(poly(P, [S(0.55, 0.12), S(0.565, 0.12), S(0.5575, 0.09)]), '#e8c89a');
  P.fill(poly(P, [S(0.553, 0.1), S(0.562, 0.1), S(0.5575, 0.09)]), '#2a2424');
  P.stroke(pencil, '#3a1a14', 1);
  const pocket = poly(P, [S(0.16, 0.22), S(0.84, 0.22), S(0.85, 1.0), S(0.15, 1.0)], true, 0.2);
  const pk0 = S(0.7, 0.22);
  const pk1 = S(0.4, 0.6);
  bands(P, pocket, pk0[0], pk0[1], pk1[0], pk1[1], ['#6e6050', '#625546', '#55493e', '#483e35'], [0, 0.3, 0.6, 0.85]);
  // The pocket bulges over what's in it: a lit swell under the book.
  const sw = S(0.42, 0.3);
  P.fill(oval(P, sw[0], sw[1], 48, 18, -0.15), 'rgba(160,140,112,0.14)');
  P.texture(pocket, 0.1, 0.45);
  // The elastic hem across its top: ribbed, a little lighter, stretched over the book.
  const hem = poly(P, [S(0.16, 0.21), S(0.84, 0.21), S(0.84, 0.245), S(0.16, 0.245)]);
  const h0 = S(0.5, 0.21);
  const h1 = S(0.5, 0.245);
  bands(P, hem, h0[0], h0[1], h1[0], h1[1], ['#8e7c66', '#7a6a58', '#665848'], [0, 0.4, 0.75], 1);
  within(P, hem, () => {
    for (let u = 0.16; u < 0.84; u += 0.012) line(P, [S(u, 0.2), S(u, 0.26)], '#4e4338', 0.8, 0.45);
  });
  P.stroke(hem, '#3a3129', 1.5);
  line(P, [S(0.16, 0.22), S(0.15, 1.0)], '#3a3129', 1.5, 0.7);
  line(P, [S(0.84, 0.22), S(0.85, 1.0)], '#3a3129', 1.5, 0.7);
  P.stroke(back, PAL.line, 2.5);

  // ---- The headrest posts, then the headrest ----
  for (const z of [0.39, 0.55]) {
    const t = pr(HEAD.x0 + 0.01, HEAD.bot + 0.01, z);
    const b = pr(SEAT.x0 + 0.02, SEAT.top - 0.005, z);
    const x = t[0] - 5;
    const p = poly(P, [[x, t[1]], [x + 10, t[1]], [b[0] + 5, b[1]], [b[0] - 5, b[1]]]);
    bands(P, p, x, 0, x + 10, 0, ['#f0eeea', '#b4b2ae', '#77756f', '#4e4c48'], [0, 0.25, 0.55, 0.8], 1);
    P.stroke(p, PAL.ink, 1);
    const collar = oval(P, b[0], b[1], 12, 4.5, -0.12);
    bands(P, collar, 0, b[1] - 5, 0, b[1] + 5, ['#5a5048', '#3e3630', '#2a2420'], [0, 0.4, 0.8], 1);
    P.stroke(collar, PAL.ink, 1.2);
  }
  const head = poly(P, HEADREST, true, 0.5);
  const hc = headPt(0.55, 0.06);
  const hl = headPt(0, 0.06);
  const hr = headPt(1, 0.06);
  const rx = (hr[0] - hl[0]) * 0.62;
  rings(P, head, hc[0], hc[1] - 10, rx, rx * 0.6, ['#8a7864', '#7b6a58', '#6c5d4d', '#5e5043', '#4f4339', '#41372f'], [0, 0.18, 0.36, 0.55, 0.74, 0.9]);
  P.texture(head, 0.1, 0.5);
  specks(P, head, '#94826c', 0.015, seed + 23);
  specks(P, head, '#3a3129', 0.015, seed + 24);
  // The piping round its top, the stitched panels, and a soft crease low down.
  const H = (u: number, d: number) => headPt(u, d);
  const pipe = [H(0.02, 0.03), H(0.2, 0.012), H(0.5, 0.01), H(0.8, 0.012), H(0.98, 0.03)];
  line(P, pipe, '#3e352d', 2, 0.9, true);
  line(P, pipe.map(([x, y]) => [x, y + 3] as Pt), '#b8a284', 1.2, 0.6, true);
  for (const u of [0.12, 0.88]) {
    const pts = [H(u, 0.025), H(u + (u < 0.5 ? -0.015 : 0.015), 0.075), H(u, 0.135)];
    line(P, pts, '#3e352d', 1.5, 0.8, true);
    line(P, pts.map(([x, y]) => [x + 2, y] as Pt), '#a8937a', 1, 0.5, true);
  }
  line(P, [H(0.2, 0.12), H(0.5, 0.128), H(0.8, 0.12)], '#4a3f35', 1.5, 0.5, true);
  // Rim light from the window down its right side, and along its crown.
  line(P, HEAD_RIM, '#d4bc9a', 2, 0.85, true);
  line(P, [headPt(0.05, -0.004, 0.06), headPt(0.4, -0.006, 0.06), headPt(0.7, -0.004, 0.06)], '#c2ab8c', 1.5, 0.7, true);
  P.stroke(head, PAL.line, 2.5);
}

export function paintChildSeat(P: Painter, seed: number): void {
  // ---- The edge of the child's own seat, rising toward the door ----
  const seat = poly(P, CHILD_SEAT, true, 0.45);
  rings(P, seat, 500, 720, 200, 70, PAL.cloth, [0, 0.3, 0.52, 0.7, 0.85, 0.95]);
  P.texture(seat, 0.1, 0.45);
  specks(P, seat, '#8e7c66', 0.015, seed + 31);
  line(P, [[364, 724], [398, 709], [470, 703], [540, 707], [600, 719], [634, 738]], '#c4ad8e', 1.5, 0.8, true);
  line(P, [[372, 742], [470, 730], [560, 734], [630, 752]], '#3e352d', 1.5, 0.7, true);
  P.stroke(seat, PAL.line, 2);

  // ---- The toy dinosaur, lying where it was dropped ----
  const dino = poly(P, [[382, 712], [388, 700], [398, 696], [408, 700], [416, 690], [426, 688], [432, 694], [428, 700], [420, 704], [418, 714], [410, 716], [406, 710], [398, 712], [394, 718], [386, 718]], true, 0.4);
  bands(P, dino, 380, 690, 380, 718, ['#86ac6a', '#6a9054', '#527642'], [0, 0.35, 0.7], 1);
  line(P, [[390, 702], [398, 698], [406, 701]], '#b8e098', 1, 0.8, true);
  for (const x of [392, 398, 404]) P.fill(poly(P, [[x, 698], [x + 3, 692], [x + 6, 698]]), '#e0a040');
  P.fill(rrect(P, 425, 691, 2, 2, 0.5), '#101010');
  P.stroke(dino, '#1e3a18', 1.2);

  // ---- The child's belt buckle, up on its stalk, red release button on top ----
  const stalk = poly(P, [[442, 706], [454, 706], [452, 690], [444, 690]]);
  P.fill(stalk, '#2c2724');
  const buckle = poly(P, [[436, 666], [460, 664], [462, 694], [438, 696]], true, 0.2);
  bands(P, buckle, 436, 0, 462, 0, ['#4a4646', '#2e2b2b', '#1c1a1a'], [0, 0.35, 0.7], 1);
  P.fill(rrect(P, 441, 664, 15, 7, 2), '#c23a2e');
  line(P, [[442, 665], [455, 665]], '#ee7a62', 1);
  P.fill(rrect(P, 443, 678, 12, 3, 1), '#0c0b0b');
  P.stroke(buckle, PAL.ink, 1.2);

  // ---- A juice box with its bent straw ----
  const front = poly(P, [[490, 674], [508, 672], [509, 704], [491, 706]]);
  bands(P, front, 490, 0, 509, 0, ['#dca04e', '#c88a3e', '#b07634'], [0, 0.4, 0.8], 1);
  const side = poly(P, [[508, 672], [517, 675], [518, 703], [509, 704]]);
  P.fill(side, '#8a5a2a');
  P.fill(poly(P, [[490, 674], [499, 669], [517, 675], [508, 677]]), '#ecc68a');
  // An orange on its label, a leaf, a stripe of the brand.
  P.fill(oval(P, 499, 690, 5, 5), '#d0643a');
  P.fill(oval(P, 498, 688, 1.5, 1.5), '#f4a880');
  P.fill(poly(P, [[500, 684], [505, 681], [503, 686]]), '#6a8a3a');
  line(P, [[491, 699], [508, 698]], '#f6e8cc', 1.5);
  P.stroke(front, '#4a3014', 1.2);
  P.stroke(side, '#4a3014', 1);
  line(P, [[502, 673], [501, 660], [508, 652]], '#eee8de', 2);
  line(P, [[501.6, 668], [501.4, 665]], '#c24a3a', 2);
  line(P, [[504, 656], [506, 654]], '#c24a3a', 2);

  // ---- The tablet, resting on the seat's corner, its screen asleep ----
  const tab = poly(P, [[532, 724], [632, 708], [646, 744], [544, 762]]);
  bands(P, tab, 0, 708, 0, 762, ['#8a9aa4', '#6e7e8a', '#56646e'], [0, 0.4, 0.8], 1); // its rubber case
  const scr = poly(P, [[540, 726], [628, 712], [638, 740], [550, 756]]);
  bands(P, scr, 540, 712, 640, 756, ['#2e3e50', '#243242', '#1c2734'], [0, 0.45, 0.8], 2);
  P.fill(poly(P, [[572, 721], [590, 718], [566, 752], [548, 755]]), 'rgba(220,236,250,0.16)');
  P.stroke(scr, '#0c1016', 1.2);
  line(P, [[534, 724], [632, 708]], '#c4d2da', 1.2, 0.9);
  P.stroke(tab, '#1e262c', 1.5);
}
