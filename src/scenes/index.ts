// Every scene, in the order the [ and ] keys and the scene menu list them.
// Scenes load lazily, so each becomes its own small bundle and a new one costs
// nothing until it is opened. To add a scene: make src/scenes/<id>/index.ts
// that default-exports a SceneDef, then add a line here.
import type { SceneDef } from '../engine/scene';

export const SCENES: { id: string; title: string; load: () => Promise<{ default: SceneDef }> }[] = [
  { id: 'winter', title: 'Winter Clearing', load: () => import('./winter') },
  { id: 'fall', title: 'Autumn Park', load: () => import('./fall') },
  { id: 'village', title: 'North Pole Village', load: () => import('./village') },
  { id: 'workshop', title: "Santa's Workshop", load: () => import('./workshop') },
  { id: 'seafloor', title: 'Shallow Reef', load: () => import('./seafloor') },
];

// While developing: when a scene's files change, don't reload every open page.
// Accepting the update here stops it at this module (it just re-runs, which is
// harmless). Reload the page yourself to see edits to the scene you're on.
if (import.meta.hot) import.meta.hot.accept();
