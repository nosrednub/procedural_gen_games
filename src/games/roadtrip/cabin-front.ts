// The front half of the painted cabin: the roof lining with its soft folds and the
// dome light, the windscreen's frame and tint band, the sun visor and its clip, the
// grab handle, the rear-view mirror (the road behind in it) and the air freshener,
// the windscreen pillar, the little front side window with the side mirror, the
// dashboard with its vent, and the front door panel (switch, handle, pull, and a
// map in the pocket). All in reference coordinates.
import { Painter, Pt } from './paint';
import { bands, rings, specks, poly, line, rrect, oval, within } from './cabin-kit';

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

export function paintRoof(P: Painter, seed: number, windows: Pt[][]): void {
  const all = poly(P, [[0, 0], [1344, 0], [1344, 756], [0, 756]]);
  // Light from the windscreen and the side window: brighter low and to the right, darker up in the roof.
  rings(P, all, 230, 250, 640, 330, PAL.roof, [0, 0.3, 0.46, 0.6, 0.74, 0.88]);
  // Soft folds of the lining: long gentle swells, each a lit crest over a shadowed trough.
  const folds: Pt[][] = [
    [[-20, 74], [120, 58], [260, 52], [380, 38], [470, 10]],
    [[-20, 128], [100, 112], [230, 104], [340, 92], [420, 64], [470, 30]],
    [[160, 20], [260, 14], [360, 4]],
  ];
  for (const f of folds) {
    // Broad and soft: a lit swell, dithered, over a shadowed trough.
    line(P, f.map(([x, y]) => [x, y + 9] as Pt), '#3e352d', 12, 0.12, true);
    line(P, f, '#b09f86', 14, 0.1, true);
    line(P, f.map(([x, y]) => [x, y - 2] as Pt), '#b09f86', 6, 0.1, true);
  }
  // The weave of the lining: fine flecks of light and dark.
  specks(P, all, '#5a4e42', 0.008, seed + 2);
  P.texture(all, 0.08, 0.1);
  for (const w of windows) P.cut(P.path(w));
}

export function paintWindscreen(P: Painter, ws: Pt[]): void {
  // The tinted sun band across the top of the glass (see-through: it stays translucent).
  const band = poly(P, [[0, 182], [318, 177], [324, 184], [334, 212], [0, 214]]);
  P.fill(band, 'rgba(58,74,92,0.34)');
  within(P, band, () => {
    // A dithered lower edge so the band fades in pixels, not a gradient.
    const c = P.ctx;
    c.fillStyle = 'rgba(58,74,92,0.3)';
    for (let x = 0; x < P.X(340); x += 2) c.fillRect(x, P.Y(214), 1, Math.max(1, P.ky * 2));
  });
  // A faint sheen across the glass, the windscreen's own reflection of the dash.
  const sheen = poly(P, [[80, 214], [150, 214], [40, 392], [-30, 392]]);
  P.fill(sheen, 'rgba(255,248,236,0.06)');
  // The lip of the lining folding down over the top of the glass, and the seal.
  const lip = poly(P, [[0, 168], [150, 166], [318, 166], [336, 178], [344, 196], [320, 186], [150, 184], [0, 186]], true, 0.4);
  bands(P, lip, 0, 166, 0, 186, ['#9c8b74', '#85755f', '#6a5c4c'], [0, 0.4, 0.75], 2);
  line(P, [[0, 186], [150, 184], [318, 182], [340, 202]], PAL.rubber, 5);
  line(P, [[0, 184], [150, 182], [316, 180]], '#3a3436', 1.2, 0.8);
  // The seal down the windscreen's right edge.
  line(P, [[340, 200], [360, 392]], PAL.rubber, 5);
  P.stroke(P.path(ws), PAL.ink, 2, 0.8);
}

