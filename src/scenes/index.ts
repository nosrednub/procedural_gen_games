// The registry: everything the scene menu offers, in menu order. Two kinds:
//
// - A scene runs inside the main page. Make src/scenes/<id>/index.ts that
//   default-exports a SceneDef, then add `{ id, title, load }` here. Scenes load
//   lazily, so each becomes its own small bundle and costs nothing until opened.
//   The [ and ] keys step through the scenes.
// - A page is its own HTML file at the project root (a game, a gallery...) with
//   its own renderer. Add the .html file, then `{ id, title, page }` here. The
//   build picks up every root .html file on its own, and the menu opens the page
//   with the current seed.
import type { SceneDef } from '../engine/scene';

export type SceneEntry = { id: string; title: string; load: () => Promise<{ default: SceneDef }> };
export type PageEntry = { id: string; title: string; page: string };
export type Entry = SceneEntry | PageEntry;

export const ENTRIES: Entry[] = [
  { id: 'winter', title: 'Winter Clearing', load: () => import('./winter') },
  { id: 'fall', title: 'Autumn Park', load: () => import('./fall') },
  { id: 'village', title: 'North Pole Village', load: () => import('./village') },
  { id: 'workshop', title: "Santa's Workshop", load: () => import('./workshop') },
  { id: 'seafloor', title: 'Shallow Reef', load: () => import('./seafloor') },
  { id: 'gallery', title: 'Twelve Little Scenes', page: 'gallery.html' },
  { id: 'ski', title: 'Powder Run (game)', page: 'ski.html' },
  { id: 'roadtrip', title: 'Road Trip', page: 'roadtrip.html' },
  { id: 'screens', title: 'All Screens (screensaver)', page: 'screens.html' },
];

export const SCENES = ENTRIES.filter((e): e is SceneEntry => 'load' in e);

// While developing: when a scene's files change, don't reload every open page.
// Accepting the update here stops it at this module (it just re-runs, which is
// harmless). Reload the page yourself to see edits to the scene you're on.
if (import.meta.hot) import.meta.hot.accept();
