// The right side of the painted cabin: the pillar between the doors (its trim,
// the belt's height adjuster), the rear window's frame and channels, the divider
// and the quarter light's corner, the side window's glass wound down into the
// door, and the rear door's panel (cap, seal, lock knob, handle, armrest, window
// switch, pull cup and speaker). Reference coordinates throughout.
import { Painter, Pt } from './paint';
import { bands, specks, poly, line, rrect, oval, within, offset, smoothPts } from './cabin-kit';
import { PAL } from './cabin-front';
import { B_EDGE, B_CREASE } from './cabin-geom';

/**
 * The lowered glass's top edge: from its rounded front corner to the divider (LAYOUT.glass). Wound
 * nearly all the way down: a lip of glass a few pixels above the door's seal (LAYOUT.sill, about
 * 0.9 m up), so the child's arm can lie low across the door top (ref/roadtrip/5.webp). Kept above
 * the sill along its whole length (cabin-light's pane runs between the two).
 */
export const GLASS_TOP: Pt[] = [[605, 486], [1170, 675]];
export const SEAL: Pt[] = [[636, 0], [600, 12], [566, 40], [548, 80], [604, 500]];
/** x of the glass's front edge at a height: just inside the front channel. */
export const paneFrontX = (y: number) => 548 + ((y - 80) * 56) / 420 + 12;

/** The B-pillar trim's forward edge, from above the picture to below it (cabin-geom's B_EDGE). */
const EDGE: Pt[] = (() => {
  const e = B_EDGE.slice();
  const ext = (a: Pt, b: Pt, y: number): Pt => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y];
  e[0] = ext(e[0], e[1], -6);
  e[e.length - 1] = ext(e[e.length - 2], e[e.length - 1], 762);
  return e;
})();
const CREASE: Pt[] = (() => {
  const c = B_CREASE.slice();
  c[0] = [c[0][0] + ((c[1][0] - c[0][0]) * (-6 - c[0][1])) / (c[1][1] - c[0][1]), -6];
  return c;
})();
/** x of the pillar's forward edge at a height. */
const edgeX = (y: number): number => {
  for (let i = 1; i < EDGE.length; i++) if (y <= EDGE[i][1] || i === EDGE.length - 1) return EDGE[i - 1][0] + ((EDGE[i][0] - EDGE[i - 1][0]) * (y - EDGE[i - 1][1])) / (EDGE[i][1] - EDGE[i - 1][1]);
  return EDGE[0][0];
};

/** The pillar's inner face, turned toward the windscreen (where the sun through it can fall), above the lower trim. */
export const PILLAR_FACE: Pt[] = [...EDGE.filter(([, y]) => y < 476), [edgeX(476), 476], CREASE[CREASE.length - 1], ...CREASE.slice(0, -1).reverse()];

