// The painted cabin past the picture's edges (the overscan, paint.ts PAD): what a moved head
// (head.ts) sees when it turns or leans further than the picture reaches. Painted once, in the
// same brushes, on a wider canvas (compose.ts): the roof lining and everything drawn from the
// cabin box simply carry on; this adds the parts placed by hand at the picture's edges: the
// window frame's top over the side window and the quarter light, and the rear pillar (the
// C-pillar's trim) past the quarter light's back edge. Below the picture the lower cabin is 3D
// (cabin-lower.ts).
import { Painter, Pt } from './paint';
import { bands, specks, poly, line } from './cabin-kit';
import { PAL } from './cabin-front';
import { LAYOUT } from './interior';

export function paintMargins(P: Painter, seed: number): void {
  const [bx0, by0, bx1] = P.bounds();
  const XR = bx1 + 4;
  const top = by0 - 4;
  const [S0, S1] = LAYOUT.sill;
  const sy = (x: number) => S0[1] + ((x - S0[0]) * (S1[1] - S0[1])) / (S1[0] - S0[0]);

  // ---- The rear pillar's trim, past the quarter light's back edge ----
  const cp = poly(P, [[1344, top], [XR, top], [XR, sy(XR) - 2], [1344, sy(1344) - 2]]);
  bands(P, cp, 1344, 300, XR, 330, PAL.trim.slice(1), [0, 0.2, 0.45, 0.7, 0.88]);
  // (Darker up toward the roof, where the window's light doesn't reach.)
  bands(P, cp, 0, top, 0, 420, ['rgba(40,30,24,0.35)', 'rgba(40,30,24,0.18)', 'rgba(0,0,0,0)'], [0, 0.35, 0.8], 3);
  P.texture(cp, 0.08, 0.2);
  specks(P, cp, '#a88e70', 0.012, seed + 71);
  // The quarter light's rubber along its back edge, and the trim's edge against it.
  line(P, [[1344, 186], [1344, sy(1344) - 4]], PAL.rubber, 8);
  line(P, [[1349, 190], [1349, sy(1344) - 6]], '#4a464c', 1.2, 0.8);
  line(P, [[1352, 196], [1352, sy(1344) - 8]], '#e0c8a4', 1, 0.35);
  // The corner trim over the quarter light, running on up into the pillar.
  const corner = poly(P, [[1140, top], [1344, top], [1344, 192], [1150, 2], [1140, 0]]);
  bands(P, corner, 1180, 0, 1300, 160, ['#3e383a', '#2e2a2c', '#221f21'], [0, 0.4, 0.8]);
  line(P, [[1152, 0], [1344, 188]], PAL.rubber, 7);
  line(P, [[1344, 192], [1344, top]], PAL.line, 2);

  // ---- The window frame's top, over the side window and the divider ----
  // As the frame is drawn down the front of the window (cabin-side.ts paintBPillar): the rubber run
  // with its grey bead by the glass, the door's dark frame, its lit edge, the roof lining above.
  const run: Pt[] = [[600, -4], [1150, -4]];
  const strip = (y0: number, y1: number, fill: string) => P.fill(poly(P, [[run[0][0], y0], [run[1][0], y0], [run[1][0], y1], [run[0][0], y1]]), fill);
  strip(-46, -4, '#262428');
  strip(-14, -2, PAL.rubber);
  line(P, [[run[0][0], -12], [run[1][0], -12]], '#3a373d', 4);
  line(P, [[run[0][0], -13], [run[1][0], -13]], '#64606a', 1.2, 0.9);
  line(P, [[run[0][0], -38], [run[1][0], -38]], '#141214', 4);
  line(P, [[run[0][0], -42], [run[1][0], -42]], PAL.line, 2);
  line(P, [[run[0][0], -44], [run[1][0], -44]], '#d8bf9a', 1, 0.4);
}
