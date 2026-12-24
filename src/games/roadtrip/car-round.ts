// The little round car: an old small saloon, all curves. Outside: a narrow bonnet between standing wings, round
// lamps, a domed roof sloping away behind, cream-walled hubs, a small suitcase and a picnic basket strapped on a
// chrome rack. Inside: the dash and the doors' tops are the car's own painted metal, the seats oxblood
// with a cream yoke, sewn in flutes; the doors cream, with a winder for the window; a road map and a
// toy tin boat on the dash.
import type { CarPlan } from './cars';
import type { CarShape } from './car-body';
import { INSIDE } from './car-body';
import { sweep, wrapPath, roundSection, type FSt } from './car-shell';
import { PGeo, SK } from './traffic-geo';
import { plate, handles, exhaust, BODY, type Zone } from './traffic-veh';
import { CHROME, CREAM, surf, dome, rod, dye, painted, dyeNum, winder } from './car-parts';
import type { Pt } from './paint';
import { bands, line, poly, within, onFaceRect, onFaceOval, loft } from './cabin-kit';
import { pr, onDoor, doorBelt, seatPt, headPt, SEAT, DASH, HEAD } from './cabin-geom';
import { SEAT_BACK, HEADREST } from './cabin-seat';
import { dashFace, STACK, CLOCK, digit } from './cabin-front';

const RUB = 0x101011;
const HW = 0.98;
const FX = 1.8;
const RX = -1.5;
const WR = 0.31;
const ARCH = WR + 0.055;

const st: FSt[] = [
  // The tail, round in plan and falling away from the roof.
  { x: -2.4, yb: 0.4, belt: 0.74, top: 0.78, hw: 0.54, hwt: 0.4, soft: 1, n: 2 },
  { x: -2.35, yb: 0.37, belt: 0.79, top: 0.86, hw: 0.67, hwt: 0.44, soft: 1, n: 2 },
  { x: -2.22, yb: 0.35, belt: 0.86, top: 0.98, hw: 0.79, hwt: 0.48, soft: 1, n: 3 },
  { x: -2.05, yb: 0.33, belt: 0.95, top: 1.16, hw: 0.88, hwt: 0.56, soft: 0.75, role: 'rw', n: 4, dome: 0.02 },
  { x: -1.76, yb: 0.32, belt: 1.02, top: 1.54, hw: 0.955, hwt: 0.72, role: 'pillar', n: 2, dome: 0.05 },
  { x: -1.55, yb: 0.32, belt: 1.02, top: 1.71, hw: HW, hwt: 0.8, role: 'open', n: 2, dome: 0.06 },
  { x: -0.75, yb: 0.32, belt: 1.02, top: 1.71, hw: HW, hwt: 0.8, role: 'open', n: 2, dome: 0.15 },
  { x: 0.04, yb: 0.32, belt: 1.02, top: 1.71, hw: HW, hwt: 0.8, role: 'bpillar', n: 1, dome: 0.12 },
  { x: 0.2, yb: 0.32, belt: 1.02, top: 1.69, hw: 0.975, hwt: 0.79, role: 'cabin', n: 1, dome: 0.1 },
  { x: 0.64, yb: 0.32, belt: 1.02, top: 1.58, hw: 0.94, hwt: 0.74, role: 'ws', n: 6, dome: 0.04 },
  { x: 1.2, yb: 0.32, belt: 1.0, top: 1.08, hw: 0.86, hwt: 0.6, soft: 0.5 },
  // The bonnet: narrow, high and round, falling to an upright nose.
  { x: 1.6, yb: 0.33, belt: 0.95, top: 1.07, hw: 0.7, hwt: 0.38, soft: 1 },
  { x: 2.0, yb: 0.34, belt: 0.9, top: 1.02, hw: 0.56, hwt: 0.26, soft: 1, n: 3 },
  { x: 2.22, yb: 0.36, belt: 0.84, top: 0.95, hw: 0.47, hwt: 0.2, soft: 1, n: 3 },
  { x: 2.33, yb: 0.4, belt: 0.74, top: 0.83, hw: 0.4, hwt: 0.18, soft: 1 },
];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A wing standing round a wheel: its lip at the arch, rolling over the top and in to the body; drawn out behind (`tail`) into the running board or the door. */
function wing(g: PGeo, wx: number, s: 1 | -1, tail: number, back: 1 | -1, zIn: (x: number) => number): void {
  // Out from the arch, and across the car.
  const prof: [number, number][] = [[0, 0.9], [0.004, 0.965], [0.02, 0.99], [0.06, 1.0], [0.105, 0.98], [0.145, 0.935], [0.172, 0.87], [0.185, 0.79], [0.185, 0]];
  const at = (u: number, v: number): [number, number, number] => {
    const a = u * Math.PI;
    const k = v * (prof.length - 1);
    const i = Math.min(prof.length - 2, Math.floor(k));
    const f = k - i;
    const d = prof[i][0] + (prof[i + 1][0] - prof[i][0]) * f;
    const c = Math.cos(a);
    // (Lower and longer on the side it trails away to.)
    const t = smooth(-0.1, 0.95, c * back);
    const x = wx + c * (ARCH + d) + back * d * tail * t;
    const y = Math.max(0.3, WR + Math.sin(a) * (ARCH + d * (1 - 0.15 * t)));
    const z = i === prof.length - 2 ? prof[i][1] + (Math.min(prof[i][1], zIn(x)) - prof[i][1]) * f : prof[i][1] + (prof[i + 1][1] - prof[i][1]) * f;
    return [x, y, s * z];
  };
  surf(g, 22, 16, at, (u, v) => {
    const p = at(u, v);
    return [wx + Math.cos(u * Math.PI) * ARCH, WR + Math.sin(u * Math.PI) * ARCH - 0.05, p[2] * 0.7];
  }, BODY, SK.paint);
  // The dark behind the wheel.
  surf(g, 14, 1, (u, v) => [wx + Math.cos(u * Math.PI) * (ARCH + 0.02) * v, WR + Math.sin(u * Math.PI) * (ARCH + 0.02) * v, s * 0.7], () => [wx, WR, 0], 0x0a0a0b, SK.rubber);
}

