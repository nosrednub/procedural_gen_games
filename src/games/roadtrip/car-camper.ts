// The camper van: a boxy van with a snub nose, cream above the waist and its paint below, a fixed high top, a red
// canoe and a hatch on the roof, a spare wheel and a ladder behind, curtains at its back windows. Inside:
// birch boards on the doors and the dash, boarded cream roof, seats in a teal check, a mustard curtain tied
// back by the small window, a cactus and an enamel mug on the dash. Hardly any bonnet: the road runs up to the glass.
import type { CarPlan } from './cars';
import type { CarShape } from './car-body';
import { INSIDE, well } from './car-body';
import { sweep, wrapPath, roundSection, type FSt } from './car-shell';
import { PGeo, SK } from './traffic-geo';
import { plate, handles, exhaust, BODY, type Zone } from './traffic-veh';
import { CHROME, CREAM, surf, dome, rod, dye, dyeNum } from './car-parts';
import type { Painter, Pt } from './paint';
import { bands, line, poly, within, onFaceRect, onFaceOval, specks, smoothPts } from './cabin-kit';
import { pr, onDoor, doorBelt, seatPt, headPt, SEAT, DASH, HEAD, WS, ROOF_Y } from './cabin-geom';
import { SEAT_BACK, HEADREST } from './cabin-seat';
import { dashFace } from './cabin-front';

const RUB = 0x101011;
const HW = 0.98;
const WX: [number, number] = [1.56, -1.72];
const WR = 0.34;
const TOP = 1.71;

const st: FSt[] = [
  // Upright behind, square in plan.
  { x: -2.76, yb: 0.44, belt: 0.98, top: 1.62, hw: 0.86, hwt: 0.72, role: 'pillar', n: 1, rt: 0.04 },
  { x: -2.7, yb: 0.36, belt: 1.02, top: 1.69, hw: 0.95, hwt: 0.785, role: 'pillar', n: 1, rt: 0.06 },
  { x: -2.56, yb: 0.32, belt: 1.02, top: TOP, hw: HW, hwt: 0.8, role: 'cabin', n: 2 },
  { x: -1.7, yb: 0.32, belt: 1.02, top: TOP, hw: HW, hwt: 0.8, role: 'pillar', n: 1 },
  { x: -1.55, yb: 0.32, belt: 1.02, top: TOP, hw: HW, hwt: 0.8, role: 'open', n: 2 },
  { x: 0.04, yb: 0.32, belt: 1.02, top: TOP, hw: HW, hwt: 0.8, role: 'bpillar', n: 1 },
  { x: 0.2, yb: 0.32, belt: 1.02, top: TOP, hw: HW, hwt: 0.8, role: 'cabin', n: 2 },
  { x: 1.02, yb: 0.32, belt: 1.02, top: 1.69, hw: HW, hwt: 0.8, role: 'ws', n: 5 },
  { x: 1.52, yb: 0.32, belt: 1.0, top: 1.06, hw: 0.97, hwt: 0.84, soft: 0.5 },
  // The snub nose.
  { x: 1.8, yb: 0.34, belt: 0.95, top: 1.0, hw: 0.96, hwt: 0.8, soft: 1, n: 3 },
  { x: 2.04, yb: 0.36, belt: 0.88, top: 0.93, hw: 0.94, hwt: 0.76, soft: 1, n: 3 },
  { x: 2.17, yb: 0.4, belt: 0.78, top: 0.83, hw: 0.89, hwt: 0.72, soft: 1, n: 2 },
  { x: 2.22, yb: 0.45, belt: 0.7, top: 0.74, hw: 0.84, hwt: 0.7, soft: 1 },
];
/** The high top: a cream moulding over the whole of the back, upright behind and sloping up from the windscreen; u along it, v across. */
function high(u: number, v: number): [number, number, number] {
  const x = -2.72 + 3.8 * u;
  const h = 0.52 * Math.min(1, Math.max(0, (x + 2.72) / 0.3)) ** 0.42 * Math.min(1, Math.max(0, (1.08 - x) / 0.95)) ** 0.75;
  const w = 0.812 - 0.1 * Math.max(0, (-2.5 - x) / 0.22) ** 2;
  const c = Math.cos(v * Math.PI);
  return [x, 1.645 + h * Math.sin(v * Math.PI) ** 0.55, Math.sign(c) * Math.abs(c) ** 0.55 * w - 0.1 * w * c * (h / 0.52)];
}
/** The tin's cream (never the paint's own white, which stands for the paint). */
const TIN = 0xe6dfca;

