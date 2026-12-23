// The painted cabin: one car, seen in true perspective. The windscreen and the front door's window
// read as the same car as the big side window; every line runs to its vanishing point; the painting
// meets the 3D cabin built below it. (Most of it is the cabin's own geometry, read directly.)
import { test, expect, start, frames, isTouchProject } from './helpers';
import * as G from '../src/games/roadtrip/cabin-geom';
import { LAYOUT } from '../src/games/roadtrip/interior';
import { TABLET_BOX } from '../src/games/roadtrip/cabin-light';
import { TABLET_SCREEN } from '../src/games/roadtrip/cabin-seat';

type Pt = [number, number];
/** How far a vanishing point lies off the line through two painted points (reference px). */
const off = ([ax, ay]: Pt, [bx, by]: Pt, [vx, vy]: Pt) => Math.abs((bx - ax) * (vy - ay) - (by - ay) * (vx - ax)) / Math.hypot(bx - ax, by - ay);

test.beforeEach(({}, info) => {
  test.skip(isTouchProject(info), 'the same picture on every screen');
});

test('the side window stays where the arm reaches through it', () => {
  expect(LAYOUT.rear).toEqual([[548, 80], [566, 40], [600, 12], [634, 0], [1086, 0], [1172, 684], [604, 500]]);
  expect(LAYOUT.sill).toEqual([[604, 500], [1344, 742]]);
  expect(LAYOUT.glass).toEqual([[605, 486], [1170, 675]]);
  expect(G.WINDOW_Z).toBeCloseTo(0.86984, 4);
});

test('lines along the car meet straight ahead, lines across it straight across', () => {
  // Across: the windscreen's header and foot, the dash's lip, the seat's shoulders.
  const across: [string, Pt, Pt][] = [
    ['header', LAYOUT.windscreen[0], G.pr(G.WS.headX, G.WS.headY, 0.7)],
    ['foot', LAYOUT.windscreen[3], G.pr(G.WS.footX, G.WS.footY, 0.7)],
    ['dash', G.pr(G.DASH.lipX, G.DASH.topY, -0.3), G.pr(G.DASH.lipX, G.DASH.topY, 0.8)],
    ['seat', G.seatPt(0, 0), G.seatPt(1, 0)],
    ['headrest', G.headPt(0, 0), G.headPt(1, 0)],
  ];
  for (const [n, a, b] of across) expect(off(a, b, G.VP_ACROSS), n).toBeLessThan(0.6);
  // Along: the lining, the console, the rear door's armrest (which ran 200 px wide of it).
  const { top, out, front } = G.ARMREST;
  const along: [string, Pt, Pt][] = [
    ['lining', G.pr(0, G.ROOF_Y, 0.6), G.pr(0.5, G.ROOF_Y, 0.6)],
    ['console', G.pr(0.4, G.CONSOLE.top, G.CONSOLE.half), G.pr(0.9, G.CONSOLE.top, G.CONSOLE.half)],
    ['armrest, by the door', G.onDoor(front, top), G.onDoor(-0.3, top)],
    ['armrest, its near edge', G.onDoor(front, top, out), G.onDoor(-0.2, top, out)],
  ];
  for (const [n, a, b] of along) expect(off(a, b, G.VP_AHEAD), n).toBeLessThan(0.6);
  // The door's top is the painted sill, seen from the live eye.
  const [S0, S1] = LAYOUT.sill;
  for (const x of [0.09, -0.2, -0.45]) expect(off(S0, S1, G.onDoor(x, G.doorBelt(x))), `the sill at ${x} m`).toBeLessThan(3);
});

test('the windscreen and the front window are as large as the side window makes you expect', () => {
  const [head, top, foot] = LAYOUT.windscreen;
  // The header leaves the picture at its top left corner; the pillar is a tall one, leaning back with the glass.
  const atLeft = head[1] + ((0 - head[0]) * (top[1] - head[1])) / (top[0] - head[0]);
  expect(atLeft).toBeLessThan(5);
  expect(foot[1] - top[1], "the glass's height at the pillar").toBeGreaterThan(300);
  expect(top[0], 'the pillar leans back: its head nearer us than its foot').toBeGreaterThan(foot[0] + 15);
  // The front door's window: open between the two pillars, not a sliver.
  const x = (line: Pt[], y: number) => {
    const i = Math.max(1, line.findIndex(([, py]) => py >= y));
    const [a, b] = [line[i - 1], line[i]];
    return a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]);
  };
  const [, a1, a2] = G.A_PILLAR;
  const open = x(G.B_EDGE, 400) - x([a1, a2], 400);
  expect(open, 'the front window across, at the mirror').toBeGreaterThan(80);
  // Pillars of a believable width (the one between the doors, trim and frame together).
  const b = x(G.B_FRAME, 300) - x(G.B_EDGE, 300);
  expect(b).toBeGreaterThan(25);
  expect(b).toBeLessThan(60);
});

test('the car is the same on both sides, and a view is only where it is seen from', () => {
  for (const y of [0.5, 0.9, 1.3, 1.6]) expect(G.sideZ(y, -1)).toBe(-G.sideZ(y, 1));
  // Seen from the left rear seat, looking as far left of ahead, the left half is the right half mirrored.
  const [ex, ey, ez] = G.PAINT_VIEW.eye;
  const left = G.projector({ eye: [ex, ey, -ez], look: -G.PAINT_VIEW.look, pitch: G.PAINT_VIEW.pitch });
  for (const [px, py, pz] of [[0.55, 1.66, 0.7], [0.2, 0.9, 0.5], [1.4, 0.88, 0.2]] as const) {
    const [rx, ry] = G.pr(px, py, pz);
    const [lx, ly] = left(px, py, -pz);
    expect(lx).toBeCloseTo(1344 - rx, 3);
    expect(ly).toBeCloseTo(ry, 3);
  }
  // The 3D cabin below stands LEAN over from the painted one: from the live eye the two fall on the same spot.
  const live = G.projector(G.REST_VIEW);
  const p = live(0.4 + G.LEAN[0], 0.6, 0.3 + G.LEAN[2]);
  const q = G.pr(0.4, 0.6, 0.3);
  expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeLessThan(0.01);
});

test("the tablet's light at night falls on the tablet", () => {
  for (const [x, y] of TABLET_SCREEN.slice(0, 2)) {
    expect(x).toBeGreaterThan(TABLET_BOX[0]);
    expect(x).toBeLessThan(TABLET_BOX[2]);
    expect(y).toBeGreaterThan(TABLET_BOX[1]);
    expect(y).toBeLessThan(TABLET_BOX[3]);
  }
});

test('painted: the windows are open, the pillars between them solid, no belt across the front one', async ({ trip: page }) => {
  await start(page, 'ride');
  await frames(page, 1);
  const solid = (pts: Pt[]) => page.evaluate((p) => p.map(([x, y]) => (window as any).__cabin.solid(x, y) as number), pts);
  // (Under 200: the windscreen's tint and sheen are see-through.)
  const windows: Pt[] = [[200, 150], [360, 100], [330, 300], [470, 200], [470, 300], [510, 430], [640, 60], [800, 300], [1250, 400]];
  expect((await solid(windows)).filter((a) => a >= 200), 'open windows').toEqual([]);
  // The A-pillar, the B-pillar's trim and belt, its lower moulding, the rubber's corner on the sill, the door's cap and handle, the headrest, the tablet.
  const cabin: Pt[] = [[420, 250], [520, 300], [560, 600], [606, 505], [900, 620], [670, 610], [270, 490], [380, 650]];
  expect((await solid(cabin)).filter((a) => a < 255), 'painted cabin').toEqual([]);
});
