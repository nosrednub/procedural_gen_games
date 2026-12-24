// The right side of the painted cabin: the pillar between the doors with the front seat's
// belt hanging on it, the rear window's frame and rubber, the post and the quarter light's
// trim, the side window's glass wound down into the door, and the rear door's panel (cap,
// seal, lock pin, handle, speaker, armrest with the window's switch and the pull). The
// pillar is drawn from the cabin box as the painting's eye sees it, the door as the live
// eye does (cabin-geom.ts onDoor); the window's opening itself is fixed (interior.ts LAYOUT).
import { Painter, Pt } from './paint';
import { bands, loft, ribbon, specks, poly, line, oval, within, offset, smoothPts, lerpPt, onFaceRect, onFaceOval } from './cabin-kit';
import { PAL } from './cabin-front';
import { B, B_EDGE, B_CREASE, B_FRAME, ARMREST, onSide, onDoor, doorBelt, VP_AHEAD } from './cabin-geom';

/**
 * The lowered glass's top edge: from its rounded front corner to the divider (LAYOUT.glass). Wound
 * nearly all the way down: a lip of glass a few pixels above the door's seal (LAYOUT.sill, about
 * 0.9 m up), so the child's arm can lie low across the door top (ref/roadtrip/5.webp). Kept above
 * the sill along its whole length (cabin-light's pane runs between the two).
 */
export const GLASS_TOP: Pt[] = [[605, 486], [1170, 675]];
/** x of the glass's front edge at a height: just inside the front channel. */
export const paneFrontX = (y: number) => 548 + ((y - 80) * 56) / 420 + 12;

/** x on a line down the pillar at a height of the picture. */
const xAt = (pts: Pt[], y: number): number => {
  for (let i = 1; i < pts.length; i++) {
    if (y > pts[i][1] && i < pts.length - 1) continue;
    const [a, b] = [pts[i - 1], pts[i]];
    return a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]);
  }
  return pts[0][0];
};
/** Where the pale upper trim meets the dark moulding below it: at the belt, as the doors' caps do. */
const LOWER = 0.88;
const upper = (pts: Pt[]) => pts.filter(([, y]) => y < 470);

/** The pillar's inner face, turned toward the middle of the car (where the sun through the windscreen falls), above the lower moulding. */
export const PILLAR_FACE: Pt[] = [...upper(B_EDGE), onSide(B.front, LOWER, B.trim), onSide(B.frame, LOWER, B.trim), ...upper(B_CREASE).slice().reverse()];

/** The sill's slope on the painting (LAYOUT.sill), and its height at x. */
const sillY = (x: number) => 500 + ((x - 604) * (742 - 500)) / (1344 - 604);
/**
 * The rear window's opening as the frame follows it: along the top, round the front top corner (over
 * the cut-out's facets), down the front channel, round the bottom corner and back along the sill. One
 * line, so the rubber runs round it in one piece; `offset` it outward (+) for the frame, inward (-) for
 * the lip. CORNER is where the channel starts to turn onto the sill, SILL where it has turned.
 */
const [RUN, CORNER, SILL]: [Pt[], number, number] = (() => {
  const top = smoothPts([[1146, -2], [980, -2], [810, -2], [720, -2], [668, -1], [630, 2.5], [598, 14], [571, 37], [555, 68], [551, 104]], 8);
  const run: Pt[] = [...top];
  const chan = (y: number) => 551 + ((y - 104) * (603.4 - 551)) / (500 - 104);
  for (let y = 124; y <= 474; y += 25) run.push([chan(y), y]);
  const c = run.length - 1;
  // The corner: a curve from the channel onto the sill, drawn toward where the two lines cross.
  const a: Pt = run[c];
  const k: Pt = [604, 501];
  const b: Pt = [634, sillY(634)];
  for (let i = 1; i <= 12; i++) {
    const t = i / 12;
    const u = 1 - t;
    run.push([u * u * a[0] + 2 * u * t * k[0] + t * t * b[0], u * u * a[1] + 2 * u * t * k[1] + t * t * b[1]]);
  }
  const s = run.length - 1;
  for (const x of [760, 900, 1100, 1344, 1700]) run.push([x, sillY(x)]);
  return [run, c, s] as [Pt[], number, number];
})();