function trim(g: PGeo, zone: Zone, luggage: boolean): void {
  surf(g, 40, 22, (u, v) => high(u ** 1.15, v), (u) => [-2.5 + 3.3 * u, 1.6, 0], TIN, SK.plain);
  for (const x of WX)
    for (const s of [1, -1] as const) {
      g.arch(x, WR, WR + 0.06, s * (HW + 0.042), s, 0.32, BODY);
      well(g, x, WR, WR + 0.05, s);
    }
  // A cream band round the nose between two round lamps, and slots for the air under it.
  for (const s of [1, -1] as const) {
    dome(g, [2.2, 0.68, s * 0.66], 0, 1, 0.135, 0.06, CHROME, SK.chrome, 20);
    dome(g, [2.222, 0.68, s * 0.66], 0, 1, 0.112, 0.06, 0xffffff, SK.head, 20);
    dome(g, [2.21, 0.86, s * 0.7], 0, 1, 0.042, 0.035, 0xffffff, SK.ind, 12);
    // Tall lamps at the back's corners.
    g.rbox(-2.79, -2.68, 0.66, 0.98, s * 0.78 - 0.055, s * 0.78 + 0.055, 0.025, RUB, SK.rubber, SK.tail, SK.rubber);
    // A chrome line at the waist where the two colours meet, a step under the doors.
    g.box(-2.62, 1.44, 1.012, 1.03, Math.min(s * (HW - 0.034), s * (HW - 0.004)), Math.max(s * (HW - 0.034), s * (HW - 0.004)), CHROME, SK.chrome);
    // A stripe along the side in the top's cream, and a thin one under it.
    g.box(-2.6, 1.62, 0.79, 0.86, Math.min(s * (HW - 0.01), s * (HW + 0.0095)), Math.max(s * (HW - 0.01), s * (HW + 0.0095)), TIN, SK.plain);
    g.box(-2.6, 1.62, 0.762, 0.774, Math.min(s * (HW - 0.01), s * (HW + 0.013)), Math.max(s * (HW - 0.01), s * (HW + 0.013)), TIN, SK.plain);
    // Big flat mirrors on their arms.
    rod(g, [[1.34, 1.06, s * 0.93], [1.4, 1.1, s * 1.12]], 0.012, RUB, SK.rubber);
    rod(g, [[1.24, 1.36, s * 0.86], [1.4, 1.32, s * 1.12]], 0.012, RUB, SK.rubber);
    g.rbox(1.375, 1.415, 1.08, 1.36, Math.min(s * 1.05, s * 1.2), Math.max(s * 1.05, s * 1.2), 0.03, RUB, SK.rubber);
    g.box(1.368, 1.376, 1.1, 1.34, Math.min(s * 1.065, s * 1.185), Math.max(s * 1.065, s * 1.185), 0xcfd6dc, SK.chrome);
  }
  g.rbox(2.205, 2.24, 0.62, 0.74, -0.46, 0.46, 0.02, TIN, SK.plain);
  for (let k = 0; k < 4; k++) g.rbox(2.236, 2.246, 0.638 + k * 0.026, 0.65 + k * 0.026, -0.4, 0.4, 0.004, RUB, SK.rubber);
  // Cream bumpers, square across, with a rubber lip.
  sweep(g, wrapPath(2.36, 1, 0.98, 0.14, 0.26), roundSection(0.1, 0.36, 0.52, 0.03), TIN, SK.plain);
  sweep(g, wrapPath(-2.88, -1, 0.98, 0.14, 0.3), roundSection(0.1, 0.36, 0.52, 0.03), TIN, SK.plain);
  sweep(g, wrapPath(2.37, 1, 0.985, 0.14, 0.26), roundSection(0.03, 0.425, 0.455, 0.01), RUB, SK.rubber);
  sweep(g, wrapPath(-2.89, -1, 0.985, 0.14, 0.3), roundSection(0.03, 0.425, 0.455, 0.01), RUB, SK.rubber);
  plate(g, 2.37, 0.5, 1, zone);
  plate(g, -2.79, 0.62, -1, zone);
  handles(g, [0.36, -1.45], 0.94, HW);
  exhaust(g, -2.82, -0.55);
  // The door's slide along the side of the back, on the child's side.
  g.rbox(-2.58, -1.62, 0.905, 0.925, HW - 0.01, HW + 0.012, 0.005, RUB, SK.rubber);
  // The window's rubbers; the wipers.
  g.box(-1.55, 0.04, 1.015, 1.03, 0.93, HW - 0.005, 0x111111, SK.rubber);
  g.box(0.0, 0.06, 1.02, 1.6, 0.88, 0.95, 0x111111, SK.rubber);
  g.box(1.45, 1.56, 0.99, 1.06, -0.88, 0.88, 0x161617, SK.rubber);
  for (const z of [-0.62, 0.08]) rod(g, [[1.5, 1.09, z], [1.42, 1.19, z + 0.5]], 0.009, 0x0e0e0f, SK.rubber);
  // Behind: a window with its rubber, the spare wheel in its cream cover, a ladder up to the roof.
  g.rbox(-2.775, -2.73, 1.1, 1.56, -0.62, 0.62, 0.05, RUB, SK.rubber);
  g.rbox(-2.782, -2.76, 1.13, 1.53, -0.59, 0.59, 0.04, 0x26323a, SK.glass);
  const sp: [number, number, number] = [-2.86, 0.92, -0.22];
  surf(g, 26, 10, (u, v) => {
    const [a, b] = [u * 6.2832, v * 6.2832];
    const r = 0.25 + 0.085 * Math.cos(b);
    return [sp[0] + 0.085 * Math.sin(b), sp[1] + Math.sin(a) * r, sp[2] + Math.cos(a) * r];
  }, (u) => [sp[0], sp[1] + Math.sin(u * 6.2832) * 0.25, sp[2] + Math.cos(u * 6.2832) * 0.25], 0x1a1a1c, SK.rubber);
  dome(g, [sp[0] - 0.055, sp[1], sp[2]], 0, -1, 0.262, 0.045, TIN, SK.plain, 26);
  dome(g, [sp[0] - 0.09, sp[1], sp[2]], 0, -1, 0.15, 0.022, 0xffffff, SK.paint, 22);
  for (const z of [0.42, 0.68]) rod(g, [[-2.83, 0.6, z], [-2.83, 1.66, z], [-2.7, 2.0, z * 0.86], [-2.5, 2.13, z * 0.8]], 0.014, CHROME, SK.chrome);
  for (let y = 0.7; y < 1.7; y += 0.23) rod(g, [[-2.83, y, 0.42], [-2.83, y, 0.68]], 0.012, CHROME, SK.chrome);
  // The hatch in the roof, tipped open a little.
  g.rbox(-2.05, -1.45, 2.17, 2.215, -0.28, 0.28, 0.02, 0xbfb8a4, SK.plain);
  // Two bars, and the canoe upside down across them, tied fore and aft.
  for (const x of [-1.05, 0.2]) {
    g.rbox(x - 0.03, x + 0.03, 2.235, 2.265, -0.72, 0.72, 0.01, 0x2a2a2c, SK.plain);
    for (const s of [1, -1]) rod(g, [[x, 2.25, s * 0.68], [x, 2.02, s * 0.755]], 0.016, 0x2a2a2c, SK.plain);
  }
  if (luggage) {
    const L = 1.92;
    const wide = (u: number) => 0.36 * Math.max(0, 1 - Math.abs(2 * u - 1) ** 2.6);
    const at = (u: number, v: number): [number, number, number] => {
      const a = v * Math.PI;
      const w = wide(u);
      const rise = 0.09 * Math.abs(2 * u - 1) ** 4;
      return [-0.42 + (2 * u - 1) * L, 2.275 - rise + Math.sin(a) ** 0.8 * (0.27 - 0.03 * Math.abs(2 * u - 1)) * Math.min(1, w / 0.1 + 0.25), 0.16 + Math.cos(a) * w];
    };
    surf(g, 34, 12, at, (u) => [-0.42 + (2 * u - 1) * L * 0.96, 2.28, 0.16], 0x9c2a1e, SK.plain);
    // Its keel and gunwales, pale ash.
    rod(g, Array.from({ length: 17 }, (_, i) => { const p = at(0.02 + (i / 16) * 0.96, 0.5); return [p[0], p[1] + 0.006, p[2]] as [number, number, number]; }), 0.012, 0xd8b684, SK.plain);
    for (const v of [0, 1]) rod(g, Array.from({ length: 17 }, (_, i) => at(0.02 + (i / 16) * 0.96, v)), 0.016, 0xd8b684, SK.plain);
    for (const x of [-1.05, 0.2]) {
      const u = (x + 0.42) / L / 2 + 0.5;
      rod(g, Array.from({ length: 13 }, (_, i) => { const p = at(u, i / 12); return [x, p[1] + 0.006, 0.16 + (p[2] - 0.16) * 1.015] as [number, number, number]; }), 0.011, 0x2b4a78, SK.plain);
    }
  }
}