function trim(g: PGeo, zone: Zone, luggage: boolean): void {
  // How far out the hull is at x, near the wings' height.
  const hullZ = (x: number) => {
    let i = 0;
    while (i < st.length - 2 && st[i + 1].x < x) i++;
    const f = Math.min(1, Math.max(0, (x - st[i].x) / (st[i + 1].x - st[i].x)));
    return st[i].hw + (st[i + 1].hw - st[i].hw) * f - 0.05;
  };
  for (const s of [1, -1] as const) {
    wing(g, FX, s, 2.2, -1, hullZ);
    wing(g, RX, s, 0.5, -1, hullZ);
    // The running board between them, ribbed rubber with a chrome edge.
    g.rbox(RX + 0.42, FX - 0.5, 0.27, 0.32, Math.min(s * 0.8, s * 0.985), Math.max(s * 0.8, s * 0.985), 0.02, RUB, SK.rubber);
    g.rbox(RX + 0.42, FX - 0.5, 0.285, 0.31, Math.min(s * 0.98, s * 0.996), Math.max(s * 0.98, s * 0.996), 0.007, CHROME, SK.chrome);
    // A lamp on the front of each wing: a painted bowl, a chrome ring, the lens.
    surf(g, 14, 8, (u, v) => {
      const a = u * Math.PI * 2;
      const r = 0.135 * Math.sqrt(Math.max(0, 1 - (1 - v) ** 2)) * (1 - 0.04 * v);
      return [1.88 + 0.33 * v, 0.76 + 0.02 * (1 - v) + Math.sin(a) * r, s * 0.7 + Math.cos(a) * r];
    }, (_, v) => [1.88 + 0.33 * v, 0.76, s * 0.7], BODY, SK.paint);
    dome(g, [2.205, 0.76, s * 0.7], 0, 1, 0.137, 0.03, CHROME, SK.chrome, 18);
    dome(g, [2.218, 0.76, s * 0.7], 0, 1, 0.114, 0.035, 0xffffff, SK.head, 18);
    dome(g, [2.27, 0.585, s * 0.78], 0, 1, 0.035, 0.03, 0xffffff, SK.ind, 10);
    // Round tail lamps on the back of the rear wings.
    dome(g, [-2.19, 0.7, s * 0.82], 0, -1, 0.07, 0.035, CHROME, SK.chrome, 14, 0.09);
    dome(g, [-2.203, 0.7, s * 0.82], 0, -1, 0.055, 0.04, 0xffffff, SK.tail, 14, 0.075);
    // Chrome along the side, from the bonnet back under the window.
    g.rbox(-1.62, 1.1, 0.9, 0.918, Math.min(s * 0.95, s * (HW + 0.012)), Math.max(s * 0.95, s * (HW + 0.012)), 0.006, CHROME, SK.chrome);
    // Little round mirrors out on stalks.
    rod(g, [[1.0, 1.02, s * 0.9], [1.05, 1.13, s * 1.04]], 0.008, CHROME, SK.chrome);
    dome(g, [1.05, 1.15, s * 1.07], 0, 1, 0.075, 0.05, CHROME, SK.chrome, 14);
    dome(g, [1.05, 1.15, s * 1.07], 0, -1, 0.068, 0.006, 0xcfd6dc, SK.chrome, 14);
  }
  // The grille: an upright oval of chrome bars in a chrome ring; a strip down the bonnet to it.
  dome(g, [2.27, 0.63, 0], 0, 1, 0.25, 0.085, CHROME, SK.chrome, 24, 0.215);
  dome(g, [2.29, 0.63, 0], 0, 1, 0.222, 0.08, 0x1a1c1e, SK.rubber, 24, 0.187);
  for (let k = -3; k <= 3; k++) {
    const z = k * 0.057;
    const h = 0.185 * Math.sqrt(1 - (z / 0.222) ** 2);
    g.rbox(2.3, 2.385 - 0.4 * z * z, 0.63 - h, 0.63 + h, z - 0.009, z + 0.009, 0.006, CHROME, SK.chrome);
  }
  rod(g, [[1.24, 1.115, 0], [1.6, 1.098, 0], [2.0, 1.044, 0], [2.2, 0.975, 0], [2.31, 0.87, 0]], 0.011, CHROME, SK.chrome);
  // Slim chrome bumpers on irons, with upright guards.
  sweep(g, wrapPath(2.52, 1, 0.9, 0.26, 0.1), roundSection(0.045, 0.37, 0.47, 0.02), CHROME, SK.chrome);
  sweep(g, wrapPath(-2.55, -1, 0.88, 0.26, 0.1), roundSection(0.045, 0.38, 0.48, 0.02), CHROME, SK.chrome);
  for (const s of [1, -1]) {
    g.rbox(2.49, 2.56, 0.34, 0.54, s * 0.32 - 0.025, s * 0.32 + 0.025, 0.02, CHROME, SK.chrome);
    g.rbox(-2.59, -2.52, 0.35, 0.55, s * 0.32 - 0.025, s * 0.32 + 0.025, 0.02, CHROME, SK.chrome);
    g.box(2.2, 2.5, 0.39, 0.43, s * 0.3 - 0.02, s * 0.3 + 0.02, RUB, SK.rubber);
    g.box(-2.52, -2.2, 0.4, 0.44, s * 0.3 - 0.02, s * 0.3 + 0.02, RUB, SK.rubber);
  }
  plate(g, 2.56, 0.42, 1, zone);
  plate(g, -2.45, 0.63, -1, zone);
  g.rbox(-2.4, -2.33, 0.78, 0.82, -0.07, 0.07, 0.015, CHROME, SK.chrome); // the boot's handle
  handles(g, [0.88, -0.02], 0.97, HW - 0.012);
  exhaust(g, -2.45, -0.42);
  // The windows' rubbers, the wipers.
  g.box(-1.55, 0.04, 1.015, 1.03, 0.93, HW - 0.005, 0x111111, SK.rubber);
  g.box(0.0, 0.06, 1.02, 1.6, 0.88, 0.95, 0x111111, SK.rubber);
  for (const z of [-0.36, 0.1]) rod(g, [[1.17, 1.13, z], [1.06, 1.245, z + 0.34]], 0.008, 0x0e0e0f, SK.rubber);
  // The rack: chrome rods on short feet, the suitcase and the basket strapped on it.
  const R = 1.95;
  for (const z of [-0.5, -0.17, 0.17, 0.5]) rod(g, [[-1.3, R, z], [0.05, R, z]], 0.013, CHROME, SK.chrome);
  for (const x of [-1.25, -0.62, 0]) {
    rod(g, [[x, 1.7, -0.7], [x, R - 0.02, -0.6], [x, R - 0.02, 0.6], [x, 1.7, 0.7]], 0.013, CHROME, SK.chrome);
  }
  if (luggage) {
    g.rbox(-1.22, -0.56, R + 0.012, R + 0.26, -0.46, 0.42, 0.05, 0x9c5a30, SK.plain); // suitcase
    for (const z of [-0.462, 0.422]) for (const y of [0.03, 0.225]) for (const x of [-1.2, -0.62]) g.rbox(x, x + 0.06, R + y, R + y + 0.03, z - 0.006, z + 0.006, 0.005, 0xc9a24a, SK.plain);
    for (const x of [-1.08, -0.7]) {
      g.box(x - 0.022, x + 0.022, R, R + 0.272, -0.472, 0.432, 0x5a3018, SK.plain);
      g.box(x - 0.03, x + 0.03, R + 0.16, R + 0.21, 0.425, 0.44, 0xd8c070, SK.chrome);
    }
    // The basket: woven bands, its lid with the cloth's corner hanging out.
    for (let i = 0; i < 5; i++) g.rbox(-0.42, 0.02, R + 0.012 + i * 0.042, R + 0.056 + i * 0.042, -0.34, 0.3, 0.02, i % 2 ? 0xb98a4a : 0xcda263, SK.plain);
    g.rbox(-0.44, 0.04, R + 0.222, R + 0.25, -0.36, 0.32, 0.012, 0xa87838, SK.plain);
    g.box(-0.3, -0.1, R + 0.1, R + 0.226, 0.318, 0.33, 0xc8433a, SK.plain);
    for (const y of [0.115, 0.155, 0.195]) g.box(-0.3, -0.1, R + y, R + y + 0.016, 0.32, 0.332, 0xf4ecdc, SK.plain);
    rod(g, [[-0.2, R + 0.24, -0.3], [-0.2, R + 0.34, -0.16], [-0.2, R + 0.34, 0.12], [-0.2, R + 0.24, 0.26]], 0.012, 0xa87838, SK.plain);
  }
}