export function paintBPillar(P: Painter, seed: number): void {
  const top = P.bounds()[1] - 10;
  // (Both lines run on up past the picture to the lining, in the overscan.)
  const up = (e: Pt[]): Pt[] => [[xAt(e, top), top], ...e.slice(1)];
  const edge = up(B_EDGE);
  const crease = up(B_CREASE);
  const frame = up(B_FRAME);
  const f = (x: number, y: number) => onSide(x, y, B.trim);
  // ---- The upper trim: its inner face (toward the middle of the car), then the side of it turned to us ----
  const face = poly(P, [...edge, ...crease.slice().reverse()]);
  loft(P, edge, crease, ['#c9ad89', '#bda17d', '#ad9270'], [0, 0.4, 0.75]);
  loft(P, crease, frame, ['#8a745c', '#76634f', '#64533f'], [0, 0.35, 0.7]);
  // (Both darker up under the roof.)
  P.fill(poly(P, [...edge, ...frame.slice().reverse()]), P.lin(0, -40, 0, 190, [[0, 'rgba(40,30,22,0.42)'], [1, 'rgba(40,30,22,0)']]));
  P.texture(face, 0.06, 0.08);
  specks(P, face, '#d8c09c', 0.006, seed + 5);
  line(P, crease, '#4e4033', 1.6, 0.9);
  line(P, crease.map(([x, y]) => [x - 2.5, y] as Pt), '#e6cfaa', 1.4, 0.7);
  line(P, edge.map(([x, y]) => [x + 2.5, y] as Pt), '#e8d2ae', 1.2, 0.5);

  // ---- The lower moulding: hard dark plastic from the belt down, a clean step out from the trim ----
  const lowF = [f(B.front + 0.008, LOWER), f(B.frame, LOWER), f(B.frame, 0.2), f(B.front + 0.008, 0.2)];
  const lowS = [f(B.frame, LOWER), onSide(B.frame, LOWER, 0), onSide(B.frame, 0.2, 0), f(B.frame, 0.2)];
  const lf = poly(P, lowF);
  bands(P, lf, ...lowF[0], ...lowF[1], ['#4a4340', '#5a524c', '#4a4340'], [0, 0.35, 0.75], 1);
  const ls = poly(P, lowS);
  bands(P, ls, ...lowS[0], ...lowS[1], PAL.plastic.slice(1), [0, 0.3, 0.6, 0.85], 1);
  line(P, [lowF[0], lowF[1], lowS[1]], '#a08e7a', 2, 0.9);
  line(P, [lowF[0], lowF[1], lowS[1]].map(([x, y]) => [x, y - 2] as Pt), PAL.ink, 1.6);
  line(P, [lowF[1], lowF[2]], '#7e746a', 1.2, 0.7);
  P.stroke(lf, PAL.ink, 1.6);
  P.stroke(ls, PAL.ink, 1.6);
  line(P, edge.filter(([, y]) => y < 492), PAL.line, 2.2);
}

