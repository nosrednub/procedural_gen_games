// How the child sits to reach each part of the open window: where the shoulder goes, and how far out along
// the eye's ray the fingertips are held, so the arm is a relaxed, nearly straight one (the elbow bent
// about 30 to 45 degrees) and clears the door and the frame.
//
// Found once, by trying every lean a belted child has against every depth on the rig itself, at a grid
// of spots across the window, and keeping the posture with the easiest elbow that is also close to its
// neighbours' (so the body glides from one to the next). Worked out frame by frame instead, from the
// arm alone, the child leaned in where the door was in the way and the arm folded up at the elbow.
// (At the bottom right the hand is right by the shoulder: the elbow has to bend there, out of the picture.)

/** The grid (reference px): columns from X0 every DX, rows from Y0 every DY. */
const X0 = 560;
const Y0 = 20;
const DX = 60;
const DY = 64;
const COLS = 11;
const ROWS = 11;
/** At each spot, in mm: the shoulder's lean (forward, up, out toward the door), and the depth along the ray. */
// prettier-ignore
const TABLE = new Int16Array([
  80, -20, 0, 480,  74, -20, 0, 480,  51, -20, 0, 486,  46, -14, 0, 491,  40, 14, -6, 514,  34, 20, -29, 520,  34, 14, -40, 514,  29, -20, -46, 474,  0, -54, -74, 411,  -29, -60, -80, 400,  -33, -60, -80, 400,
  80, -26, 0, 480,  80, -25, 0, 485,  75, -20, 0, 510,  70, -15, 5, 520,  40, 10, 5, 525,  10, 15, -10, 520,  5, 15, -35, 515,  5, -20, -45, 480,  5, -55, -70, 420,  5, -55, -80, 410,  6, -54, -80, 411,
  86, -60, 6, 486,  85, -55, 5, 490,  85, -30, 10, 525,  75, -20, 30, 550,  40, -15, 30, 550,  10, -10, 0, 530,  0, 5, -35, 520,  5, -20, -40, 510,  35, -45, -55, 480,  65, -30, -75, 475,  69, -26, -80, 474,
  114, -94, 40, 520,  115, -90, 40, 525,  110, -60, 35, 550,  80, -30, 35, 560,  45, -20, 30, 560,  30, -20, -5, 550,  5, -15, -40, 525,  5, -15, -50, 520,  40, -25, -70, 515,  75, -20, -80, 515,  80, -20, -80, 514,
  120, -100, 69, 554,  120, -100, 65, 555,  110, -85, 35, 560,  75, -50, 10, 560,  45, -25, -5, 560,  30, -20, -40, 550,  5, -15, -70, 525,  5, 5, -80, 520,  40, -10, -85, 520,  75, -15, -85, 520,  80, -14, -86, 520,
  120, -94, 40, 566,  110, -90, 35, 560,  85, -65, 5, 560,  50, -30, -10, 560,  30, -15, -35, 555,  5, -15, -70, 530,  -5, -10, -85, 520,  5, 15, -110, 520,  35, 20, -115, 520,  70, 15, -115, 520,  80, 20, -114, 520,
  114, -71, 0, 589,  90, -70, -5, 565,  70, -55, -35, 555,  35, -20, -40, 555,  0, 10, -45, 550,  -30, 20, -75, 525,  -30, 20, -85, 520,  -10, 30, -110, 520,  5, 45, -115, 520,  45, 35, -120, 520,  74, 49, -120, 520,
  109, -94, -40, 589,  80, -90, -45, 560,  45, -60, -75, 530,  0, -20, -75, 520,  -35, 25, -55, 520,  -45, 55, -75, 515,  -45, 60, -85, 510,  -40, 60, -90, 510,  -30, 60, -95, 505,  20, 55, -115, 500,  51, 66, -120, 497,
  86, -100, -74, 566,  75, -95, -80, 555,  35, -60, -110, 520,  -35, 0, -105, 490,  -70, 55, -80, 485,  -75, 90, -90, 475,  -75, 95, -110, 455,  -75, 90, -115, 440,  -75, 70, -115, 415,  -65, 70, -120, 390,  -57, 89, -120, 383,
  80, -100, -80, 560,  75, -95, -85, 555,  30, -45, -110, 520,  -60, 65, -90, 485,  -80, 95, -85, 475,  -80, 100, -110, 450,  -80, 100, -120, 430,  -80, 100, -120, 410,  -80, 95, -120, 395,  -80, 95, -120, 385,  -80, 100, -120, 366,
  80, -100, -80, 560,  74, -94, -86, 554,  29, -43, -109, 520,  -63, 77, -86, 486,  -80, 100, -86, 474,  -80, 100, -114, 440,  -80, 100, -120, 411,  -80, 100, -120, 394,  -80, 100, -120, 371,  -80, 100, -120, 366,  -80, 100, -120, 360,
]);

/** The posture for the fingertips at (x, y): out[0..2] the shoulder's lean (car axes, m), out[3] the depth (m). */
export function posture(x: number, y: number, out: Float64Array): void {
  let u = (x - X0) / DX;
  let v = (y - Y0) / DY;
  u = u < 0 ? 0 : u > COLS - 1 ? COLS - 1 : u;
  v = v < 0 ? 0 : v > ROWS - 1 ? ROWS - 1 : v;
  const i = Math.min(COLS - 2, Math.floor(u));
  const j = Math.min(ROWS - 2, Math.floor(v));
  const a = u - i;
  const b = v - j;
  const p = (j * COLS + i) * 4;
  const q = p + COLS * 4;
  for (let k = 0; k < 4; k++) {
    const t = TABLE[p + k] * (1 - a) + TABLE[p + 4 + k] * a;
    const w = TABLE[q + k] * (1 - a) + TABLE[q + 4 + k] * a;
    out[k] = (t * (1 - b) + w * b) / 1000;
  }
}
