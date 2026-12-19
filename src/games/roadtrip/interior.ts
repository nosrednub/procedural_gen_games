// The inside of the car, painted: a detailed pixel illustration laid over the
// world, with the windows cut out so the drive shows through. Laid out in the
// reference picture's space (1344 × 756): the windscreen and the road ahead at
// the left, the front passenger headrest, the pillars with the seat belt, and the
// big side window, its glass wound half down.
import { Painter, Pt, hexA } from './paint';

/** Where things are, in reference coordinates (shared with the hand and the camera). */
export const LAYOUT = {
  windscreen: [[0, 182], [150, 179], [318, 177], [340, 200], [360, 392], [0, 392]] as Pt[],
  front: [[386, 182], [404, 176], [432, 208], [462, 322], [476, 424], [398, 426]] as Pt[],
  rear: [[548, 80], [566, 40], [600, 12], [634, 0], [1086, 0], [1172, 684], [604, 500]] as Pt[],
  quarter: [[1142, 0], [1152, 0], [1344, 188], [1344, 740], [1192, 692]] as Pt[],
  /** The top edge of the lowered glass, and the sill. */
  glass: [[620, 426], [1344, 676]] as Pt[],
  sill: [[604, 500], [1344, 742]] as Pt[],
};

export function paintInterior(canvas: HTMLCanvasElement, seed: number): void {
  const P = new Painter(canvas, seed);
  const c = P.ctx;
  c.clearRect(0, 0, canvas.width, canvas.height);
  const all = P.path([[0, 0], [1344, 0], [1344, 756], [0, 756]]);

  // ---- Headliner (the whole roof lining), then the windows cut out of it ----------
  P.fill(all, P.lin(0, 0, 700, 300, [[0, '#6a5a47'], [0.5, '#5e4f3e'], [1, '#463a2f']]));
  P.fill(all, P.rad(200, 40, 420, [[0, 'rgba(140,118,90,0.5)'], [1, 'rgba(140,118,90,0)']]));
  // The roof's edge above the side windows falls into shadow.
  P.fill(all, P.lin(400, 0, 640, 0, [[0, 'rgba(30,24,20,0)'], [1, 'rgba(30,24,20,0.35)']]));
  P.texture(all, 0.16, 0.12);
  for (const w of [LAYOUT.windscreen, LAYOUT.front, LAYOUT.rear, LAYOUT.quarter]) P.cut(P.path(w));

  // ---- The windscreen's frame, the visor, the mirror, the grab handle --------------
  // A dark seam where the headliner meets the windscreen and pillars.
  P.stroke(P.path([[0, 184], [320, 178], [392, 176], [404, 176]], false), '#2a221c', 3);
  const visor = P.blob([[62, 130], [200, 124], [330, 126], [338, 152], [330, 178], [200, 182], [66, 180], [56, 154]]);
  P.fill(visor, P.lin(0, 124, 0, 182, [[0, '#8a7760'], [0.25, '#715f4b'], [1, '#5b4b3b']]));
  P.texture(visor, 0.14, 0.15);
  P.stroke(P.path([[70, 130], [326, 128]], false), '#9c8a70', 2);
  P.stroke(P.path([[64, 182], [332, 178]], false), '#3e3329', 3);
  // Top seal of the windscreen.
  P.stroke(P.path([[0, 186], [318, 180], [342, 202]], false), '#262022', 5);
  // Rear-view mirror on its stalk.
  P.fill(P.path([[34, 182], [44, 182], [48, 214], [38, 214]]), '#2a2628');
  const mirror = P.blob([[0, 212], [40, 210], [62, 216], [68, 236], [62, 256], [36, 260], [0, 260]]);
  P.fill(mirror, '#1c1a1c');
  const glassM = P.blob([[0, 218], [40, 217], [56, 222], [60, 236], [56, 250], [36, 253], [0, 253]]);
  P.fill(glassM, P.lin(0, 217, 0, 253, [[0, '#c9cfd2'], [0.45, '#9aa6ad'], [0.5, '#7a7a68'], [1, '#5f6650']]));
  P.stroke(P.path([[4, 222], [44, 221]], false), '#eef2f4', 1.5, 0.7);
  // Grab handle above the side window.
  P.stroke(P.blob([[328, 106], [360, 96], [384, 112], [390, 140], [378, 162]], false), '#3a3028', 14);
  P.stroke(P.blob([[328, 106], [360, 96], [384, 112], [390, 140], [378, 162]], false), '#7c6a54', 9);
  P.stroke(P.blob([[332, 102], [360, 93], [382, 108]], false), '#a8957a', 3);

  // ---- The windscreen pillar and the little front side window ----------------------
  const aPillar = P.path([[318, 177], [388, 180], [404, 176], [398, 426], [362, 426], [340, 200]]);
  P.fill(aPillar, P.lin(330, 0, 400, 0, [[0, '#6b5a48'], [0.5, '#54473a'], [1, '#3a3029']]));
  P.texture(aPillar, 0.14, 0.1);
  P.stroke(P.path([[340, 202], [362, 392]], false), '#8a7860', 2);
  P.stroke(P.path(LAYOUT.front), '#1a1719', 6);
  P.stroke(P.path([[404, 182], [434, 212], [464, 324], [478, 422]], false), '#4a4447', 1.5);
  // The side mirror, outside the little window, catching the sky and the road behind.
  const sideM = P.blob([[420, 352], [452, 344], [480, 350], [486, 386], [480, 420], [428, 422], [418, 388]]);
  P.fill(sideM, '#26262a');
  const sideG = P.blob([[428, 358], [470, 354], [476, 388], [472, 412], [432, 414]]);
  P.fill(sideG, P.lin(0, 354, 0, 414, [[0, '#cfd6da'], [0.5, '#a9b3b6'], [0.55, '#8f8f74'], [1, '#6c7252']]));
  P.stroke(P.path([[432, 362], [466, 359]], false), '#ffffff', 1.5, 0.6);

  // ---- The dashboard under the windscreen --------------------------------------------
  const dash = P.path([[0, 392], [360, 392], [400, 430], [402, 476], [0, 476]]);
  P.fill(dash, P.lin(0, 392, 0, 476, [[0, '#4a4846'], [0.08, '#34322f'], [1, '#232322']]));
  P.texture(dash, 0.18);
  P.stroke(P.path([[0, 394], [358, 394]], false), '#6a6660', 2);
  // Radio and controls at the far left.
  for (let r = 0; r < 4; r++)
    for (let k = 0; k < 3; k++) {
      const x = 4 + k * 20;
      const y = 418 + r * 20;
      P.fill(P.path([[x, y], [x + 14, y], [x + 14, y + 10], [x, y + 10]]), '#4d4f53');
      P.stroke(P.path([[x, y], [x + 14, y]], false), '#8a8e92', 1);
    }
  P.fill(P.blob([[20, 500], [32, 494], [42, 504], [32, 514]]), '#3a3c40');
  // A vent to the right of the headrest.
  const vent = P.path([[324, 410], [376, 412], [378, 456], [326, 456]]);
  P.fill(vent, '#1c1c1d');
  for (let y = 416; y < 454; y += 7) P.stroke(P.path([[328, y], [374, y + 1]], false), '#4a4a4c', 2);
  // The front door under the little window.
  const frontDoor = P.path([[398, 426], [478, 424], [480, 540], [404, 540]]);
  P.fill(frontDoor, P.lin(0, 426, 0, 540, [[0, '#4a423b'], [1, '#2f2a27']]));
  P.texture(frontDoor, 0.16);
  P.fill(P.blob([[414, 470], [446, 466], [452, 494], [418, 500]]), '#1a1818');
  P.stroke(P.path([[420, 490], [444, 488]], false), '#b8b8b8', 2);

  // ---- The pillar between the doors, lit by the low sun ------------------------------
  const bPillar = P.path([[392, 0], [636, 0], [600, 12], [566, 40], [548, 80], [604, 500], [586, 560], [500, 560], [480, 540], [478, 424], [464, 322], [432, 208], [404, 176], [388, 172]]);
  // Mostly in shade, with one narrow strip catching the low sun along its front edge.
  // Lit warm beige by the low sun (as in the reference), darkening toward the window seal and down to the door.
  P.fill(bPillar, P.lin(400, 0, 600, 0, [[0, '#5a4a3a'], [0.12, '#a88c6a'], [0.25, '#dcbe96'], [0.6, '#d4b58e'], [0.85, '#b09070'], [1, '#7a6450']]));
  P.fill(bPillar, P.lin(0, 300, 0, 560, [[0, 'rgba(70,58,48,0)'], [0.5, 'rgba(78,66,56,0.75)'], [1, 'rgba(86,74,62,1)']]));
  P.texture(bPillar, 0.15, 0.08);
  // A soft fold of trim where the pillar meets the roof.
  P.stroke(P.blob([[396, 150], [470, 120], [548, 86]], false), '#ead2ae', 2, 0.45);
  P.stroke(P.path([[434, 210], [466, 322], [480, 424]], false), '#f0d4a8', 2.5, 0.8);
  P.stroke(P.blob([[420, 210], [470, 190], [540, 160]], false), '#5a4a3c', 2, 0.5);
  // The rubber seal down the side window's edge.
  P.stroke(P.path([[636, 0], [600, 12], [566, 40], [548, 80], [604, 500]], false), '#141214', 12);
  P.stroke(P.path([[630, 4], [598, 18], [570, 44], [556, 84], [610, 496]], false), '#3c3638', 2);

  // ---- The seat belt down the pillar --------------------------------------------------
  const anchor = P.blob([[462, 262], [492, 258], [500, 300], [494, 336], [466, 338], [458, 300]]);
  P.fill(anchor, P.lin(460, 0, 500, 0, [[0, '#6e6a66'], [0.5, '#9a958e'], [1, '#55524f']]));
  P.stroke(P.path([[468, 270], [470, 330]], false), '#c8c2b8', 2, 0.8);
  const belt = P.path([[470, 330], [490, 330], [512, 756], [488, 756]]);
  P.fill(belt, P.lin(470, 0, 510, 0, [[0, '#2c2725'], [0.4, '#4a423e'], [1, '#2a2624']]));
  P.texture(belt, 0.2, 0.25);
  P.stroke(P.path([[472, 334], [490, 756]], false), '#5f5650', 1.2, 0.8);
  const latch = P.blob([[478, 580], [508, 578], [512, 612], [500, 640], [484, 638], [474, 610]]);
  P.fill(latch, P.lin(474, 0, 512, 0, [[0, '#5e5c5a'], [0.5, '#a8a6a2'], [1, '#4a4846']]));
  P.fill(P.path([[486, 596], [500, 596], [500, 620], [486, 620]]), '#26262a');

  // ---- The window divider and the top corner ---------------------------------------
  const divider = P.path([[1086, 0], [1142, 0], [1192, 692], [1172, 684]]);
  P.fill(divider, P.lin(1086, 0, 1142, 0, [[0, '#3a363a'], [0.3, '#1c1a1e'], [1, '#121014']]));
  P.stroke(P.path([[1088, 0], [1174, 684]], false), '#5a5660', 1.5);
  const corner = P.path([[1142, 0], [1344, 0], [1344, 188], [1152, 0]]);
  P.fill(corner, P.lin(1150, 0, 1344, 190, [[0, '#2e2a2c'], [1, '#1c1a1c']]));
  P.stroke(P.path([[1152, 0], [1344, 188]], false), '#0e0c0e', 6);

  // ---- The window glass, wound half down: tinted, with a bright top edge ---------------
  const [g0, g1] = LAYOUT.glass;
  const [s0, s1] = LAYOUT.sill;
  const glass = P.path([g0, g1, s1, s0]);
  P.fill(glass, P.lin(0, 430, 0, 740, [[0, 'rgba(170,200,214,0.16)'], [1, 'rgba(90,120,140,0.3)']]));
  // Reflections: a few long streaks along the glass.
  c.save();
  c.clip(glass);
  for (let k = 0; k < 7; k++) {
    const y = 450 + k * 34;
    P.stroke(P.path([[640 + k * 40, y + 10], [1344, y + 220 - k * 8]], false), '#e8f4f8', 1 + (k % 3), 0.12 + (k % 2) * 0.08);
  }
  c.restore();
  P.stroke(P.path([g0, g1], false), '#9edcea', 3);
  P.stroke(P.path([[g0[0], g0[1] + 3], [g1[0], g1[1] + 3]], false), '#2a3c44', 1.5, 0.8);

  // ---- The door below the window -----------------------------------------------------
  const door = P.path([[604, 500], [1344, 742], [1344, 756], [520, 756], [586, 560]]);
  P.fill(door, P.lin(0, 500, 0, 756, [[0, '#3a3431'], [0.3, '#2c2729'], [1, '#3d3632']]));
  P.texture(door, 0.16, 0.06);
  // The upper trim along the sill, catching light, then the window rubber over it.
  P.stroke(P.path([[606, 512], [1344, 752]], false), '#6a5e52', 9, 0.9);
  P.stroke(P.path([[606, 508], [1344, 748]], false), '#9a8a76', 2, 0.8);
  P.stroke(P.path(LAYOUT.sill, false), '#121012', 10);
  P.stroke(P.path([[s0[0], s0[1] - 4], [s1[0], s1[1] - 4]], false), '#4a4446', 1.5);
  // The lock knob.
  const knob = P.blob([[626, 488], [640, 486], [642, 520], [624, 522]]);
  P.fill(knob, P.lin(624, 0, 642, 0, [[0, '#5a5652'], [0.45, '#b2aca2'], [1, '#4a4642']]));
  P.fill(P.blob([[616, 520], [650, 516], [654, 528], [618, 532]]), '#3a3634');
  // The door handle in its recess.
  const recess = P.blob([[616, 552], [664, 552], [694, 562], [698, 610], [660, 616], [622, 608], [612, 580]]);
  P.fill(recess, P.lin(0, 552, 0, 616, [[0, '#0e0d0e'], [1, '#262224']]));
  P.stroke(recess, '#5e5650', 2);
  P.stroke(P.blob([[626, 600], [652, 604], [684, 600]], false), '#d8d8d6', 3);
  P.fill(P.path([[672, 570], [684, 572], [684, 584], [672, 584]]), '#b04a3a');
  // Lower door: an armrest and a lighter panel toward the bottom right.
  const arm = P.path([[700, 650], [1344, 756], [700, 756]]);
  P.fill(arm, P.lin(700, 650, 1100, 756, [[0, 'rgba(120,104,88,0)'], [1, 'rgba(140,122,102,0.55)']]));
  P.stroke(P.path([[640, 640], [1344, 754]], false), '#56493f', 2, 0.6);

  // ---- The headrest and the seat in front ----------------------------------------------
  // The seat back first (below the headrest).
  const seat = P.blob([[0, 600], [70, 594], [180, 598], [300, 600], [380, 618], [430, 660], [452, 756], [0, 756]], true, 0.4);
  P.fill(seat, P.lin(0, 594, 0, 756, [[0, '#8a7460'], [0.15, '#7a6652'], [1, '#55473a']]));
  P.shade(seat, 300, 0, 452, 0, '#2e2620', 0, 0.55);
  P.texture(seat, 0.14, 0.35);
  P.stroke(P.blob([[6, 606], [180, 604], [360, 622], [420, 664]], false), '#b09a7c', 2, 0.7);
  for (const x of [66, 370]) P.stroke(P.blob([[x, 640], [x + 6, 700], [x + 4, 756]], false), '#4a3c30', 2, 0.6);
  // The headrest posts.
  for (const x of [112, 266]) {
    P.fill(P.path([[x, 586], [x + 10, 586], [x + 10, 616], [x, 616]]), P.lin(x, 0, x + 10, 0, [[0, '#bcbcbe'], [1, '#6a6a6e']]));
    P.fill(P.blob([[x - 10, 612], [x + 20, 612], [x + 22, 624], [x - 12, 624]]), '#3e342c');
  }
  // The headrest: rounded, cloth, lit from the window side.
  const head = P.blob([[66, 418], [110, 392], [200, 386], [290, 392], [326, 418], [330, 500], [318, 572], [290, 596], [200, 600], [100, 596], [70, 572], [58, 500]], true, 0.5);
  P.fill(head, P.lin(60, 390, 330, 600, [[0, '#5e5248'], [0.45, '#524840'], [1, '#3a322c']]));
  P.fill(head, P.lin(0, 388, 0, 440, [[0, 'rgba(170,150,124,0.6)'], [1, 'rgba(170,150,124,0)']]));
  P.fill(head, P.rad(290, 430, 90, [[0, 'rgba(190,164,128,0.35)'], [1, 'rgba(190,164,128,0)']]));
  P.shade(head, 0, 480, 0, 600, '#201a16', 0, 0.45);
  P.texture(head, 0.14, 0.45);
  P.stroke(P.blob([[86, 424], [200, 404], [306, 424], [312, 560], [200, 584], [86, 560]], true, 0.5), '#4a3e34', 2, 0.6);
  P.stroke(P.blob([[100, 400], [200, 390], [300, 402]], false), '#c8b090', 2.5, 0.8);
  P.stroke(head, '#2e2620', 2, 0.9);

  // ---- Edges: dark seams where parts meet, the pixel-art line work of the reference ----------
  for (const w of [LAYOUT.windscreen, LAYOUT.front]) P.stroke(P.path(w), '#1c1714', 3, 0.9);
  P.stroke(visor, '#2a221c', 2.5, 0.9);
  P.stroke(aPillar, '#221c18', 2, 0.8);
  P.stroke(bPillar, '#241e1a', 2.5, 0.9);
  P.stroke(dash, '#141212', 2, 0.8);
  P.stroke(door, '#1a1616', 2, 0.6);
  P.stroke(seat, '#2a221c', 2.5, 0.9);
  // ---- Light: the low sun warms the right side of everything a little ---------------------
  c.save();
  c.globalCompositeOperation = 'source-atop'; // only over what's painted, not the open windows
  P.fill(all, P.lin(0, 0, 1344, 756, [[0, hexA('#ff9a40', 0)], [1, hexA('#ff9a40', 0.06)]]));
  c.restore();
  P.crisp(48);
}