/** The front belt, unworn: from its ring high on the pillar straight down to the slot it winds into, its buckle's tongue hanging on it. */
export function paintFrontBelt(P: Painter): void {
  const inset = B.trim - 0.012;
  const xm = 0.196;
  // (The webbing hangs turned a little toward us.)
  const f = (u: number, y: number): Pt => onSide(xm - u * 0.5, y, inset - u * 0.86);
  // The height adjuster: a long slot in the trim, the ring's cover on its slider.
  const slot = poly(P, onFaceRect(f, -0.009, 1.5, 0.009, 1.33, 0.009));
  P.fill(slot, '#54463a');
  line(P, [f(0, 1.49), f(0, 1.34)], '#1e1915', 2.2);
  P.stroke(slot, PAL.line, 1.5);
  const belt = poly(P, [f(-0.018, 1.32), f(0.018, 1.32), f(0.019, 0.835), f(-0.019, 0.835)]);
  bands(P, belt, ...f(-0.019, 1.1), ...f(0.019, 1.1), ['#25252b', '#3a3a42', '#2c2c33'], [0, 0.35, 0.8], 1);
  within(P, belt, () => {
    // The weave: ribs along the strap.
    for (const u of [-0.013, -0.005, 0.004, 0.012]) line(P, [f(u, 1.32), f(u * 1.1, 0.835)], '#17171b', 1, 0.6);
  });
  line(P, [f(0.0155, 1.31), f(0.0165, 0.84)], '#7e7e88', 1.2, 0.8);
  P.stroke(belt, PAL.ink, 1.6);
  const cover = poly(P, onFaceRect(f, -0.03, 1.375, 0.032, 1.285, 0.018));
  bands(P, cover, ...f(0, 1.375), ...f(0, 1.285), ['#e0d2ba', '#c6b699', '#a08f76'], [0, 0.35, 0.75], 1);
  P.fill(poly(P, onFaceRect(f, -0.022, 1.309, 0.024, 1.298, 0.004)), '#171414');
  P.fill(poly(P, onFaceOval(f, 0, 1.348, 0.008, 0.01, 14)), '#6a5f52');
  P.stroke(cover, PAL.ink, 1.8);
  // The tongue: a black grip with its bright steel plate below.
  const plate = poly(P, onFaceRect(f, -0.018, 1.035, 0.018, 0.985, 0.006));
  bands(P, plate, ...f(-0.018, 1.01), ...f(0.018, 1.01), [PAL.chrome[1], PAL.chrome[0], PAL.chrome[2]], [0, 0.3, 0.7], 1);
  P.stroke(plate, PAL.ink, 1.4);
  const grip = poly(P, onFaceRect(f, -0.028, 1.075, 0.028, 1.03, 0.008));
  P.fill(grip, '#211e1f');
  line(P, [f(-0.02, 1.07), f(0.02, 1.07)], '#6a6468', 1.2);
  P.stroke(grip, PAL.ink, 1.4);
  // The slot in the lower moulding it goes down into.
  const mouth = poly(P, onFaceRect(f, -0.032, 0.845, 0.032, 0.825, 0.008));
  P.fill(mouth, '#0c0b0b');
  P.stroke(mouth, '#7a7068', 1.4);
}

