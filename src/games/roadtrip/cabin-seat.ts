// The seats: the front passenger's seat back and headrest (cloth, stitched, on
// chrome posts) with its belt running diagonally from the pillar behind it, a
// pocket on its back with a picture book, and the edge of the child's own seat
// with a few of their things: the belt buckle, a juice box, a toy dinosaur and the
// tablet resting on the corner. Reference coordinates.
import { Painter, Pt } from './paint';
import { bands, rings, specks, poly, line, rrect, oval, within } from './cabin-kit';
import { PAL } from './cabin-front';

/** Outlines of the front seat back, the headrest and the child's seat (for the light to fall on). */
export const SEAT_BACK: Pt[] = [[-40, 500], [40, 495], [180, 496], [270, 502], [322, 516], [346, 552], [354, 620], [360, 760], [-40, 760]];
export const HEADREST: Pt[] = [[-40, 318], [-10, 302], [80, 294], [150, 298], [186, 314], [198, 360], [197, 440], [186, 476], [150, 490], [60, 492], [-40, 490]];
export const CHILD_SEAT: Pt[] = [[352, 760], [362, 724], [398, 708], [470, 702], [540, 706], [600, 718], [636, 738], [648, 760]];

export function paintFrontBelt(P: Painter): void {
  // From the D-ring on the pillar down and across, behind the top of the seat.
  const belt = poly(P, [[468, 304], [492, 308], [404, 404], [300, 524], [274, 512], [384, 392]], true, 0.25);
  bands(P, belt, 470, 330, 490, 348, ['#5a524b', '#48413b', '#3a342f', '#2c2724'], [0, 0.25, 0.55, 0.8], 1);
  within(P, belt, () => {
    // The weave: fine lines across the strap.
    for (let k = 0; k < 90; k++) {
      const t = k / 90;
      const x = 480 - t * 196;
      const y = 306 + t * 212;
      line(P, [[x - 12, y - 10], [x + 12, y + 12]], '#221e1b', 0.8, 0.35);
    }
  });
  line(P, [[490, 310], [402, 406], [298, 522]], '#7e746a', 1.5, 0.9, true);
  P.stroke(belt, PAL.ink, 1.5);
  // The stop button on the webbing, just below the ring.
  P.fill(oval(P, 470, 334, 5, 4), '#2a2624');
  P.stroke(oval(P, 470, 334, 5, 4), '#7a706a', 1);
}