export function paintAPillar(P: Painter, front: Pt[]): void {
  const pillar = poly(P, [[318, 177], [388, 180], [404, 176], [400, 426], [362, 426], [340, 200]]);
  bands(P, pillar, 336, 300, 402, 300, ['#a48c70', '#8f7a62', '#786652', '#5f5144'], [0, 0.3, 0.6, 0.85]);
  P.texture(pillar, 0.08, 0.18);
  line(P, [[344, 204], [366, 392]], '#c2a986', 1.5, 0.7);
  P.stroke(pillar, PAL.line, 2, 0.9);

  // The side mirror outside the little window: its housing, and the road behind in its glass.
  const housing = poly(P, [[418, 350], [452, 340], [482, 346], [490, 384], [482, 422], [426, 424], [414, 390]], true, 0.5);
  bands(P, housing, 418, 340, 486, 424, ['#3a383c', '#2a282c', '#1c1b1e'], [0, 0.35, 0.7]);
  const g = poly(P, [[428, 358], [470, 353], [478, 388], [472, 414], [432, 415], [424, 388]], true, 0.5);
  mirrorView(P, g, 450, 384, 54, 62, 0.9);
  line(P, [[432, 362], [464, 358]], '#ffffff', 1.5, 0.55);
  P.stroke(g, '#0e0d0f', 1.5);
  P.stroke(housing, PAL.ink, 2);

  // The little window's frame: a fat rubber channel with a lighter lip inside.
  P.stroke(P.path(front), PAL.rubber, 18);
  P.stroke(P.path(front), '#3c383e', 9);
  P.stroke(P.path(front), '#1c1a1d', 4);
  P.stroke(P.path([[407, 186], [433, 214], [463, 326], [474, 418]], false), '#5e5a64', 1.2, 0.9);
  P.stroke(P.path([[392, 188], [396, 418]], false), '#5e5a64', 1.2, 0.8);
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
  const dash = poly(P, [[0, 392], [360, 392], [400, 430], [404, 520], [0, 520]]);
  bands(P, dash, 0, 392, 0, 520, PAL.dash, [0, 0.07, 0.2, 0.5, 0.8]);
  specks(P, dash, '#3e3b39', 0.02, 11);
  // The top of the dash catches the sky: a pale line along its edge.
  line(P, [[0, 393], [358, 393]], '#7a7470', 2);
  line(P, [[0, 396], [356, 396]], '#2a2828', 1, 0.8);
  // The vent: a frame, louvres stepping down, and one tab to aim them.
  const vent = rrect(P, 296, 412, 80, 42, 6);
  P.fill(vent, '#141314');
  within(P, vent, () => {
    for (let y = 416; y < 454; y += 6) {
      line(P, [[298, y], [376, y + 1]], '#4e4b4a', 2.5);
      line(P, [[298, y - 1.5], [376, y - 0.5]], '#6e6a66', 1, 0.8);
    }
  });
  P.fill(rrect(P, 330, 428, 10, 8, 2), '#8a8682');
  P.stroke(vent, '#5c5856', 2);
  P.stroke(vent, PAL.ink, 1);
  // The glovebox seam and its latch, low under the vent.
  line(P, [[190, 470], [372, 472], [388, 520]], '#121112', 1.5, 0.9, true);
  line(P, [[190, 472], [372, 474]], '#4e4a48', 1, 0.6);
  P.fill(rrect(P, 300, 482, 30, 8, 3), '#3c3a3a');
  line(P, [[302, 482], [328, 482]], '#6c6866', 1);
  // The edge of the centre stack peeking past the headrest: the clock's little amber display
  // and a dial (the driver's gauges are further left, out of sight behind the seat).
  const lcd = rrect(P, 204, 404, 44, 14, 2);
  P.fill(lcd, '#141210');
  for (const [x, w] of [[209, 6], [217, 6], [228, 6], [236, 6]] as Pt[]) P.fill(rrect(P, x, 407, w, 8, 1), '#c88a3a');
  P.fill(rrect(P, 225, 408, 1.5, 2, 0.5), '#c88a3a');
  P.fill(rrect(P, 225, 412, 1.5, 2, 0.5), '#c88a3a');
  P.stroke(lcd, '#4a4644', 1.2);
  const dial = oval(P, 224, 444, 11, 11);
  bands(P, dial, 214, 434, 234, 454, ['#6a6662', '#3e3b39', '#262423'], [0, 0.4, 0.75], 1);
  line(P, [[224, 444], [229, 437]], '#d8d4ce', 1.2);
  P.stroke(dial, PAL.ink, 1.2);
  // The dash's own seams.
  P.stroke(dash, PAL.ink, 2, 0.8);
}

