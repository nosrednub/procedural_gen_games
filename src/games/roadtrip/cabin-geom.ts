// The cabin as a simple 3D box, seen through the child's eye: the one camera the
// painted interior and the 3D world share. Every big line of the painting (the
// windscreen, the dash, the pillars, the front window, the front seat and its
// headrest) is a point of this box projected the way car.ts projects the world,
// so the painting and the world agree and the car's lines run to the same
// vanishing points (straight ahead, (213, 319) in reference coordinates).
//
// Car coordinates as in car.ts: x forward, y up (0 is the road), z to the right.
// The box is fitted to the painted rear window (LAYOUT.rear, .sill, .divider),
// which is fixed: its front channel is the B-pillar's rear edge, its sill the
// beltline (rising a little toward the back, as on most cars), and the sides lean
// in toward the roof (tumblehome). Reference coordinates are 1344 × 756, y down.
import type { Pt } from './paint';

// ---- The camera (kept in step with car.ts: LOOK, the pitch, 100° across a 16:9 picture) ----
// The painting's eye: the child sitting back in the seat. The live camera (car.ts EYE) leans
// forward and toward the window from here so the arm can reach out of it; a lean is a move,
// not a turn, so every vanishing point and the far world still sit where this painting has
// them, and the painted cabin is not redrawn for it.
const EYE = [-0.72, 1.18, 0.36] as const;
/** The painting's eye (car coordinates), for placing what it shows in the car (view-warp.ts). */
export const PAINT_EYE = EYE;
const LOOK = (39 * Math.PI) / 180;
const PITCH = -0.105;
const TX = Math.tan((100 * Math.PI) / 360);
const TY = TX / (16 / 9);
const YAW = -Math.PI / 2 - LOOK;
const cy = Math.cos(-YAW);
const sy = Math.sin(-YAW);
const cp = Math.cos(-PITCH);
const sp = Math.sin(-PITCH);

/** A point in the car, on the painting (reference coordinates). */
export function pr(x: number, y: number, z: number): Pt {
  const dx = x - EYE[0];
  const dy = y - EYE[1];
  const dz = z - EYE[2];
  const ax = cy * dx + sy * dz;
  const az = -sy * dx + cy * dz;
  const by = cp * dy - sp * az;
  const bz = sp * dy + cp * az;
  const d = Math.max(1e-3, -bz);
  return [((ax / (d * TX) + 1) / 2) * 1344, ((1 - by / (d * TY)) / 2) * 756];
}

/** Where lines running along the car meet (the road's vanishing point). */
export const VP_AHEAD = pr(1000, EYE[1], EYE[2]);

// ---- The body ----
/** The beltline (the windows' sill) at a point along the car, on the glass. */
export const belt = (x: number) => 0.86 - (x - 0.115) * 0.071;
/** The side glass's z at a height: the sides lean in toward the roof. */
export const sideZ = (y: number) => 0.88 - (y - 0.86) * 0.127;
/** A point on the right side's glass plane. */
export const onSide = (x: number, y: number, inset = 0): Pt => pr(x, y, sideZ(y) - inset);
/**
 * The right side's window plane as one z: where the child's arm passes from in the car to out of it
 * (hand3d.ts). Taken a little above the beltline, where the arm crosses the wound-down glass's lip.
 */
export const WINDOW_Z = sideZ(0.94);

/** The B-pillar: its rear edge is the rear window's front channel; its trim stands in from the glass. */
export const B = { rear: 0.115, front: 0.27, trim: 0.1, top: 1.62 };
/** The A-pillar (windscreen pillar): from its foot by the dash up to the header, leaning back. */
export const A = { base: [1.16, 0.8] as const, top: [0.72, 1.62] as const, rearBase: 1.08, rearTop: 0.66 };
/** The windscreen's header (top edge) and its foot on the dash. */
export const WS = { headX: 0.76, headY: 1.63, footX: 1.12, footY: 0.86 };
/** The dash: its top from the glass back to its lip, its face below the lip. */
export const DASH = { topY: 0.86, lipX: 0.88 };
/** The bonnet, seen over the dash: from the foot of the windscreen out to its nose. */
export const BONNET = { rearX: 1.2, rearY: 0.845, noseX: 3.2, noseY: 0.8, halfW: 0.86 };
export const ROOF_Y = 1.66;