export function paintBPillar(P: Painter, seed: number): void {
  const fwd = EDGE.filter(([, y]) => y < 760);
  const pillar = poly(P, [[CREASE[0][0], -6], [640, -6], [636, 0], [600, 12], [566, 40], [548, 80], [604, 500], [580, 560], [574, 762], [edgeX(762), 762], ...fwd.slice().reverse()]);
  // Across its rear face: the main moulding, lit from the front window, darkening toward the seal.
  bands(P, pillar, edgeX(300), 300, 584, 282, PAL.trim.slice(1), [0, 0.22, 0.45, 0.68, 0.86]);
  P.texture(pillar, 0.08, 0.2);
  specks(P, pillar, '#a88e70', 0.012, seed + 5);
  // The narrow inner face turned toward the windscreen: lighter, with a hard crease where it turns.
  const plane = poly(P, [...EDGE.filter(([, y]) => y < 480), [edgeX(480), 480], ...CREASE.slice().reverse()]);
  bands(P, plane, 0, 0, 0, 480, ['#d2b692', '#c4a886', '#b29878', '#9e8669'], [0, 0.25, 0.55, 0.82]);
  line(P, CREASE, '#6e5a48', 2, 0.9, true);
  line(P, CREASE.map(([x, y]) => [x + 3, y + 1] as Pt), '#e6cfaa', 1, 0.45, true);
  // Its forward edge against the front window: a dark outline with a thin lit rim.
  line(P, fwd, PAL.line, 2, 0.9);
  line(P, fwd.map(([x, y]) => [x + 2, y] as Pt), '#e0c8a4', 1, 0.45);
  // The shaded plane along the seal.
  const shade = poly(P, [[566, 40], [548, 80], [604, 500], [586, 498], [532, 90], [548, 52]]);
  P.fill(shade, 'rgba(58,44,34,0.28)');
  line(P, [[548, 52], [532, 90], [586, 498]], '#e0c6a0', 1, 0.35);

  // The lower trim: dark moulded plastic from the belt line down, its top rounded over the retractor.
  const lx = edgeX(470);
  const low = poly(P, [[lx, 476], [lx + 3, 462], [540, 466], [566, 474], [592, 484], [604, 500], [580, 560], [574, 760], [edgeX(760), 760], [edgeX(600), 600]], true, 0.2);
  bands(P, low, lx, 600, 580, 600, PAL.plastic, [0, 0.2, 0.45, 0.7, 0.88]);
  bands(P, low, 0, 458, 0, 540, ['rgba(140,120,100,0.35)', 'rgba(140,120,100,0.15)', 'rgba(0,0,0,0)'], [0, 0.15, 0.4], 2);
  specks(P, low, '#4a4440', 0.02, seed + 6);
  line(P, [[lx + 3, 463], [540, 467], [566, 475], [594, 485]], '#9a8672', 1.5, 0.9, true);
  P.stroke(low, PAL.ink, 2);
  // The retractor's slot, where the belt goes down into the trim.
  P.fill(rrect(P, 536, 482, 28, 6, 3), '#0c0b0b');
  line(P, [[538, 489], [562, 489]], '#6a625a', 1);

  // The belt's height adjuster: a long slot in the pillar's inner face and the D-ring's cover on its slider
  // (painted at its old place, moved up onto the inner face where the front belt leaves it).
  P.ctx.save();
  // (Scaled down a little about the cover, so it sits within the narrow face.)
  P.ctx.translate(P.X(489), P.Y(236));
  P.ctx.scale(0.75, 0.75);
  P.ctx.translate(P.X(-479), P.Y(-308));
  const slot = rrect(P, 470, 226, 18, 70, 8);
  bands(P, slot, 470, 0, 488, 0, ['#5e4e40', '#806c58', '#a48c70'], [0, 0.4, 0.8], 1);
  P.stroke(slot, PAL.line, 1.5);
  line(P, [[479, 232], [479, 290]], '#2a221c', 2);
  const cover = poly(P, [[460, 284], [494, 280], [502, 296], [500, 326], [488, 336], [468, 336], [458, 324], [456, 298]], true, 0.5);
  bands(P, cover, 458, 284, 500, 330, ['#cdbfa8', '#b0a28c', '#8c806e', '#6a6054'], [0, 0.28, 0.58, 0.85], 1);
  line(P, [[463, 288], [493, 284]], '#f2e8d6', 1, 0.8);
  P.fill(rrect(P, 466, 314, 26, 6, 2), '#151414');
  P.fill(oval(P, 479, 297, 4, 4), '#5a5248');
  P.stroke(cover, PAL.ink, 1.5);
  P.ctx.restore();

  // The rear window's frame and channel, layered as in the references: the pillar trim's edge,
  // the door's dark window frame with a lit edge, the rubber run with a grey bead, and a pale
  // lip right by the glass. Smooth, so the cut-out's corner reads as one rounded sweep.
  // The channel's centre line: one rounded sweep over the cut-out's corner (whose facets it covers).
  const S = smoothPts([[760, -3], [670, -2], [630, 2], [598, 14], [570, 37], [553, 70], [550, 100], [578, 300], [604, 500], [606, 516]], 16);
  const L = (d: number, color: string, w: number, a = 1) => line(P, offset(S, d), color, w, a);
  L(30, '#262428', 22);
  L(22, '#4a4850', 1.5, 0.9);
  L(38, '#141214', 4);
  L(41.5, PAL.line, 2);
  L(43, '#d8bf9a', 1, 0.4);
  L(8, PAL.rubber, 24);
  L(12, '#3a373d', 5);
  L(10.5, '#64606a', 1.2, 0.9);
  L(-5, '#2a272c', 9);
  L(-4, '#7a7882', 1.5, 0.9);
  L(-11.5, PAL.ink, 2);
}