const shape: CarShape = {
  st,
  flare: 0.03,
  upper: TIN,
  wheels: { x: WX, z: HW + 0.05 - 0.11, r: WR, w: 0.22, rim: CREAM, rimK: 0.62 },
  head: [2.28, 0.68, 0.66],
  tail: [-2.81, 0.82, 0.78],
  seams: [1.4, 0.12, -1.6, 1.62],
  shadow: [5.7, -0.28],
  inside: { ...INSIDE, seat: 0x3b7573, seatDark: 0x2c5957, door: 0xb98e58, roof: 0xd9d0b8, trim: 0x8a6a42, dash: 0xa67c4a, floor: 0x5a4632, plastic: 0x4a4540 },
  room: { back: -2.62, front: 1.44, roof: [-2.6, 0.95, 0.78], dash: 0.9, wall: 1.6 },
  cargo(g) {
    // A birch cupboard with a pan on it, and curtains gathered at the back windows.
    const K = SK.interior;
    g.rbox(-2.5, -1.75, 0.38, 1.0, -0.86, -0.35, 0.02, 0xc79c64, K);
    g.rbox(-2.52, -1.73, 1.0, 1.03, -0.88, -0.33, 0.01, 0xe8e0cc, K);
    g.rbox(-2.3, -2.02, 1.03, 1.13, -0.72, -0.46, 0.05, 0xb8352a, K);
    g.rbox(-2.5, -1.75, 0.38, 0.72, 0.1, 0.86, 0.05, 0x3b7573, K);
    for (const s of [1, -1]) for (const x of [-2.53, -1.83]) for (let i = 0; i < 4; i++) g.rbox(x + i * 0.035, x + 0.03 + i * 0.035, 1.03, 1.58, Math.min(s * 0.76, s * 0.79), Math.max(s * 0.76, s * 0.79), 0.013, i % 2 ? 0xc98f2e : 0xe0ab48, K);
  },
  trim,
  hub(g, out) {
    const z = out * 0.11;
    dome(g, [0, WR, z - out * 0.018], 2, out, 0.115, 0.05, CHROME, SK.chrome, 18);
  },
};

