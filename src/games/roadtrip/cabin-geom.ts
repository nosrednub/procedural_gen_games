// The cabin as a simple 3D box, seen through the child's eye: the one camera the
// painted interior and the 3D world share. Every big line of the painting (the
// windscreen, the dash, the pillars, the front window, the seats, the rear door's
// trim) is a point of this box projected the way car.ts projects the world, so the
// painting and the world agree and the car's lines run to the same vanishing
// points (straight ahead, (213, 319), and straight across, (1368, 319), in
// reference coordinates).
//
// Car coordinates as in car.ts: x forward, y up (0 is the road), z to the right,
// metres. The car is the same on both sides: a part is given by its distance out
// from the middle, and `side` (+1 right, -1 left) says which one is meant. Where it is
// seen from is a View (below), so another seat is another View on the same car.
//
// The box is fitted to the painted rear window (LAYOUT.rear, .sill, .divider), which
// is fixed: its front channel is the B-pillar's rear edge, its sill the beltline
// (rising a little toward the back, as on most cars), and the sides lean in toward
// the roof (tumblehome). Reference coordinates are 1344 × 756, y down.
import type { Pt } from './paint';

// ---- The camera (kept in step with car.ts: its look, its pitch, 100° across a 16:9 picture) ----
/** Where the cabin is seen from: the eye (car coordinates), how far right of ahead it looks, how far up. */
export interface View {
  eye: readonly [number, number, number];
  look: number;
  pitch: number;
}
/** The live camera at rest (car.ts EYE): leaned a little forward and toward the window, so the arm can reach out of it. */
export const REST_VIEW: View = { eye: [-0.5, 1.18, 0.5], look: (39 * Math.PI) / 180, pitch: -0.105 };
/**
 * The painting's eye, for all that is ahead of the child: sat back in the seat. The live one leans
 * from here; a lean is a move, not a turn, so every vanishing point and the far world still sit where
 * this painting has them. The rear door is painted from the live eye instead (onDoor, below): it is
 * the surface the arm lies on and the one the 3D cabin carries on below the picture.
 */
export const PAINT_VIEW: View = { ...REST_VIEW, eye: [-0.72, 1.18, 0.36] };
/** The painting's eye (car coordinates), for placing what it shows in the car (view-warp.ts). */
export const PAINT_EYE = PAINT_VIEW.eye;
/**
 * How far the painted front half stands from its own coordinates as the live eye sees it (the lean
 * between the two eyes): what is built in 3D to carry it on (cabin-lower.ts) stands this much over.
 */
export const LEAN = [REST_VIEW.eye[0] - PAINT_EYE[0], 0, REST_VIEW.eye[2] - PAINT_EYE[2]] as const;

const TX = Math.tan((100 * Math.PI) / 360);
const TY = TX / (16 / 9);

/** From a point in the car to the painting (reference coordinates), as seen from a View. */
export function projector(v: View): (x: number, y: number, z: number) => Pt {
  const yaw = -Math.PI / 2 - v.look;
  const cy = Math.cos(-yaw);
  const sy = Math.sin(-yaw);
  const cp = Math.cos(-v.pitch);
  const sp = Math.sin(-v.pitch);
  const [ex, ey, ez] = v.eye;
  return (x, y, z) => {
    const dx = x - ex;
    const dy = y - ey;
    const dz = z - ez;
    const ax = cy * dx + sy * dz;
    const az = -sy * dx + cy * dz;
    const by = cp * dy - sp * az;
    const bz = sp * dy + cp * az;
    const d = Math.max(1e-3, -bz);
    return [((ax / (d * TX) + 1) / 2) * 1344, ((1 - by / (d * TY)) / 2) * 756];
  };
}

/** A point in the car, on the painting. */
export const pr = projector(PAINT_VIEW);

/** Where lines running along the car meet (the road's vanishing point), and where those straight across it do. */
export const VP_AHEAD = pr(1000, PAINT_EYE[1], PAINT_EYE[2]);
export const VP_ACROSS = pr(PAINT_EYE[0], PAINT_EYE[1], 1000);

// ---- The body ----
/** The beltline (the windows' sill) at a point along the car, on the glass. */
export const belt = (x: number) => 0.86 - (x - 0.115) * 0.071;
/** How far out from the car's middle the side glass is at a height: the sides lean in toward the roof, and stand upright below the belt. */
export const halfWidth = (y: number) => 0.88 - Math.max(0, y - 0.86) * 0.127;
/** The side glass's z at a height (the right side's, unless told the left). */
export const sideZ = (y: number, side: 1 | -1 = 1) => side * halfWidth(y);
/** A point on a side's glass plane, `inset` metres in from it. */
export const onSide = (x: number, y: number, inset = 0, side: 1 | -1 = 1): Pt => pr(x, y, side * (halfWidth(y) - inset));
/**
 * The right side's window plane as one z: where the child's arm passes from in the car to out of it
 * (hand3d.ts). Taken a little above the beltline, where the arm crosses the wound-down glass's lip.
 */
export const WINDOW_Z = sideZ(0.94);