export function paintFrame(P: Painter): void {
  // The divider between the door's window and the quarter light: a black post with rubber both sides.
  const div = poly(P, [[1086, 0], [1142, 0], [1194, 694], [1170, 686]]);
  bands(P, div, 1086, 300, 1160, 290, ['#4a464c', '#2e2b30', '#1e1c20', '#141216'], [0, 0.18, 0.45, 0.75]);
  line(P, [[1094, 0], [1175, 684]], '#6a6670', 1.5, 0.9);
  line(P, [[1088, 0], [1171, 686]], PAL.ink, 3);
  line(P, [[1141, 0], [1193, 694]], '#0b0a0c', 2.5);
  // The corner trim over the quarter light.
  const corner = poly(P, [[1140, 0], [1344, 0], [1344, 192], [1150, 2]]);
  bands(P, corner, 1180, 0, 1300, 160, ['#3e383a', '#2e2a2c', '#221f21'], [0, 0.4, 0.8]);
  line(P, [[1152, 0], [1344, 188]], PAL.rubber, 7);
  line(P, [[1158, 2], [1344, 182]], '#4a464c', 1.2, 0.8);
}

/** The glass's outline when wound down (`raise` 0), or partway up, in reference coordinates. */
export function paneShape(G0: Pt, G1: Pt, raise = 0, r = 9): Pt[] {
  const k = (G1[1] - G0[1]) / (G1[0] - G0[0]);
  const top = (x: number) => G0[1] + (x - G0[0]) * k - raise;
  const y0 = top(G0[0]);
  const x0 = paneFrontX(y0);
  const pts: Pt[] = [];
  // Down the front edge from below the sill, round the corner, then along the top edge under the divider.
  pts.push([paneFrontX(620), 620]);
  // The rounded corner: a quadratic from the front edge, through the corner, onto the top edge.
  const a: Pt = [paneFrontX(y0 + r), y0 + r];
  const b: Pt = [x0 + r, top(x0 + r)];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const u = 1 - t;
    pts.push([u * u * a[0] + 2 * u * t * x0 + t * t * b[0], u * u * a[1] + 2 * u * t * y0 + t * t * b[1]]);
  }
  pts.push([1192, top(1192)]);
  pts.push([1198, 760]);
  pts.push([paneFrontX(620), 760]);
  return pts;
}

/** The side window's glass, wound down: tinted, a long reflection or two, and its bright edges. */
export function paintPane(P: Painter, G0: Pt, G1: Pt): void {
  const k = (G1[1] - G0[1]) / (G1[0] - G0[0]);
  const top = (x: number) => G0[1] + (x - G0[0]) * k;
  const outline = paneShape(G0, G1);
  const shape = poly(P, outline);
  P.fill(shape, P.lin(0, G0[1], 0, 700, [[0, 'rgba(170,200,214,0.16)'], [1, 'rgba(120,150,162,0.28)']]));
  within(P, shape, () => {
    // Broad milky reflections slanting across the pane, with a sharp narrow one beside each.
    for (const [x, w, a] of [[700, 46, 0.1], [760, 10, 0.12], [930, 60, 0.08], [1010, 8, 0.1]] as [number, number, number][]) {
      P.fill(poly(P, [[x, 400], [x + w, 400], [x + w - 120, 760], [x - 120, 760]]), `rgba(236,246,250,${a})`);
    }
  });
  // The front edge and the rounded corner, then the top edge: bright where the glass's edge
  // catches the sky, a dark line of its thickness just inside.
  // The edge: up the front, round the corner, along the top (the outline without its hidden bottom).
  const edge = outline.slice(0, outline.length - 2);
  const x0 = edge[2][0];
  P.stroke(P.path(edge.map(([x, y]) => [x + 1.5, y + 3] as Pt), false), '#2a3c44', 1.5, 0.8);
  P.stroke(P.path(edge, false), '#9edcea', 2.5);
  line(P, [[x0 + 14, top(x0 + 14) - 1], [x0 + 150, top(x0 + 150) - 1]], '#e8fbff', 1, 0.8);
}