export function paintFrontSeat(P: Painter, seed: number): void {
  // ---- The seat back ----
  const back = poly(P, SEAT_BACK, true, 0.4);
  bands(P, back, 260, 500, 140, 760, PAL.cloth, [0, 0.12, 0.3, 0.5, 0.7, 0.88]);
  // Shade falling off toward the middle of the car, away from the window.
  bands(P, back, 360, 0, -40, 0, ['rgba(0,0,0,0)', 'rgba(30,24,20,0.12)', 'rgba(30,24,20,0.24)'], [0, 0.45, 0.8], 3);
  P.texture(back, 0.1, 0.45);
  specks(P, back, '#8e7c66', 0.015, seed + 21);
  specks(P, back, '#3a3129', 0.015, seed + 22);
  // The top roll and its seam, the side bolster and its seam.
  const roll = poly(P, [[-40, 500], [40, 495], [180, 496], [270, 502], [322, 516], [334, 534], [270, 528], [180, 524], [40, 526], [-40, 530]], true, 0.4);
  bands(P, roll, 0, 495, 0, 530, ['#96836c', '#84735f', '#716252'], [0, 0.35, 0.75], 2);
  line(P, [[-40, 532], [40, 528], [180, 526], [270, 530], [334, 538]], '#3e352d', 2, 0.9, true);
  line(P, [[-40, 535], [40, 531], [180, 529], [270, 533], [334, 541]], '#9a876f', 1, 0.6, true);
  line(P, [[304, 530], [314, 600], [318, 680], [322, 760]], '#3e352d', 2, 0.9, true);
  line(P, [[307, 530], [317, 600], [321, 680], [325, 760]], '#9a876f', 1, 0.5, true);
  // The bolster's edge catches the window light.
  line(P, [[324, 518], [346, 554], [354, 620], [360, 760]], '#c4ad8e', 2, 0.8, true);

  // ---- The pocket on its back, with a picture book and a pencil ----
  const book = poly(P, [[118, 598], [198, 588], [204, 640], [122, 650]]);
  bands(P, book, 118, 0, 204, 0, ['#4a8a8c', '#3e7678', '#33625f'], [0, 0.4, 0.8], 1);
  P.fill(poly(P, [[118, 598], [128, 597], [132, 650], [122, 650]]), '#e0b44a');
  line(P, [[130, 600], [198, 591]], '#f2ead6', 2);
  P.fill(oval(P, 166, 616, 12, 9), '#f0d080');
  P.fill(oval(P, 162, 614, 4, 3), '#e07a4a');
  P.stroke(book, '#1e2a2a', 1.5);
  const pencil = poly(P, [[214, 594], [222, 593], [224, 640], [216, 641]]);
  P.fill(pencil, '#c84a3a');
  P.fill(poly(P, [[214, 594], [222, 593], [218, 582]]), '#e8c89a');
  P.fill(poly(P, [[216.5, 587], [219.5, 587], [218, 582]]), '#2a2424');
  P.stroke(pencil, '#3a1a14', 1);
  const pocket = poly(P, [[8, 626], [262, 618], [274, 760], [-4, 760]], true, 0.2);
  bands(P, pocket, 200, 626, 120, 760, ['#6e6050', '#625546', '#55493e', '#483e35'], [0, 0.3, 0.6, 0.85]);
  // The pocket bulges over what's in it: a lit swell under the book.
  P.fill(oval(P, 162, 668, 52, 22), 'rgba(160,140,112,0.14)');
  P.texture(pocket, 0.1, 0.45);
  // The elastic hem across its top: ribbed, a little lighter, stretched over the book.
  const hem = poly(P, [[8, 622], [262, 614], [263, 630], [8, 638]]);
  bands(P, hem, 0, 614, 0, 638, ['#8e7c66', '#7a6a58', '#665848'], [0, 0.4, 0.75], 1);
  within(P, hem, () => {
    for (let x = 10; x < 262; x += 4) line(P, [[x, 612], [x, 640]], '#4e4338', 0.8, 0.45);
  });
  P.stroke(hem, '#3a3129', 1.5);
  line(P, [[8, 760], [8, 626]], '#3a3129', 1.5, 0.7);
  line(P, [[262, 618], [274, 760]], '#3a3129', 1.5, 0.7);
  P.stroke(back, PAL.line, 2.5);

  // ---- The headrest posts, then the headrest ----
  for (const x of [30, 128]) {
    const p = rrect(P, x, 484, 10, 22, 2);
    bands(P, p, x, 0, x + 10, 0, ['#f0eeea', '#b4b2ae', '#77756f', '#4e4c48'], [0, 0.25, 0.55, 0.8], 1);
    P.stroke(p, PAL.ink, 1);
    const collar = oval(P, x + 5, 505, 13, 5);
    bands(P, collar, 0, 500, 0, 510, ['#5a5048', '#3e3630', '#2a2420'], [0, 0.4, 0.8], 1);
    P.stroke(collar, PAL.ink, 1.2);
  }
  const head = poly(P, HEADREST, true, 0.5);
  rings(P, head, 120, 346, 190, 170, ['#8a7864', '#7b6a58', '#6c5d4d', '#5e5043', '#4f4339', '#41372f'], [0, 0.18, 0.36, 0.55, 0.74, 0.9]);
  P.texture(head, 0.1, 0.5);
  specks(P, head, '#94826c', 0.015, seed + 23);
  specks(P, head, '#3a3129', 0.015, seed + 24);
  // The piping round its top, the stitched panels, and a soft crease low down.
  line(P, [[-36, 334], [0, 322], [80, 314], [150, 318], [192, 338]], '#3e352d', 2, 0.9, true);
  line(P, [[-36, 337], [0, 325], [80, 317], [150, 321], [192, 341]], '#b8a284', 1.2, 0.6, true);
  for (const pts of [[[8, 330], [4, 400], [8, 480]], [[166, 326], [172, 400], [168, 476]]] as Pt[][]) {
    line(P, pts, '#3e352d', 1.5, 0.8, true);
    line(P, pts.map(([x, y]) => [x + 2, y] as Pt), '#a8937a', 1, 0.5, true);
  }
  line(P, [[20, 462], [90, 470], [150, 462]], '#4a3f35', 1.5, 0.5, true);
  // Rim light from the window down its right side, and along its crown.
  line(P, [[150, 299], [186, 315], [197, 360], [196, 438]], '#d4bc9a', 2, 0.85, true);
  line(P, [[-10, 303], [80, 295], [148, 299]], '#c2ab8c', 1.5, 0.7, true);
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