const RED = { seat: 0x8a2f2a, dark: 0x6b2225 };
const shape: CarShape = {
  st,
  flare: 0,
  upper: BODY,
  wheels: { x: [FX, RX], z: 0.985 - 0.09, r: WR, w: 0.17, rim: CREAM, rimK: 0.7 },
  head: [2.26, 0.76, 0.7],
  tail: [-2.25, 0.7, 0.82],
  seams: [1.12, 0.12, 99, 1.3],
  shadow: [5.1, -0.02],
  inside: { ...INSIDE, seat: RED.seat, seatDark: RED.dark, door: 0xcbbf9f, roof: 0xd6ccb2, trim: 0x6a6252, dash: 0x8d8674, floor: 0x3d2422, plastic: 0xb8ae96 },
  room: { back: -1.72, front: 0.5, roof: [-1.5, 0.45, 0.77], dash: 0.72, wall: 1.1 },
  cargo(g) {
    // A striped blanket and a ball on the shelf behind the back seat.
    for (let i = 0; i < 5; i++) g.rbox(-1.72, -1.46, 0.9, 1.06, -0.55 + i * 0.13, -0.42 + i * 0.13, 0.05, i % 2 ? 0xe4d8b8 : 0x3f6f78, SK.interior);
    g.rbox(-1.7, -1.5, 0.92, 1.12, 0.4, 0.6, 0.1, 0xd05a3a, SK.interior);
  },
  trim,
  hub(g, out) {
    // A cream wall to the tyre, a painted wheel, a chrome cap.
    const z = out * 0.086;
    surf(g, 24, 1, (u, v) => [Math.cos(u * 6.2832) * (0.215 + 0.052 * v), WR + Math.sin(u * 6.2832) * (0.215 + 0.052 * v), z + out * 0.004], () => [0, WR, 0], 0xe6dec8, SK.plain);
    dome(g, [0, WR, z - out * 0.018], 2, out, 0.125, 0.05, CHROME, SK.chrome, 20);
  },
};