export function paintRearDoor(P: Painter, seed: number, S0: Pt, S1: Pt): void {
  // (The door runs on past the picture's right edge into the overscan, when there is one.)
  const XR = Math.max(1344, P.bounds()[2] + 4);
  const k = (S1[1] - S0[1]) / (S1[0] - S0[0]);
  const sy = (x: number) => S0[1] + (x - S0[0]) * k;
  const door = poly(P, [S0, S1, [XR, 760], [574, 760], [580, 560]]);
  bands(P, door, 800, 560, 770, 760, ['#4a3e38', '#3a3230', '#302a2a', '#272224', '#221e20'], [0, 0.12, 0.3, 0.55, 0.8]);
  P.texture(door, 0.08, 0.12);

  // The cap along the top of the door: a padded roll, lit on top from the window, turning under into shadow.
  const capH = 44;
  const cap = poly(P, [S0, S1, [XR, sy(XR) + capH], [590, sy(590) + capH], [584, sy(584) + 20]]);
  bands(P, cap, 800, sy(800), 790, sy(800) + capH, ['#8a7262', '#7a6455', '#665447', '#52443a', '#40362f'], [0, 0.14, 0.38, 0.64, 0.86], 2);
  P.texture(cap, 0.08, 0.15);
  specks(P, cap, '#9a8270', 0.01, seed + 8);
  line(P, [[600, sy(600) + 8], [XR, sy(XR) + 8]], '#a8907a', 1.5, 0.6);
  line(P, [[592, sy(592) + capH], [XR, sy(XR) + capH]], '#141112', 2.5);

  // The upholstered insert below it, stitched along its top.
  const armTop = (x: number) => 640 + (x - 612) * 0.3;
  const insert = poly(P, [[592, sy(592) + 44], [XR, sy(XR) + 44], [XR, armTop(XR)], [592, armTop(592)]]);
  bands(P, insert, 800, sy(800) + 44, 790, armTop(800), ['#3a3234', '#322b2d', '#2a2527'], [0, 0.35, 0.7], 2);
  P.texture(insert, 0.1, 0.15);
  specks(P, insert, '#463e40', 0.01, seed + 9);
  line(P, [[594, sy(594) + 50], [XR, sy(XR) + 50]], '#544a4c', 1, 0.5);

  // The speaker: a grille of little holes, an oval turned with the door.
  const spk = oval(P, 940, 690, 56, 26, Math.atan(0.3));
  P.fill(spk, '#1a1718');
  within(P, spk, () => {
    const c = P.ctx;
    c.fillStyle = '#4e4648';
    for (let y = 650; y < 730; y += 4) for (let x = 880; x < 1000; x += 4) c.fillRect(P.X(x + ((y / 4) % 2) * 2), P.Y(y + (x - 940) * 0.3), Math.max(1, P.kx * 1.5), Math.max(1, P.ky * 1.5));
  });
  P.stroke(spk, '#6a5e58', 2, 0.8);
  P.stroke(spk, PAL.ink, 1);

  // The armrest: a padded top lit from the window, its face falling into shadow.
  const arm = poly(P, [[606, armTop(606)], [XR, armTop(XR)], [XR, 800], [606, 800]]);
  bands(P, arm, 800, armTop(800), 794, armTop(800) + 40, ['#7a685a', '#65564a', '#4c4139', '#38302c'], [0, 0.22, 0.5, 0.8], 2);
  P.texture(arm, 0.08, 0.3);
  line(P, [[606, armTop(606)], [XR, armTop(XR)]], '#a08a74', 2, 0.9);
  line(P, [[606, armTop(606) - 2], [XR, armTop(XR) - 2]], PAL.ink, 1.5);
  // The window switch, at the front of the armrest.
  const sw = poly(P, [[680, armTop(680) + 6], [726, armTop(726) + 6], [728, armTop(728) + 20], [682, armTop(682) + 20]]);
  P.fill(sw, '#242021');
  P.fill(poly(P, [[690, armTop(690) + 9], [712, armTop(712) + 9], [713, armTop(713) + 17], [691, armTop(691) + 17]]), '#4a4446');
  line(P, [[690, armTop(690) + 9], [712, armTop(712) + 9]], '#8a8486', 1);
  P.stroke(sw, PAL.ink, 1.2);
  // The pull cup.
  const cup = poly(P, [[780, armTop(780) + 8], [850, armTop(850) + 8], [852, armTop(852) + 24], [782, armTop(782) + 24]], true, 0.3);
  P.fill(cup, '#151314');
  line(P, [[784, armTop(784) + 23], [850, armTop(850) + 23]], '#7a6a5c', 1.5, 0.8);

  // The inner handle: a rounded bezel standing proud of the door, a dark recess, the chrome
  // lever across it and the red lock tab, as in the references.
  const bez = poly(P, [[608, 560], [668, 554], [700, 564], [706, 610], [668, 622], [614, 618], [604, 590]], true, 0.45);
  bands(P, bez, 610, 556, 700, 620, ['#7a6a5e', '#5e5148', '#463c36', '#342d29'], [0, 0.3, 0.6, 0.85], 2);
  P.stroke(bez, PAL.ink, 1.5);
  const rec = poly(P, [[618, 568], [666, 563], [692, 571], [695, 604], [666, 612], [622, 608], [614, 588]], true, 0.45);
  bands(P, rec, 0, 563, 0, 612, ['#070607', '#121011', '#1e1a1b'], [0, 0.45, 0.8], 2);
  line(P, [[620, 606], [666, 610], [694, 602]], '#8a7a6e', 1.2, 0.8, true);
  // The lever: a chrome bar along the bottom of the recess, its end turned up to the pivot.
  line(P, [[626, 598], [650, 600], [676, 596], [684, 584]], PAL.chrome[3], 5, 1, true);
  line(P, [[626, 597], [650, 599], [676, 595], [684, 583]], PAL.chrome[1], 3, 1, true);
  line(P, [[628, 596], [650, 598], [674, 594]], PAL.chrome[0], 1, 1, true);
  P.fill(oval(P, 684, 582, 4, 4), PAL.chrome[2]);
  const tab = poly(P, [[672, 572], [686, 573], [686, 584], [672, 584]]);
  P.fill(tab, '#a8483a');
  line(P, [[673, 573], [685, 574]], '#e07a64', 1);
  P.stroke(tab, '#3a1410', 1);

  // The belt-line seal over the cap, where the glass goes down into the door.
  line(P, [S0, S1], PAL.rubber, 10);
  line(P, [[S0[0], S0[1] - 4], [S1[0], S1[1] - 4]], '#4a4650', 1.5, 0.9);
  line(P, [[S0[0], S0[1] + 5], [S1[0], S1[1] + 5]], '#c2a888', 1.5, 0.7);

  // The lock knob, standing up from the sill.
  const post = poly(P, [[628, 512], [628, 490], [631, 484], [637, 484], [640, 490], [640, 512]], true, 0.3);
  bands(P, post, 628, 0, 640, 0, ['#c2bab0', '#9a9288', '#6e6862'], [0, 0.35, 0.7], 1);
  P.stroke(post, PAL.ink, 1.2);
  P.fill(oval(P, 634, 513, 10, 4), '#3a3432');
  P.stroke(oval(P, 634, 513, 10, 4), PAL.ink, 1);

  // The gap at the door's front edge.
  line(P, [[604, 504], [580, 560], [574, 760]], '#0e0c0d', 2.5);
  line(P, [[608, 510], [585, 562], [579, 760]], '#5a4c44', 1, 0.6);
}