// ---- Inside ----
const birch = dye(['#5b3d22', '#946a3c', '#c79a62', '#e3bf8a', '#f6deb0'], 0.17, 0.66);
const boards = dye(['#6d4a29', '#a3753f', '#cb9f66', '#ecca94'], 0.09, 0.3, 0.09);
const cream = dye(['#857c66', '#bdb39a', '#ddd4ba', '#f0e9d4', '#fffaea'], 0.16, 0.7, 0.155);
const teal = dye(['#16302f', '#28524f', '#3c7370', '#56918c', '#9cc7bd'], 0.18, 0.62);
const WOOD = new Set(['dash', 'panel', 'glovebox', 'door', 'quarter', 'frontdoor', 'visor', 'gap']);
const CHECK = new Set(['seat', 'back', 'pocket', 'head', 'rest', 'pull']);
const PALE = new Set(['roof', 'header', 'pillar', 'cap', 'dashtop', 'lip', 'stitch', 'wheel', 'hood']);
/** (Over what the wagon has in black.) */
const dark = dye(['#857c66', '#cfc5aa', '#f3ecd6'], 0.1, 0.6, 0.095);

/** Wood grain along a board, `at(t, w)`: t along it, w across it from 0 to 1. */
function grain(P: Painter, at: (t: number, w: number) => Pt, seed: number, n = 5): void {
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    const w = 0.12 + (0.76 * (i + r() * 0.8)) / n;
    const [t0, t1] = [r() * 0.35, 0.65 + r() * 0.35];
    const run = Array.from({ length: 9 }, (_, k) => at(t0 + ((t1 - t0) * k) / 8, w + 0.05 * Math.sin(k * 0.8 + s)));
    line(P, run, i % 2 ? '#8a6032' : '#f3d9a8', 1.3, 0.42, true);
  }
}
const M = (z: number): number => (z - SEAT.zi) / (SEAT.zo - SEAT.zi);
const F = (z: number, d: number): Pt => seatPt(M(z), d);
/** The check: cream and rust lines both ways over the teal, darker where they pass between. */
function check(P: Painter, at: (u: number, v: number) => Pt, nu: number, nv: number): void {
  const strip = (a: Pt, b: Pt, c: Pt, d: Pt, color: string) => P.fill(poly(P, [a, b, c, d]), color);
  for (let i = 0; i < nu; i++) {
    const u = i / nu;
    strip(at(u, 0), at(u + 0.4 / nu, 0), at(u + 0.4 / nu, 1), at(u, 1), 'rgba(14,44,46,0.34)');
    strip(at(u + 0.62 / nu, 0), at(u + 0.7 / nu, 0), at(u + 0.7 / nu, 1), at(u + 0.62 / nu, 1), 'rgba(246,232,196,0.62)');
    strip(at(u + 0.17 / nu, 0), at(u + 0.23 / nu, 0), at(u + 0.23 / nu, 1), at(u + 0.17 / nu, 1), 'rgba(214,108,54,0.8)');
  }
  for (let j = 0; j < nv; j++) {
    const v = j / nv;
    strip(at(0, v), at(1, v), at(1, v + 0.4 / nv), at(0, v + 0.4 / nv), 'rgba(14,44,46,0.34)');
    strip(at(0, v + 0.62 / nv), at(1, v + 0.62 / nv), at(1, v + 0.7 / nv), at(0, v + 0.7 / nv), 'rgba(246,232,196,0.62)');
    strip(at(0, v + 0.17 / nv), at(1, v + 0.17 / nv), at(1, v + 0.23 / nv), at(0, v + 0.23 / nv), 'rgba(214,108,54,0.8)');
  }
}