// ---- The front passenger's seat, right in front of the child (slid well back) ----
/** The seat back: z across (inboard → outboard), its top, and its rear face reclined back toward us. */
export const SEAT = { zi: 0.19, zo: 0.75, top: 0.865, x0: 0.15, recline: 0.33, depth: 0.13, r: 0.1 };
export const HEAD = { zi: 0.32, zo: 0.62, top: 1.06, bot: 0.9, x0: 0.1, depth: 0.13, r: 0.075 };
/** Seat back: u across (0 inboard .. 1 outboard), d metres down from its top, f metres in from its rear face. */
export function seatPt(u: number, d: number, f = 0): Pt {
  const y = SEAT.top - d;
  return pr(SEAT.x0 + d * SEAT.recline + f, y, SEAT.zi + (SEAT.zo - SEAT.zi) * u);
}
/** Headrest: u across (0 inboard .. 1 outboard), d metres down from its top. */
export function headPt(u: number, d: number, f = 0): Pt {
  return pr(HEAD.x0 + d * 0.06 + f, HEAD.top - d, HEAD.zi + (HEAD.zo - HEAD.zi) * u);
}

// ---- Outlines ----
/** The convex hull of some points (the silhouette of a rounded box). */
function hull(pts: Pt[]): Pt[] {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Pt[] = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  const up: Pt[] = [];
  for (const q of p.reverse()) {
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/** A rounded rectangle's outline, in (across metres, down metres), corners of radius rTop / rBot. */
function roundRect(w: number, h: number, rTop: number, rBot: number): [number, number][] {
  const out: [number, number][] = [];
  const arc = (cx: number, cyy: number, r: number, a0: number) => {
    for (let i = 0; i <= 6; i++) {
      const a = a0 + (i / 6) * (Math.PI / 2);
      out.push([cx + r * Math.cos(a), cyy + r * Math.sin(a)]);
    }
  };
  arc(rTop, rTop, rTop, Math.PI);
  arc(w - rTop, rTop, rTop, -Math.PI / 2);
  arc(w - rBot, h - rBot, rBot, 0);
  arc(rBot, h - rBot, rBot, Math.PI / 2);
  return out;
}

const round = (pts: Pt[]): Pt[] => pts.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);

/** The seat back's silhouette (its rear face and the top of its shoulders), running off the bottom of the picture. */
export const SEAT_OUTLINE: Pt[] = (() => {
  const w = SEAT.zo - SEAT.zi;
  const H = 0.95;
  const pts: Pt[] = [];
  for (const [a, d] of roundRect(w, H, SEAT.r, 0.01)) {
    const u = a / w;
    pts.push(seatPt(u, d));
    if (d < 0.2) pts.push(seatPt(u, d, SEAT.depth));
  }
  return round(hull(pts));
})();

/** The headrest's silhouette (its back and its top). */
export const HEAD_OUTLINE: Pt[] = (() => {
  const w = HEAD.zo - HEAD.zi;
  const h = HEAD.top - HEAD.bot;
  const pts: Pt[] = [];
  for (const [a, d] of roundRect(w, h, HEAD.r, 0.05)) {
    pts.push(headPt(a / w, d));
    if (d < h / 2) pts.push(headPt(a / w, d, HEAD.depth * 0.7));
  }
  return round(hull(pts));
})();

/** The windscreen's opening: the header, down the A-pillar, along the foot on the dash (running off the left). */
export const WINDSCREEN: Pt[] = round([
  pr(WS.headX, WS.headY, -0.55),
  pr(A.top[0], A.top[1], sideZ(A.top[1]) - 0.1),
  pr(A.base[0], A.base[1] + 0.06, sideZ(A.base[1]) - 0.08),
  pr(WS.footX, WS.footY, -0.55),
]);

/** The A-pillar's visible face: its windscreen edge (left) and its edge on the side glass (right). */
export const A_PILLAR: Pt[] = round([
  pr(A.top[0], A.top[1], sideZ(A.top[1]) - 0.1),
  pr(A.rearTop, A.top[1] + 0.01, sideZ(A.top[1])),
  onSide(A.rearBase, belt(A.rearBase)),
  pr(A.base[0], A.base[1] + 0.06, sideZ(A.base[1]) - 0.08),
]);

/** The front door's window opening (the B-pillar's trim and the seat cover most of it). */
export const FRONT_GLASS: Pt[] = round([
  pr(A.rearTop, A.top[1] + 0.01, sideZ(A.top[1])),
  onSide(B.front, B.top),
  onSide(B.front, belt(B.front)),
  onSide(A.rearBase, belt(A.rearBase)),
]);

/** The B-pillar trim's forward inner edge (the line where it hides the front window), top to the floor. */
export const B_EDGE: Pt[] = round([1.66, 1.5, 1.3, 1.1, 0.86, 0.6, 0.2].map((y) => pr(B.front, y, sideZ(Math.max(y, 0.86)) - B.trim)));
/** The crease where the B-pillar's inner face turns to face us. */
export const B_CREASE: Pt[] = round([1.64, 1.4, 1.1, 0.86].map((y) => pr(B.rear + 0.02, y, sideZ(y) - B.trim)));

/** The front seat back and its headrest, in the shapes the light needs. */
export const SEAT_BACK = SEAT_OUTLINE;
export const HEADREST = HEAD_OUTLINE;
