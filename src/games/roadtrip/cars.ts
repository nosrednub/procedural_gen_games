// Which car it is (looks.ts `car`). The family wagon is the game's own and is drawn by car-body.ts and the
// painted cabin (interior.ts) as they stand; every other car is a module of its own, fetched only when
// it is chosen, that says what is different: its body, wheels and roof load from outside, and inside the
// colours of each painted part and the parts it has instead of the wagon's.
//
// What no car may change: the child's window (its opening, its sill, its glass), the seat and the eye. The
// arm is worked out from those alone, so it moves the same in every car.
//
// To add a car: a line in looks.ts CARS, a line in cars-load.ts, and a module that exports `car` (a CarPlan).
import type { CarShape } from './car-body';
import type { Painter } from './paint';
import type { BONNET } from './cabin-geom';

/** What a car changes of the painted cabin. */
export interface Inside {
  /** A colour of the painting ('#rrggbb') as this car has it, by the part it is in (Painter.part). */
  tone(part: string, c: string, paint: number): string;
  /** Parts it has instead of, or on top of, the wagon's: `draw` paints the wagon's (in this car's colours). */
  own: Record<string, (P: Painter, draw: () => void) => void>;
  /** The bonnet over the dash. */
  bonnet: Partial<typeof BONNET>;
  /** A colour of the built lower cabin (cabin-lower.ts), by its part; -1 leaves the part out. */
  lower(part: string, c: number): number;
}
export interface CarPlan {
  shape: CarShape;
  inside: Inside;
}

export const cars = {
  /** The car as it is now; null is the wagon. */
  now: null as CarPlan | null,
};