// ---- Inside ----
const ivory = dye(['#7d7258', '#b5a887', '#dccfae', '#f2e8cc', '#fff9e8'], 0.16, 0.7, 0.155);
const oxblood = dye(['#3d1517', '#692324', '#943833', '#b85a4b', '#e0957c'], 0.18, 0.62);
const pearl = dye(['#6f664f', '#d6caa8', '#fff6df'], 0.1, 0.6, 0.09);
const PLAIN = new Set(['things', 'posts', 'belt', 'frame', 'handle', 'console', 'bonnet', '']);
const METAL = new Set(['dash', 'dashtop', 'lip', 'hood', 'cap', 'glovebox']);
const RED_PARTS = new Set(['seat', 'back', 'pocket', 'head', 'rest', 'pull']);

const M = (z: number): number => (z - SEAT.zi) / (SEAT.zo - SEAT.zi);
/** On the seat's back: across (z), down (d), toward us (f). */
const F = (z: number, d: number, f = 0): Pt => seatPt(M(z), d, -f);

const inside: CarPlan['inside'] = {
  tone(part, c, paint) {
    if (PLAIN.has(part)) return c;
    if (METAL.has(part)) return painted(paint, part === 'cap' ? 0.24 : 0.12, part === 'cap' ? 0.72 : 0.5)(c);
    if (RED_PARTS.has(part)) return oxblood(c);
    if (part === 'wheel') return pearl(c);
    return ivory(c);
  },
  bonnet: { noseX: 2.3, noseY: 0.93, halfW: 0.62 },
  own: {
    switch() {},
    speaker(P) {
      winder(P, ['#fffaf0', '#e8dcc0', '#b3a37f']);
    },
    // The bonnet's chrome strip.
    bonnet(P, draw) {
      draw();
      const run = [1.5, 1.8, 2.1, 2.28].map((x) => pr(x, 0.885 + 0.045 * ((x - 1.46) / 0.84) ** 1.4 + 0.022, 0));
      line(P, run, '#1a1512', 4);
      line(P, run, '#e6e4de', 2.2);
    },
    // Metal, not padding: the paint runs over the top, bright where the sky lies on it; a map and a toy boat.
    dashtop(P, draw) {
      draw();
      const T = DASH.topY + 0.002;
      // The road map, folded, a little open.
      const m = (u: number, v: number, h = 0) => pr(1.12 + v * 0.17, T + h, 0.43 + u * 0.3 + v * 0.05);
      for (let i = 0; i < 4; i++) {
        const [h0, h1] = i % 2 ? [0.028, 0.004] : [0.004, 0.028];
        const leaf = poly(P, [m(i / 4, 0, h0), m((i + 1) / 4, 0, h1), m((i + 1) / 4, 1, h1), m(i / 4, 1, h0)]);
        P.fill(leaf, i % 2 ? '#d8cfae' : '#f3ecd2');
        within(P, leaf, () => {
          line(P, [m(0, 0.3, 0.015), m(0.4, 0.55, 0.015), m(1, 0.4, 0.015)], '#c8503a', 2);
          line(P, [m(0.1, 0.9, 0.015), m(0.6, 0.7, 0.015), m(1, 0.85, 0.015)], '#5a8fa6', 2);
        });
        P.stroke(leaf, '#1a1512', 1.3);
      }
      // The tin boat, sailing along the glass.
      const b = (u: number, v: number) => pr(1.26, T + v, 0.06 + u);
      const hull = poly(P, [b(-0.075, 0.034), b(0.085, 0.038), b(0.055, 0), b(-0.055, 0)]);
      bands(P, hull, ...b(0, 0.036), ...b(0, 0), ['#d8543c', '#a8382c'], [0, 0.5], 1);
      line(P, [b(-0.072, 0.029), b(0.08, 0.032)], '#f6eed8', 2);
      P.stroke(hull, '#1a1512', 1.6);
      line(P, [b(0, 0.035), b(0, 0.15)], '#1a1512', 3);
      const sail = poly(P, [b(0.006, 0.145), b(0.07, 0.05), b(0.006, 0.05)]);
      P.fill(sail, '#fbf5e4');
      P.stroke(sail, '#1a1512', 1.4);
      const jib = poly(P, [b(-0.006, 0.13), b(-0.055, 0.05), b(-0.006, 0.05)]);
      P.fill(jib, '#7fb0bd');
      P.stroke(jib, '#1a1512', 1.4);
    },
    // A cream panel let into the painted metal: a round loudspeaker behind chrome bars, the clock, three pearl knobs.
    stack(P) {
      const panel = poly(P, onFaceRect(dashFace, -0.165, 0.848, 0.165, 0.5, 0.05));
      bands(P, panel, ...dashFace(0, 0.848), ...dashFace(0, 0.5), ['#f4ebd0', '#e0d4b2', '#c2b48e', '#988b69'], [0, 0.25, 0.6, 0.85], 2);
      P.stroke(panel, '#1a1512', 4.5);
      P.stroke(panel, '#e2dfd8', 2.2);
      const net = poly(P, onFaceRect(dashFace, -0.13, 0.836, 0.13, 0.785, 0.024));
      P.fill(net, '#2b2520');
      within(P, net, () => {
        for (let z = -0.12; z <= 0.121; z += 0.02) {
          line(P, [dashFace(z, 0.84), dashFace(z, 0.78)], '#6e6a64', 4);
          line(P, [dashFace(z - 0.002, 0.84), dashFace(z - 0.002, 0.78)], '#f0ede6', 1.8);
        }
      });
      P.stroke(net, '#1a1512', 1.8);
      const [c0, c1, y0, y1] = STACK.lcd;
      const face = poly(P, onFaceRect(dashFace, c0, y1, c1, y0, 0.012));
      P.fill(face, '#141210');
      for (const z of CLOCK) digit(P, z, '#e8b060');
      P.stroke(face, '#1a1512', 4);
      P.stroke(face, '#e6e4de', 2);
      const strip = poly(P, onFaceRect(dashFace, -0.13, y1, 0.025, y0, 0.012));
      P.fill(strip, '#f8f2de');
      for (let i = 0; i < 9; i++) line(P, [dashFace(-0.12 + i * 0.0168, 0.768), dashFace(-0.12 + i * 0.0168, i % 2 ? 0.757 : 0.75)], '#5a4e3c', 1.2);
      line(P, [dashFace(-0.07, 0.772), dashFace(-0.07, 0.739)], '#c83c2c', 2.2);
      P.stroke(strip, '#1a1512', 1.8);
      for (const z of STACK.dials) {
        const ring = poly(P, onFaceOval(dashFace, z, STACK.dialY, 0.026, 0.026));
        bands(P, ring, ...dashFace(z, STACK.dialY + 0.026), ...dashFace(z, STACK.dialY - 0.026), ['#fbf9f4', '#a8a49c', '#6e6a64'], [0, 0.4, 0.75], 1);
        P.stroke(ring, '#1a1512', 1.6);
        const knob = poly(P, onFaceOval(dashFace, z, STACK.dialY + 0.002, 0.017, 0.017));
        bands(P, knob, ...dashFace(z, STACK.dialY + 0.019), ...dashFace(z, STACK.dialY - 0.015), ['#fffaee', '#e6dabc', '#b4a582'], [0, 0.4, 0.75], 1);
        P.stroke(knob, '#1a1512', 1.4);
      }
    },
    // A chrome bead under the painted lip.
    lip(P, draw) {
      draw();
      const a = dashFace(-0.8, DASH.topY - 0.036);
      const b = dashFace(0.8, DASH.topY - 0.036);
      line(P, [a, b], '#1a1512', 5);
      line(P, [a, b], '#dedbd4', 2.6);
    },
    // The doors' cream panels are sewn in flutes; the metal cap over them ends in a chrome bead.
    panel(P, draw) {
      draw();
      for (let x = 0.07; x > -0.62; x -= 0.036) {
        const run = [onDoor(x, doorBelt(x) - 0.075), onDoor(x, 0.3)];
        line(P, run, '#6f6448', 1.8, 0.75);
        line(P, run.map(([a, b]) => [a - 2.6, b] as Pt), '#fff6dc', 1.5, 0.5);
      }
    },
    cap(P, draw) {
      draw();
      const run = [0.1, -0.1, -0.3, -0.6].map((x) => onDoor(x, doorBelt(x) - 0.046, 0.024));
      line(P, run, '#1a1512', 5);
      line(P, run, '#e2dfd8', 2.6);
    },
    stitch() {},
    // The seat: oxblood, in flutes, under a cream yoke with a piped edge.
    back(P, draw) {
      draw();
      within(P, poly(P, SEAT_BACK), () => {
        for (let z = SEAT.zi + 0.095; z < SEAT.zo - 0.07; z += 0.037) {
          line(P, [F(z, 0.085), F(z, 0.9)], '#3a1214', 2.2, 0.85);
          line(P, [F(z + 0.006, 0.085), F(z + 0.006, 0.9)], '#d0705c', 1.4, 0.55);
        }
        const row = (d: number, f = 0): Pt[] => Array.from({ length: 9 }, (_, i) => F(SEAT.zi - 0.05 + (i / 8) * (SEAT.zo - SEAT.zi + 0.1), d, f));
        loft(P, row(0, -SEAT.depth), row(0.026), ['#d8cba8', '#f3e9cc', '#dccfab'], [0, 0.35, 0.8], 2);
        loft(P, row(0.026), row(0.088), ['#e6dab8', '#cfc19b', '#b3a47e'], [0, 0.4, 0.8], 2);
        line(P, row(0.09), '#2c0f10', 3.6, 0.95);
        line(P, row(0.0875), '#f8efd6', 1.5, 0.9);
      });
    },
    head(P, draw) {
      draw();
      within(P, poly(P, HEADREST), () => {
        const h = HEAD.top - HEAD.bot;
        for (let u = 0.2; u < 0.9; u += 0.1) {
          line(P, [headPt(u, 0.034), headPt(u, h - 0.02)], '#3a1214', 2, 0.8);
          line(P, [headPt(u + 0.016, 0.034), headPt(u + 0.016, h - 0.02)], '#d0705c', 1.3, 0.5);
        }
      });
    },
  },
  lower(part, c) {
    if (part === 'switch' || (part === 'pull' && c !== 0x151212)) return -1;
    if (part === 'floor') return 0x3a2323;
    if (part === 'seat' || part === 'rest') return dyeNum(oxblood, c);
    if (part === 'door') return c === 0x121011 ? c : c === 0x262123 || c === 0x1a1718 ? 0x5c5340 : c === 0x4a4244 ? 0x8d8266 : 0xb0a382;
    if (part === 'pillar') return 0xa89c7e;
    return c;
  },
};
export const car: CarPlan = { shape, inside };