const inside: CarPlan['inside'] = {
  tone(part, c) {
    if (WOOD.has(part)) return part === 'dash' || part === 'glovebox' ? boards(c) : birch(c);
    if (CHECK.has(part)) return teal(c);
    if (part === 'dashtop' || part === 'lip' || part === 'hood' || part === 'wheel') return dark(c);
    if (PALE.has(part)) return cream(c);
    return c;
  },
  // (Next to none of it: the nose is hardly past the glass.)
  bonnet: { noseX: 1.9, noseY: 0.84, halfW: 0.82 },
  own: {
    // The roof: narrow boards painted cream, running along the van.
    roof(P, draw) {
      draw();
      for (let z = -1.1; z < 0.9; z += 0.085) {
        const run = [-0.62, -0.5, -0.3, 0, WS.headX].map((x) => pr(x, ROOF_Y, z));
        line(P, run, '#6e6550', 2.6, 0.85);
        line(P, run.map(([x, y]) => [x + 2.6, y - 0.6] as Pt), '#fffcf0', 1.5, 0.7);
      }
    },
    // The dash: a cream mat on top, with a mug and a cactus; birch boards across its face.
    dashtop(P, draw) {
      draw();
      const T = DASH.topY + 0.003;
      // The enamel mug, white with a blue rim.
      const mug = (u: number, v: number) => pr(1.2, T + v, 0.02 + u);
      const h = onFaceOval(mug, 0.052, 0.045, 0.022, 0.024, 18);
      line(P, [...h, h[0]], '#1a1512', 6);
      line(P, [...h, h[0]], '#eef0ec', 3.2);
      const body = poly(P, [mug(-0.042, 0.088), mug(0.042, 0.088), mug(0.038, 0.004), mug(0.02, -0.002), mug(-0.02, -0.002), mug(-0.038, 0.004)]);
      bands(P, body, ...mug(-0.042, 0.04), ...mug(0.042, 0.04), ['#c9d0d0', '#f4f5f0', '#ffffff', '#dfe4e2'], [0, 0.2, 0.55, 0.85], 1);
      P.fill(poly(P, onFaceOval(mug, -0.004, 0.044, 0.018, 0.018, 14)), '#e07a3c');
      line(P, [mug(-0.043, 0.087), mug(0.043, 0.087)], '#2f5a8a', 3.6);
      P.stroke(body, '#1a1512', 1.7);
      // The cactus in its clay pot, one pink flower on top.
      const c = (u: number, v: number) => pr(1.17, T + v, 0.68 + u);
      const pot = poly(P, [c(-0.038, 0.05), c(0.038, 0.05), c(0.028, 0), c(-0.028, 0)]);
      bands(P, pot, ...c(-0.038, 0.03), ...c(0.038, 0.03), ['#a8522e', '#cf6f42', '#e59468'], [0, 0.35, 0.8], 1);
      P.stroke(pot, '#1a1512', 1.6);
      const rim = poly(P, onFaceRect(c, -0.043, 0.06, 0.043, 0.046, 0.004));
      P.fill(rim, '#dd8558');
      P.stroke(rim, '#1a1512', 1.5);
      const ball = poly(P, onFaceOval(c, 0, 0.092, 0.036, 0.038, 24));
      bands(P, ball, ...c(-0.036, 0.08), ...c(0.036, 0.1), ['#3f6b45', '#5b8f55', '#86b86c'], [0, 0.35, 0.75], 1);
      within(P, ball, () => {
        for (const u of [-0.024, -0.009, 0.009, 0.024]) line(P, [c(u * 0.5, 0.13), c(u, 0.092), c(u * 0.6, 0.056)], '#2c5236', 1.5, 0.8, true);
      });
      specks(P, ball, '#f2f0d0', 0.03, 7);
      P.stroke(ball, '#1a1512', 1.7);
      const bud = poly(P, onFaceOval(c, 0.004, 0.133, 0.013, 0.01, 12));
      P.fill(bud, '#ee7f9c');
      P.stroke(bud, '#1a1512', 1.3);
    },
    glovebox(P, draw) {
      draw();
      for (const y of [0.76, 0.68, 0.6, 0.52]) {
        for (const [z0, z1] of [[-0.8, -0.18], [0.18, 0.8]] as Pt[]) {
          line(P, [dashFace(z0, y), dashFace(z1, y)], '#5b3d22', 2, 0.8);
          line(P, [dashFace(z0, y - 0.004), dashFace(z1, y - 0.004)], '#f3d9a8', 1.2, 0.5);
          grain(P, (t, w) => dashFace(z0 + (z1 - z0) * t, y - 0.004 - w * 0.075), 31 + y * 100, 3);
        }
      }
    },
    // The doors: birch ply, three boards, a drawstring pocket's worth of grain.
    panel(P, draw) {
      draw();
      const top = (x: number) => doorBelt(x) - 0.05;
      for (let i = 0; i < 6; i++) {
        const [a, b] = [i * 0.075, (i + 1) * 0.075];
        grain(P, (t, w) => onDoor(0.08 - t * 0.68, top(0.08 - t * 0.68) - a - (b - a) * w), 11 + i * 17, 4);
        const run = [0.08, -0.15, -0.6].map((x) => onDoor(x, top(x) - b));
        line(P, run, '#5b3d22', 2.4, 0.85);
        line(P, run.map(([x, y]) => [x, y + 2.2] as Pt), '#f6deb0', 1.3, 0.6);
      }
    },
    stitch() {},
    speaker() {},
    visor(P, draw) {
      draw();
      for (let z = 0.13; z < 0.62; z += 0.055) line(P, [pr(WS.headX - 0.23, ROOF_Y - 0.02, z), pr(WS.headX - 0.05, ROOF_Y - 0.02, z)], '#7c5430', 1.6, 0.6);
    },
    back(P, draw) {
      draw();
      within(P, poly(P, SEAT_BACK), () => check(P, (u, v) => F(SEAT.zi + u * (SEAT.zo - SEAT.zi), 0.02 + v * 0.9), 4, 7));
    },
    head(P, draw) {
      draw();
      within(P, poly(P, HEADREST), () => check(P, (u, v) => headPt(u, v * (HEAD.top - HEAD.bot) * 1.15), 2, 1));
    },
    // The curtain by the small window: mustard, gathered on its wire, tied back at the middle.
    frame(P, draw) {
      draw();
      const top = P.bounds()[1] - 6;
      const left = smoothPts([[1160, top], [1163, 60], [1172, 200], [1200, 330], [1246, 398], [1240, 470], [1222, 580], [1212, 694]], 6);
      const right = smoothPts([[1420, top], [1412, 60], [1398, 200], [1362, 330], [1300, 398], [1336, 470], [1384, 580], [1410, 780]], 6);
      const shape = poly(P, [...left, ...right.slice().reverse()]);
      P.fill(poly(P, [...left.map(([x, y]) => [x - 7, y + 4] as Pt), ...right.slice().reverse()]), 'rgba(24,14,6,0.35)');
      P.fill(shape, '#d49a38');
      within(P, shape, () => {
        const n = 9;
        const fold = (k: number): Pt[] => left.map(([x, y], i) => [x + (right[i][0] - x) * k, y + (right[i][1] - y) * k] as Pt);
        for (let i = 0; i < n; i++) {
          const [a, b, c] = [fold((i + 0.02) / n), fold((i + 0.42) / n), fold((i + 0.78) / n)];
          P.fill(poly(P, [...a, ...b.slice().reverse()]), '#a86f22');
          P.fill(poly(P, [...c, ...fold((i + 1.02) / n).reverse()]), '#eebb5c');
          line(P, a, '#6b4212', 1.8, 0.85);
        }
        // White dots, small as they are far apart.
        for (let i = 0; i < left.length; i += 3) for (let k = 0; k < 6; k++) {
          const u = (k + (i % 2 ? 0.25 : 0.75)) / 6;
          const [x, y] = [left[i][0] + (right[i][0] - left[i][0]) * u, left[i][1] + (right[i][1] - left[i][1]) * u];
          P.fill(poly(P, [[x - 3, y], [x, y - 3.4], [x + 3, y], [x, y + 3.4]]), '#fbf0d4');
        }
      });
      P.stroke(shape, '#1a1512', 2.2);
      const tie = poly(P, [[1240, 386], [1304, 384], [1306, 408], [1242, 410]]);
      P.fill(tie, '#3c7370');
      line(P, [[1243, 390], [1302, 388]], '#9cc7bd', 1.8);
      P.stroke(tie, '#1a1512', 2);
    },
  },
  lower(part, c) {
    if (part === 'floor') return 0x6a4c30;
    if (part === 'seat' || part === 'rest' || part === 'pull') return c === 0x151212 ? c : dyeNum(teal, c);
    if (part === 'dash') return 0x8a6236;
    if (part === 'door') return c === 0x121011 ? c : c === 0x262123 || c === 0x1a1718 ? 0x5a3d22 : c === 0x4a4244 ? 0xc79a62 : 0xa87c48;
    if (part === 'pillar') return 0xa79d84;
    return c;
  },
};

export const car: CarPlan = { shape, inside };
