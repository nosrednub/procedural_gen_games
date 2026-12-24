// The inside of the car, painted: a detailed pixel illustration laid over the
// world, with the windows cut out so the drive shows through. Laid out in the
// reference pictures' space (1344 × 756): the windscreen and the road ahead at
// the left, the front passenger's headrest and seat (its belt hanging on the
// pillar beside it), and the big side window, its glass wound down into the door.
//
// The painting itself lives in cabin-*.ts: cabin-front (roof, windscreen, mirror,
// visor, dash, front door), cabin-side (pillar, belt, window frame, glass, rear door),
// cabin-seat (front seat and the child's things in its pocket), cabin-light (the light
// that moves through the car each frame).
import { Painter, Pt, type PadPlace } from './paint';
import { paintRoof, paintWindscreen, paintBonnet, paintMirror, paintFrontWindow, paintAPillar, paintDash, paintWheel, paintFrontDoor, paintVisor } from './cabin-front';
import { lane } from './lane';
import { cars } from './cars';
import { RNG } from '../../engine/rng';
import { paintBPillar, paintFrontBelt, paintFrame, paintPane, paintRearDoor, paneFrontX, GLASS_TOP } from './cabin-side';
export { paneShape } from './cabin-side';
import { paintFrontSeat } from './cabin-seat';
import { WINDSCREEN, FRONT_GLASS } from './cabin-geom';
export { paintLight, paintGlow, TABLET_BOX } from './cabin-light';
export type { SunInCar } from './cabin-light';

/** Where things are, in reference coordinates (shared with the hand, the camera and the weather). */
export const LAYOUT = {
  /** The windscreen's opening and the front door's window (projected from the cabin box, cabin-geom.ts). */
  windscreen: WINDSCREEN,
  front: FRONT_GLASS,
  rear: [[548, 80], [566, 40], [600, 12], [634, 0], [1086, 0], [1172, 684], [604, 500]] as Pt[],
  quarter: [[1142, 0], [1152, 0], [1344, 188], [1344, 740], [1192, 692]] as Pt[],
  /** The top edge of the lowered glass (from its rounded front corner to the divider), and the sill. */
  glass: GLASS_TOP,
  sill: [[604, 500], [1344, 742]] as Pt[],
  /** The lowered glass's front edge, just inside the window's front channel (top, then where the door hides it). */
  glassFront: [[paneFrontX(414), 414], [paneFrontX(500), 500]] as Pt[],
  /** The post between the side window and the quarter light (the glass ends under it). */
  divider: [[1086, 0], [1142, 0], [1194, 694], [1170, 686]] as Pt[],
};

export interface InteriorOptions {
  /** Paint the lowered side glass into the interior (default true). */
  glass?: boolean;
  /** The car's paint (car.paint), for the bonnet seen through the windscreen. */
  paint?: number;
  /** Which side the wheel is on (lane.ts; default: as the child sits now). */
  driver?: 1 | -1;
  /** Paint the wide overscan (compose.ts): the picture placed on a bigger canvas, the cabin carried on past its edges. */
  place?: PadPlace;
}

/** The paint car.ts picks for this seed (main.ts's first fork, then Car's first pick); pass `paint` to be sure. */
const paintFor = (seed: number) => new RNG(seed).fork().pick([0x8a2a2a, 0x2e4a6a, 0x4a6a3a, 0xc8c0b0, 0x6a5a8a]);

/** Paint the whole cabin onto a canvas (any size; 16:9). Pure: the same seed always paints the same picture. */
export function paintInterior(canvas: HTMLCanvasElement, seed: number, opts: InteriorOptions = {}): void {
  const P = new Painter(canvas, seed, opts.place);
  P.inside = cars.now?.inside ?? null;
  P.paint = opts.paint ?? paintFor(seed);
  P.ctx.clearRect(0, 0, canvas.width, canvas.height);
  P.ctx.imageSmoothingEnabled = false;
  // Back to front: the roof lining with the windows cut out of it, then what's
  // furthest forward, the right side, and the seats nearest the eye.
  const windows = [LAYOUT.windscreen, LAYOUT.front, LAYOUT.rear, LAYOUT.quarter];
  P.part('roof', () => paintRoof(P, seed));
  for (const w of windows) P.cut(P.path(w));
  paintBonnet(P, LAYOUT.windscreen, P.paint);
  P.part('header', () => paintWindscreen(P, LAYOUT.windscreen));
  const driver = opts.driver ?? lane.driver;
  P.part('dash', () => paintDash(P, driver));
  // (Across the car from the child it is out of the picture, and was never painted.)
  if (driver > 0) P.part('wheel', () => paintWheel(P, driver));
  P.part('frontdoor', () => paintFrontDoor(P));
  paintFrontWindow(P);
  P.part('pillar', () => paintAPillar(P));
  P.part('visor', () => paintVisor(P));
  paintMirror(P, driver);
  if (opts.glass !== false) paintPane(P, LAYOUT.glass[0], LAYOUT.glass[1]);
  {
    // (The sill line carried on to the canvas's right edge: with the overscan the door runs on past the picture.)
    const [S0, S1] = LAYOUT.sill;
    const xr = Math.max(S1[0], P.bounds()[2] + 4);
    P.part('door', () => paintRearDoor(P, seed, S0, [xr, S0[1] + ((xr - S0[0]) * (S1[1] - S0[1])) / (S1[0] - S0[0])]));
  }
  P.part('pillar', () => paintBPillar(P, seed));
  P.part('belt', () => paintFrontBelt(P));
  P.part('frame', () => paintFrame(P, seed));
  P.part('seat', () => paintFrontSeat(P, seed));
  P.crisp(40);
}