export function paintFrontDoor(P: Painter): void {
  const door = poly(P, [[398, 426], [478, 424], [486, 756], [340, 756], [344, 520], [404, 520], [402, 440]]);
  bands(P, door, 0, 426, 0, 756, ['#7a6e60', '#6c6155', '#5c534a', '#4c453e', '#3e3833'], [0, 0.12, 0.3, 0.55, 0.8]);
  P.texture(door, 0.1, 0.2);
  // The upper trim under the window, a padded rail catching the light.
  const rail = poly(P, [[400, 428], [478, 426], [479, 446], [401, 450]]);
  bands(P, rail, 0, 428, 0, 450, ['#a09080', '#847566', '#665a4e'], [0, 0.35, 0.7], 2);
  P.stroke(rail, PAL.line, 1.5, 0.9);
  // The inner handle: a chrome lever in a dark recess, high on the panel.
  const rec = poly(P, [[414, 470], [446, 466], [452, 500], [418, 506]], true, 0.4);
  bands(P, rec, 0, 466, 0, 506, ['#0e0d0d', '#1a1817', '#26221f'], [0, 0.5, 0.8], 2);
  line(P, [[424, 476], [426, 492], [440, 498]], PAL.chrome[2], 4, 1, true);
  line(P, [[423, 475], [425, 491], [439, 497]], PAL.chrome[0], 1.5, 1, true);
  P.stroke(rec, '#8a7c6c', 1.5, 0.8);
  P.stroke(rec, PAL.ink, 1);
  // The armrest: a padded ledge standing out of the panel, lit on top, a shadow under it.
  P.fill(poly(P, [[346, 612], [484, 600], [486, 628], [346, 642]]), 'rgba(20,16,14,0.45)');
  const top = poly(P, [[356, 556], [480, 546], [484, 562], [352, 574]], true, 0.2);
  bands(P, top, 0, 546, 0, 574, ['#a69482', '#93826f', '#7e6f5f'], [0, 0.35, 0.75], 1);
  const face = poly(P, [[352, 574], [484, 562], [486, 600], [348, 614]], true, 0.2);
  bands(P, face, 0, 562, 0, 614, ['#66594d', '#574c42', '#463d36'], [0, 0.35, 0.75], 2);
  line(P, [[354, 574], [484, 562]], '#c2ae94', 1.5, 0.9);
  P.stroke(top, PAL.line, 1.5);
  P.stroke(face, PAL.line, 1.5);
  // The window switch at its front, and the pull cup.
  const sw = poly(P, [[440, 552], [470, 549], [472, 560], [442, 563]]);
  P.fill(sw, '#2a2624');
  P.fill(poly(P, [[446, 553], [466, 551], [467, 557], [447, 559]]), '#5a5450');
  line(P, [[446, 553], [466, 551]], '#8c8680', 1);
  P.fill(poly(P, [[380, 580], [430, 576], [432, 596], [382, 600]], true, 0.4), '#1a1614');
  line(P, [[382, 599], [431, 595]], '#8a7a6a', 1.2, 0.8);
  // The door pocket, with a folded road map tucked in it.
  const pocket = poly(P, [[350, 684], [484, 674], [486, 756], [346, 756]]);
  const map = poly(P, [[392, 660], [436, 648], [446, 690], [400, 700]]);
  P.fill(map, '#e8dcc0');
  within(P, map, () => {
    // Folds and the printed roads.
    for (const x of [404, 418, 432]) line(P, [[x, 640], [x + 6, 704]], '#c4b496', 1.5);
    line(P, [[394, 690], [412, 672], [428, 676], [444, 660]], '#b85a44', 2, 1, true);
    line(P, [[400, 664], [416, 684], [440, 686]], '#5a7a98', 1.5, 1, true);
    P.fill(poly(P, [[420, 652], [436, 648], [438, 660], [422, 664]]), '#8aa070');
  });
  P.stroke(map, '#6a5a44', 1.5);
  bands(P, pocket, 0, 674, 0, 756, ['#4a423b', '#3a3430', '#2c2826'], [0, 0.2, 0.6], 2);
  line(P, [[350, 684], [484, 674]], '#7e7062', 2);
  P.stroke(pocket, PAL.line, 1.5, 0.8);
  P.stroke(door, PAL.line, 2, 0.9);
}