/** The B-pillar: its rear edge is the rear window's front channel; the rear door's frame laps `frame` of it; its trim stands in from the glass. */
export const B = { rear: 0.115, frame: 0.16, front: 0.24, trim: 0.06, top: 1.62 };
/**
 * The A-pillar (windscreen pillar), raked with the glass: its foot by the dash (along, up, out from
 * the middle) and its head at the header; rearBase / rearTop its edge on the front door's glass.
 */
export const A = { base: [1.38, 0.9, 0.79] as const, top: [0.56, 1.655, 0.715] as const, rearBase: 1.25, rearTop: 0.47 };
/** The windscreen's header (top edge), just ahead of the front seats' heads, and its foot at the far edge of the dash. */
export const WS = { headX: 0.55, headY: 1.665, footX: 1.4, footY: 0.88 };
/** The dash: its top from the glass back to its lip, its face below the lip. */
export const DASH = { topY: 0.88, lipX: 0.92 };
/** The console between the front seats: half its width, its top, and its rear end (the dash is its other). */
export const CONSOLE = { half: 0.13, top: 0.58, back: 0.18 };
/** The bonnet, seen over the dash: from the foot of the windscreen out to its nose. */
export const BONNET = { rearX: 1.46, rearY: 0.885, noseX: 3.1, noseY: 0.835, halfW: 0.8 };
export const ROOF_Y = 1.7;

// ---- The front seats: the passenger's, right in front of the child (slid well back), and the driver's, its mirror ----
/** A seat back: z across (inboard → outboard), its top, and its rear face reclined back toward us. */
export const SEAT = { zi: 0.15, zo: 0.67, top: 0.865, x0: 0.15, recline: 0.33, depth: 0.13, r: 0.1 };
export const HEAD = { zi: 0.28, zo: 0.54, top: 1.05, bot: 0.915, x0: 0.1, depth: 0.12, r: 0.06 };
/** Where the child's dinosaur stands across the passenger seat's shoulder (z), and its size (reference px to its own centimetre). */
export const DINO = { z: 0.6, px: 6.2 };
/** Seat back: u across (0 inboard .. 1 outboard), d metres down from its top, f metres in from its rear face. */
export function seatPt(u: number, d: number, f = 0, side: 1 | -1 = 1): Pt {
  const y = SEAT.top - d;
  return pr(SEAT.x0 + d * SEAT.recline + f, y, side * (SEAT.zi + (SEAT.zo - SEAT.zi) * u));
}
/** Headrest: u across (0 inboard .. 1 outboard), d metres down from its top. */
export function headPt(u: number, d: number, f = 0, side: 1 | -1 = 1): Pt {
  return pr(HEAD.x0 + d * 0.06 + f, HEAD.top - d, side * (HEAD.zi + (HEAD.zo - HEAD.zi) * u));
}

// ---- The rear door, from the live eye (it is the arm's own window plane, WINDOW_Z) ----
const fromRest = projector(REST_VIEW);
/** The door's top (the painted sill, LAYOUT.sill, measured on the window plane from the live eye). */
export const doorBelt = (x: number) => 0.951 - (x - 0.094) * 0.0765;
/** A point on the rear door's inner face: along the car, up, and `inset` metres in from the window plane. */
export const onDoor = (x: number, y: number, inset = 0): Pt => fromRest(x, y, WINDOW_Z - inset);
/** The armrest: level, its top `top` up, standing `out` in from the door, `thick` deep, from its front end back. */
export const ARMREST = { top: 0.775, out: 0.085, thick: 0.075, front: 0.02, back: -0.62 };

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

const AZ = (p: readonly [number, number, number]) => pr(p[0], p[1], p[2]);
/** The windscreen's opening: the header, down the A-pillar, along the foot on the dash (running off the left). */
export const WINDSCREEN: Pt[] = round([pr(WS.headX, WS.headY, -0.55), AZ(A.top), AZ(A.base), pr(WS.footX, WS.footY, -0.55)]);

/** The A-pillar's visible face: its windscreen edge (left) and its edge on the side glass (right). */
export const A_PILLAR: Pt[] = round([AZ(A.top), onSide(A.rearTop, A.top[1]), onSide(A.rearBase, belt(A.rearBase)), AZ(A.base)]);

/** The front door's window opening (the B-pillar's trim covers its rear end). */
export const FRONT_GLASS: Pt[] = round([onSide(A.rearTop, A.top[1]), onSide(B.front - 0.02, A.top[1]), onSide(B.front - 0.02, belt(B.front)), onSide(A.rearBase, belt(A.rearBase))]);

/** The B-pillar trim, down three edges: its forward edge (where it hides the front window), its rear corner, and where the rear door's frame laps it. */
const downPillar = (x: number, inset: number): Pt[] => round([1.74, 1.6, 1.4, 1.2, 1.03, 0.86, 0.6, 0.2].map((y) => onSide(x, y, inset)));
export const B_EDGE: Pt[] = downPillar(B.front, B.trim);
export const B_CREASE: Pt[] = downPillar(B.frame, B.trim);
export const B_FRAME: Pt[] = downPillar(B.frame, 0.015);

/** The front seat back and its headrest, in the shapes the light needs. */
export const SEAT_BACK = SEAT_OUTLINE;
export const HEADREST = HEAD_OUTLINE;