export function paintFrame(P: Painter, seed: number): void {
  const bx1 = P.bounds()[2];
  // ---- The trim round the quarter light: the rear pillar's, its edge following the sloping glass ----
  P.part('quarter', () => {
    const XR = Math.max(1346, bx1 + 4);
    // (Its top edge, where the lining tucks in behind it, runs along the car.)
    const railY = (x: number) => -26 - ((x - 1146) * (VP_AHEAD[1] + 26)) / (1146 - VP_AHEAD[0]);
    const trim = poly(P, [[1140, railY(1140)], [XR, railY(XR)], [XR, sillY(XR) - 1], [1344, sillY(1344) - 1], [1344, 188], [1152, 0], [1140, 0]]);
    bands(P, trim, 1230, 190, 1420, -30, ['#8d775e', '#7a6651', '#675543', '#554638'], [0, 0.22, 0.5, 0.8], 3);
    P.texture(trim, 0.06, 0.12);
    specks(P, trim, '#9a866a', 0.004, seed + 72);
    if (bx1 > 1350) {
      line(P, [[1140, railY(1140)], [XR, railY(XR)]], PAL.line, 2.4);
      line(P, [[1140, railY(1140) + 3], [XR, railY(XR) + 3]], '#a48e72', 1.4, 0.7);
    }
    // The quarter light's rubber: along the sloping top and down the back.
    const e: Pt[] = [[1150, -2], [1330, 174], [1341, 187], [1345, 204], [1345, sillY(1345)]];
    line(P, offset(e, -15), '#35291f', 1.6, 0.9);
    line(P, offset(e, -17.5), '#b09a7c', 1.4, 0.8);
    line(P, offset(e, -5), PAL.rubber, 13);
    line(P, offset(e, -6), '#56525c', 1.4, 0.9);
    line(P, offset(e, 1), PAL.ink, 1.6);
  });
  // ---- The post between the door's window and the quarter light: the door's painted steel edge, rubber down both sides ----
  const [a, b, c, d] = [[1086, 0], [1142, 0], [1194, 694], [1170, 686]] as Pt[];
  const t = (u: number, v: number): Pt => lerpPt(lerpPt(a, b, u), lerpPt(d, c, u), v);
  const strip = (u0: number, u1: number, fill: string) => P.fill(poly(P, [t(u0, 0), t(u1, 0), t(u1, 1), t(u0, 1)]), fill);
  strip(0, 1, '#2a272c');
  strip(0, 0.26, PAL.rubber);
  strip(0.3, 0.62, '#3e3a40');
  strip(0.62, 0.74, '#2c292e');
  strip(0.78, 1, PAL.rubber);
  line(P, [t(0.13, 0), t(0.13, 1)], '#55515b', 1.4, 0.9);
  line(P, [t(0.33, 0), t(0.33, 1)], '#8a858e', 1.6, 0.9);
  line(P, [t(0.89, 0), t(0.89, 1)], '#4a4650', 1.2, 0.8);
  line(P, [t(0, 0), t(0, 1)], PAL.ink, 2.4);
  line(P, [t(1, 0), t(1, 1)], '#0b0a0c', 2.4);

  // ---- The window's own frame and rubber, over the top and down the front, turning onto the sill ----
  // From outside in: the door's steel frame lapping the pillar (a lit edge, a dark face), the rubber run
  // with its bead, and the lip the glass slides behind.
  const down = RUN.slice(0, CORNER + 3);
  const L = (d: number, color: string, w: number, al = 1, run = RUN) => line(P, offset(run, d), color, w, al);
  L(23, '#211f23', 15, 1, down);
  L(29.5, '#5e5a64', 1.6, 0.9, down);
  L(31, PAL.ink, 2, 1, down);
  L(20, '#3a363d', 4, 1, down);
  // (Down the channel the rubber is deep, the glass runs in it; along the sill it is only a lip.)
  const ease = (i: number) => Math.min(1, Math.max(0, (i - CORNER) / (SILL - CORNER)));
  const w = (chan: number, sill: number) => (i: number) => chan + (sill - chan) * ease(i);
  // (Its inner lip reaches in to the glass's front edge, which stands 12 px inside the channel: paneFrontX.)
  ribbon(P, RUN, w(-12, -2), w(17.5, 7), PAL.rubber);
  ribbon(P, RUN, w(-9.5, -1.2), w(-3, -0.8), '#2c292f');
  ribbon(P, RUN, w(-4.2, -1), w(-3, -0.6), '#6a6670');
  ribbon(P, RUN, w(7, 0.2), w(12, 3.6), '#38343b');
  ribbon(P, RUN, w(10.2, 0.4), w(11.8, 1.8), '#7d7884');
  ribbon(P, RUN, w(16.8, 6.4), w(18.2, 7.8), PAL.ink);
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

/**
 * The rear door below the window, all of it on the door's own plane as the live eye sees it
 * (cabin-geom onDoor), so its lines run to the road's vanishing point, the arm lies on it, and the
 * 3D door (cabin-lower.ts) carries on from it below the picture: a padded vinyl cap along the top,
 * a cloth panel with the handle in its cup and the speaker, and the armrest with the window's switch
 * and the pull.
 */
export function paintRearDoor(P: Painter, seed: number, S0: Pt, S1: Pt): void {
  // (Its back end is past the picture's right edge, and past the overscan's.)
  const xF = 0.1;
  const xB = -0.6;
  // The cap: from the glass in (its top, seen from above), then its face turning down to the panel.
  const CAP = 0.04;
  const capIn = 0.028;
  const top = (x: number, i: number) => onDoor(x, doorBelt(x), i);
  const below = (x: number, d: number, i = 0) => onDoor(x, doorBelt(x) - d, i);
  // ---- The panel: cloth, lit from the window at the top, falling into shade ----
  // (In front of its edge, the dark of the door's opening down to the pillar.)
  P.fill(poly(P, [[590, 496], [612, 504], below(xF - 0.02, 0.03), onDoor(xF - 0.02, 0.3), onSide(B.frame, 0.2, 0)]), '#171413');
  P.part('panel', () => {
    const door = poly(P, [S0, S1, onDoor(xB, 0.3), onDoor(xF, 0.3), below(xF, 0)]);
    bands(P, door, ...below(-0.1, CAP), ...onDoor(-0.1, 0.66), ['#5e5146', '#54483e', '#483d35', '#3c332d', '#302927'], [0, 0.2, 0.45, 0.68, 0.88], 2);
    P.texture(door, 0.08, 0.35);
    specks(P, door, '#75665a', 0.008, seed + 9);
  });
  // ---- The cap: padded vinyl, smooth, one long sheen ----
  P.part('cap', () => {
    const ends = (g: (x: number) => Pt) => [xF, -0.1, -0.3, xB].map(g);
    const roll = poly(P, [...ends((x) => top(x, -0.004)), ...ends((x) => below(x, CAP, capIn)).reverse()]);
    loft(P, ends((x) => top(x, -0.004)), ends((x) => below(x, CAP, capIn)), ['#8f7864', '#a48b75', '#836d5b', '#5f4f42', '#463a31'], [0, 0.14, 0.4, 0.66, 0.88]);
    P.texture(roll, 0.05, 0.04);
    line(P, ends((x) => top(x, capIn * 0.75)), '#d8c0a0', 1.5, 0.6);
    line(P, [below(xF, CAP, capIn), below(xB, CAP, capIn)], PAL.ink, 2.4);
  });
  // The panel's stitching under it.
  P.part('stitch', () => {
    const st: Pt[] = [below(xF - 0.03, CAP + 0.022), below(xB, CAP + 0.022)];
    line(P, st, '#2a221e', 1.2, 0.8);
    P.ctx.save();
    P.ctx.setLineDash([5 * P.kx, 4 * P.kx]);
    line(P, st.map(([x, y]) => [x, y - 1.4] as Pt), '#a08c78', 1.3, 0.75);
    P.ctx.restore();
  });
  // ---- The speaker: a round grille of holes in a thin ring, leaning back with the door ----
  P.part('speaker', () => {
    const f = (u: number, v: number) => onDoor(-0.275 + u, 0.868 + v);
    const ring = poly(P, onFaceOval(f, 0, 0, 0.055, 0.05));
    bands(P, ring, ...f(0, 0.05), ...f(0, -0.05), ['#7c6c5e', '#54473d', '#3a302b'], [0, 0.35, 0.7], 1);
    P.stroke(ring, PAL.ink, 1.6);
    const net = poly(P, onFaceOval(f, 0, 0, 0.046, 0.041));
    P.fill(net, '#191617');
    for (let r = 0.007; r < 0.04; r += 0.0078)
      for (let k = 0, n = Math.round((r / 0.007) * 5.5); k < n; k++) {
        const an = (k / n) * Math.PI * 2;
        const [x, y] = f(r * 1.1 * Math.cos(an), r * Math.sin(an));
        P.fill(oval(P, x, y, 1.7, 1.4), '#6e6056');
      }
    P.stroke(net, '#0c0a0b', 1.2);
  });
  // ---- The gap at the door's front edge, and the edge itself catching the light ----
  P.part('gap', () => {
    const gap = [below(xF, 0.012), onDoor(xF, 0.3)];
    line(P, gap, '#0e0c0d', 3);
    line(P, gap.map(([x, y]) => [x + 3.2, y] as Pt), '#8a7664', 1.2, 0.7);
  });
  // ---- The armrest: a padded pad standing out from the door, level, its front end rounded ----
  const A = ARMREST;
  P.part('rest', () => {
      const pad = (x: number, i: number) => onDoor(x, A.top, i);
    const topShape: Pt[] = [pad(A.front, 0), pad(A.front, A.out * 0.55), pad(A.front - 0.012, A.out * 0.85), pad(A.front - 0.035, A.out), pad(A.back, A.out), pad(A.back, 0)];
    const under: Pt[] = [pad(A.front, 0), pad(A.front, A.out * 0.55), pad(A.front - 0.012, A.out * 0.85), pad(A.front - 0.035, A.out), onDoor(A.front - 0.035, A.top - A.thick, A.out * 0.9), onDoor(A.front - 0.012, A.top - A.thick, A.out * 0.75), onDoor(A.front, A.top - A.thick, A.out * 0.4), onDoor(A.front, A.top - A.thick, 0)];
    // Its shadow on the door under and behind it.
    P.fill(poly(P, [onDoor(A.front, A.top + 0.002), onDoor(xB, A.top + 0.012), onDoor(xB, 0.3), onDoor(A.front, 0.3)]), 'rgba(16,11,10,0.4)');
    P.fill(poly(P, [pad(A.front - 0.035, A.out), pad(A.back, A.out), onDoor(A.back, A.top - A.thick, A.out * 0.9), onDoor(A.front - 0.035, A.top - A.thick, A.out * 0.9)]), '#4a3e35');
    P.fill(poly(P, under), '#5a4c40');
    line(P, under.slice(4), PAL.ink, 1.8);
    const padTop = poly(P, topShape);
    bands(P, padTop, ...pad(-0.08, 0), ...pad(-0.08, A.out), ['#7e6b5a', '#937d68', '#a48c74'], [0, 0.3, 0.7], 2);
    P.texture(padTop, 0.06, 0.06);
    P.stroke(padTop, PAL.ink, 1.8);
    line(P, [pad(A.front - 0.006, A.out * 0.55), pad(A.front - 0.02, A.out * 0.86), pad(A.front - 0.045, A.out * 0.95), pad(A.back, A.out * 0.95)], '#d8bf9e', 1.6, 0.8);
  });
  // The window's switch: a dark plate let into the pad's front, one rocker on it with its lit front edge.
  P.part('switch', () => {
    const s = (x: number, i: number) => onDoor(x, A.top + 0.002, i);
    const plate = poly(P, onFaceRect(s, -0.012, 0.016, -0.078, 0.066, 0.008));
    P.fill(plate, '#2a2628');
    P.stroke(plate, PAL.ink, 1.6);
    const k = (x: number, i: number) => onDoor(x, A.top + 0.009, i);
    const key = poly(P, onFaceRect(k, -0.026, 0.026, -0.062, 0.056, 0.005));
    bands(P, key, ...k(-0.026, 0.04), ...k(-0.062, 0.04), ['#a8a2a0', '#6e686a', '#464144'], [0, 0.3, 0.62], 1);
    P.stroke(key, PAL.ink, 1.4);
    line(P, [k(-0.044, 0.028), k(-0.044, 0.054)], '#1c191b', 1.2);
  });
  // The pull: a deep cup in the pad, a lit lip along its near edge.
  P.part('pull', () => {
    const s = (x: number, i: number) => onDoor(x, A.top + 0.001, i);
    const cup = poly(P, onFaceRect(s, -0.115, 0.02, -0.25, 0.062, 0.016));
    bands(P, cup, ...s(-0.18, 0.02), ...s(-0.18, 0.062), ['#0e0c0c', '#1c1817', '#2e2723'], [0, 0.4, 0.8], 1);
    P.stroke(cup, PAL.ink, 1.8);
    line(P, [s(-0.125, 0.064), s(-0.24, 0.064)], '#c8ae90', 1.6, 0.8);
  });
  // ---- The inner handle: a chromed lever lying across a dish sunk in the panel ----
  P.part('handle', () => {
    const cy = 0.868;
    const f = (u: number, v: number, i = 0) => onDoor(-0.045 - u, cy + v, i);
    const bez = poly(P, onFaceRect((u, v) => f(u, v, 0.006), -0.066, 0.037, 0.066, -0.037, 0.02));
    bands(P, bez, ...f(0, 0.037), ...f(0, -0.037), ['#a39180', '#7e6d5f', '#594b41', '#43382f'], [0, 0.22, 0.55, 0.82], 1);
    P.stroke(bez, PAL.ink, 2);
    // The dish: dark at the top where the bezel shades it, lighter at the bottom where the light falls in.
    const dish = poly(P, onFaceRect(f, -0.055, 0.028, 0.055, -0.028, 0.015));
    bands(P, dish, ...f(0, 0.028), ...f(0, -0.028), ['#141011', '#221c1b', '#382e2a', '#54473e'], [0, 0.4, 0.68, 0.86], 1);
    P.stroke(dish, PAL.ink, 1.6);
    // The lever: hinged at its front end, a broad flat paddle to pull, standing clear of the dish.
    const g = (u: number, v: number) => f(u, v, 0.014 + 0.1 * Math.max(0, u + 0.02));
    const lever = onFaceRect(g, -0.05, 0.013, 0.042, -0.009, 0.007);
    P.fill(poly(P, lever.map(([x, y]) => [x + 3, y + 7] as Pt)), 'rgba(0,0,0,0.5)');
    const lv = poly(P, lever);
    bands(P, lv, ...g(0, 0.013), ...g(0, -0.009), ['#fbf9f4', '#d4d1ca', '#8d8a86', '#5c5a58', '#a5a29d'], [0, 0.18, 0.45, 0.62, 0.84], 1);
    P.stroke(lv, PAL.ink, 1.8);
    line(P, [g(-0.034, 0.012), g(-0.034, -0.008)], '#3a3836', 1.4);
    P.fill(poly(P, onFaceOval(g, -0.042, 0.002, 0.0035, 0.0045, 12)), '#3a3836');
  });
  // (The rubber lip along the belt, where the glass goes down into the door, is the frame's: paintFrame.)

  // ---- The lock pin: a ribbed knob standing up through a ferrule in the cap ----
  {
    const [x, y] = top(-0.012, 0.018);
    const fer = oval(P, x, y, 8.5, 4, 0.35);
    P.fill(fer, '#2c2623');
    P.stroke(fer, PAL.ink, 1.4);
    const stem = poly(P, [[x - 2, y], [x - 2, y - 9], [x + 2, y - 9], [x + 2, y]]);
    P.fill(stem, PAL.chrome[1]);
    P.stroke(stem, PAL.ink, 1);
    const knob = poly(P, [[x - 5.5, y - 8], [x - 5, y - 25], [x - 2.5, y - 28], [x + 2.5, y - 28], [x + 5, y - 25], [x + 5.5, y - 8]], true, 0.3);
    bands(P, knob, x - 5.5, 0, x + 5.5, 0, ['#efe5d2', '#cdbfa8', '#93856f'], [0, 0.35, 0.72], 1);
    for (const d of [12, 15.5, 19]) line(P, [[x - 4.5, y - d], [x + 4.5, y - d]], '#7c6e5a', 1, 0.8);
    P.stroke(knob, PAL.ink, 1.5);
  }
}
