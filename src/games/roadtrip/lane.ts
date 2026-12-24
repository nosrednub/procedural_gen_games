// Which lane the family car drives in, and which side of it the driver sits on.
//
// The game's own picture has the child at the right-hand window, and for the left seat the finished
// picture is turned over (side.ts). Turned over, a car in the right-hand lane is in the left-hand one:
// so on the left seat the game drives on the LEFT, in the other lane, and everything that belongs to a
// side of the road (traffic, our signs and stop lines, the driver's wheel) is laid for a country that
// does. In the picture the player sees, everyone then keeps to the right, whichever seat it is.
//
// The world itself (the road, the wires and fences, the sights by the child's window) is the same from
// both seats: only the car stands elsewhere across the road. All places here are road coordinates, `d`
// metres across from the route's line, + toward the child's window. Whatever asks "how far is it from
// the car" goes by the car's true place (CarView x, z; or `lane.d`), never by d = 0.
//
// A special trip (trips.ts) has no traffic, and what there is to touch stands at arm's length: the car
// keeps the lane by it from either seat, and on the left seat the road is a one-way road (`oneWay`:
// strips.ts paints it), so that lane is a proper place to be.
import { ROAD, type Route } from './route';
import { tripChosen } from './trips';
import { side } from './side';

/** The two lanes' middles: the one by the child's window, and the one across the centre line from it. */
const NEAR = 0;
const FAR = 2 * ROAD.centre - NEAR;

export const lane = {
  /** The country drives on the left, in the game's own picture (the left seat; no other file asks the seat about the road). */
  get keepLeft(): boolean {
    return side.left && !tripChosen;
  },
  /** +1 our own shoulder is on the child's side of the road (d above the centre line), -1 across it. */
  get way(): 1 | -1 {
    return lane.keepLeft ? -1 : 1;
  },
  /** The middle of our lane: where the car runs. */
  get d(): number {
    return lane.keepLeft ? FAR : NEAR;
  },
  /** Where other traffic runs: those going our way, and those coming. */
  get ours(): number {
    return lane.keepLeft ? FAR : 0.3;
  },
  get oncoming(): number {
    return lane.keepLeft ? 0.3 : FAR;
  },
  /** A place `out` metres off the tarmac on our own side of the road. */
  ourSide: (out: number): number => (lane.keepLeft ? ROAD.far - out : ROAD.near + out),
  /** A place on the right seat's own side of the road, put on ours: straight across the centre line on the left one. */
  across: (d: number): number => (lane.keepLeft ? 2 * ROAD.centre - d : d),
  /** Which way a car stands that pulled off by the child's window (radians round from our own way): as the lane beside it goes. */
  get verge(): number {
    return lane.keepLeft ? Math.PI : 0;
  },
  /** The road is painted one-way: a white lane line, no yellow centre line. */
  get oneWay(): boolean {
    return side.left && !!tripChosen;
  },
  /** Which side the driver sits on: -1 across from the child (the front seat before the child is the passenger's), +1 right before the child. */
  get driver(): 1 | -1 {
    return side.left ? 1 : -1;
  },
};

/** The car's place in the world at road position s. */
export function carAt(r: Route, s: number): { x: number; z: number; h: number } {
  const p = r.at(s);
  const d = lane.d;
  return { x: p.x - Math.sin(p.h) * d, z: p.z + Math.cos(p.h) * d, h: p.h };
}
/** How sharply the car's own lane bends (1/m, + to the right): tighter than the route's line inside a bend, wider outside it. */
export function carCurve(r: Route, s: number): number {
  const k = r.curve(s);
  return k / (1 - k * lane.d);
}
/** Metres of road position for each metre the car drives: a lane inside a bend is shorter. */
export const carPace = (r: Route, s: number): number => 1 / (1 - r.curve(s) * lane.d);
