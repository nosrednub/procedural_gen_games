// Every scene, in the order the [ and ] keys cycle through them. Scenes load
// lazily, so each becomes its own small bundle and a new one costs nothing
// until it is opened. To add a scene: make src/scenes/<id>/index.ts that
// default-exports a SceneDef, then add a line here.
import type { SceneDef } from '../engine/scene';

export const SCENES: { id: string; load: () => Promise<{ default: SceneDef }> }[] = [
  { id: 'winter', load: () => import('./winter') },
  { id: 'fall', load: () => import('./fall') },
  { id: 'village', load: () => import('./village') },
  { id: 'workshop', load: () => import('./workshop') },
  { id: 'seafloor', load: () => import('./seafloor') },
];
