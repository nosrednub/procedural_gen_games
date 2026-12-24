// Fetches the car that is chosen (cars.ts says what a car is). Apart from it, so that what only paints the cabin
// (interior.ts, in other pages too) doesn't bring the cars along.
import { cars, type CarPlan } from './cars';
import { looks } from './looks';

const MORE: Record<string, () => Promise<{ car: CarPlan }>> = {
  round: () => import('./car-round'),
  camper: () => import('./car-camper'),
};

/** Fetch the chosen car. True when it is another than before. */
export async function loadCar(): Promise<boolean> {
  const id = looks.get('car');
  // (Not to be had, offline or after an update: the wagon, which is always here.)
  const to = MORE[id] ? await MORE[id]().then((m) => m.car, () => null) : null;
  // (Another was chosen meanwhile: that choice's own load sees to it.)
  if (id !== looks.get('car') || to === cars.now) return false;
  cars.now = to;
  return true;
}