export function paintVisor(P: Painter): void {
  // The overhead console with its map-light buttons, at the far left.
  const con = poly(P, [[-10, 124], [48, 126], [62, 150], [56, 178], [-10, 180]], true, 0.4);
  bands(P, con, 0, 124, 0, 180, ['#8c7c68', '#76685a', '#5e5348'], [0, 0.4, 0.75], 2);
  P.fill(rrect(P, 6, 136, 34, 14, 3), '#4e463e');
  P.fill(rrect(P, 6, 156, 34, 12, 3), '#4e463e');
  line(P, [[8, 137], [38, 137]], '#a89880', 1);
  line(P, [[8, 157], [38, 157]], '#a89880', 1);
  P.stroke(con, PAL.line, 2);

  // The visor: a padded panel, its hinge rod and its clip.
  const visor = poly(P, [[66, 128], [200, 122], [322, 126], [338, 140], [336, 170], [322, 186], [200, 190], [74, 186], [60, 172], [58, 142]], true, 0.5);
  bands(P, visor, 0, 122, 0, 190, ['#b3a184', '#9e8d73', '#887962', '#716452', '#5c5144'], [0, 0.12, 0.4, 0.7, 0.88]);
  P.texture(visor, 0.08, 0.25);
  // Its stitched edge, and the vanity mirror's cover.
  P.stroke(P.blob([[72, 134], [200, 129], [318, 132], [330, 146], [328, 168], [316, 179], [200, 183], [78, 179], [66, 166], [66, 146]], true, 0.5), '#5e5244', 1, 0.6);
  const cover = rrect(P, 134, 140, 132, 30, 6);
  bands(P, cover, 0, 140, 0, 170, ['#a8977c', '#8e7f68', '#7a6c58'], [0, 0.3, 0.75], 2);
  P.stroke(cover, '#4e443a', 1.5);
  line(P, [[138, 141], [262, 141]], '#c7b598', 1, 0.8);
  line(P, [[74, 125], [200, 120], [320, 124]], '#d0bd9c', 1.5, 0.8, true);
  P.stroke(visor, PAL.line, 2.5);
  // The hinge at the left and the clip at the right, holding it up.
  P.fill(rrect(P, 44, 140, 22, 14, 4), '#6e6254');
  P.stroke(rrect(P, 44, 140, 22, 14, 4), PAL.line, 1.5);
  const clip = poly(P, [[300, 182], [324, 180], [328, 192], [304, 196]], true, 0.4);
  bands(P, clip, 0, 180, 0, 196, ['#9a8c7a', '#6e6458', '#4e4640'], [0, 0.4, 0.75], 1);
  P.stroke(clip, PAL.line, 1.5);

  // The dome light: a frosted lens in a bezel, with its switch.
  const bez = oval(P, 196, 52, 44, 15);
  bands(P, bez, 0, 37, 0, 67, ['#a8977e', '#86775f', '#655849'], [0, 0.45, 0.8], 2);
  const lens = oval(P, 196, 52, 34, 9);
  bands(P, lens, 0, 43, 0, 61, ['#efe7d4', '#d6ccb6', '#b8ad98'], [0, 0.4, 0.75], 1);
  line(P, [[176, 48], [204, 46]], '#ffffff', 1.5, 0.7);
  P.stroke(lens, '#5a4e40', 1.2);
  P.stroke(bez, PAL.line, 1.5);
  P.fill(rrect(P, 236, 48, 8, 8, 2), '#5a5046');

  // The grab handle above the side window: a squared C of moulded plastic, open toward the window.
  const C: Pt[] = [[388, 102], [366, 98], [348, 108], [342, 128], [350, 148], [372, 156]];
  line(P, C, PAL.line, 20, 1, true);
  line(P, C, '#6e604e', 15, 1, true);
  line(P, C.map(([x, y]) => [x + 1, y - 1.5] as Pt), '#8e7d66', 10, 1, true);
  line(P, C.map(([x, y]) => [x + 1.5, y - 3] as Pt), '#b8a486', 3, 0.9, true);
  // Its inside face, in shadow.
  line(P, [[384, 110], [366, 108], [356, 116], [354, 128], [360, 140], [372, 146]], '#3e352c', 3, 0.8, true);
  for (const [x, y] of [[388, 102], [372, 156]] as Pt[]) {
    const pad = oval(P, x, y, 10, 8);
    bands(P, pad, 0, y - 8, 0, y + 8, ['#a08e74', '#7c6c58', '#5e5244'], [0, 0.4, 0.75], 1);
    P.stroke(pad, PAL.line, 1.5);
  }

  // The rear-view mirror on its stalk, the road behind in it.
  const stalk = poly(P, [[32, 170], [46, 170], [48, 210], [36, 210]]);
  bands(P, stalk, 32, 0, 48, 0, ['#4a4648', '#2e2c2e', '#1e1c1e'], [0, 0.35, 0.7], 1);
  P.stroke(stalk, PAL.ink, 1.2);
  const body = poly(P, [[-6, 206], [44, 203], [64, 210], [72, 232], [66, 254], [42, 260], [-6, 260]], true, 0.5);
  bands(P, body, 0, 203, 0, 260, ['#3a383c', '#242226', '#18171a'], [0, 0.3, 0.7], 2);
  const glass = poly(P, [[-6, 213], [42, 211], [58, 216], [64, 232], [59, 249], [40, 253], [-6, 253]], true, 0.5);
  mirrorView(P, glass, 26, 232, 70, 42, -1);
  P.stroke(glass, '#0c0b0c', 1.5);
  line(P, [[0, 207], [44, 205], [62, 212]], '#6a666c', 1.2, 0.9, true);
  P.stroke(body, PAL.ink, 2);

  // The air freshener on its string: a little paper pine, turning slowly.
  line(P, [[46, 258], [50, 276]], '#e8e0d0', 1);
  const tree = poly(P, [[50, 274], [58, 286], [54, 286], [62, 298], [56, 298], [64, 310], [36, 310], [44, 298], [38, 298], [46, 286], [42, 286]]);
  bands(P, tree, 40, 280, 62, 306, ['#7eb06a', '#5f9450', '#467a3c'], [0, 0.4, 0.75], 1);
  P.stroke(tree, '#1e3a1c', 1.2);
  P.fill(poly(P, [[48, 310], [52, 310], [52, 316], [48, 316]]), '#7a5a3a');
}
