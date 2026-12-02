# Next steps

Where Seeded Pixel Worlds stood when work paused (2026-12-01), and what to pick up next.

## How to run it

- `npm run dev`: dev server on port 5180. It stays quiet unless `?sound` is in the URL, so test tabs don't play over each other.
- Steady copy on 5190 (`npx vite --config vite.still.mjs`): no reloads while files change, sound on. Restart it to see edits.
- `npm run play`: builds the last commit and serves it on 5200, the closest thing to the published artifact.
- `npm run package`: builds the last commit into `artifact/` for republishing.

## The rule

This is a framework for pixel ambient scenes and some games. Everything new plugs in through its extension points:

- **Scenes:** registered in `src/scenes/index.ts`, each with a `SceneDef`.
- **Pages:** games and galleries are root `.html` files plus a registry line.
- **Shared engine:** common code lives in the modules under `src/engine/`.

Never special-case anything in `app.ts`. `skill/SKILL.md` documents the extension points.

## Not finished

Fill these in from the last reports of the helpers (see the end of this file).

## Backlog

- **Touching the world:** you can draw in the snow, reef sand and park paths, and a tap on open snow kicks up powder. Ideas for more:
  - Tap a tree to shake snow off, or a bush to send birds up.
  - Tap pond ice for a soft ring and a skater who glides over.
  - Tap a chimney for a puff of smoke, or the village gate to ring the bell.
  - Characters notice a fresh drawing and walk over to look.
  - Drop a few crumbs and birds come to eat.
  - Under the sea, tapping sand sends crabs scuttling and a bubble rises.
- **Click reactions and personalities:** built in `engine/interact.ts` and `engine/personality.ts`. A scene adds its own reactions with `registerReaction`. Left to do:
  - **Watch in the browser:** the dog reactions and the wagging tail, the idles, and the small reactions for anyone seated or riding.
  - **"Walks away politely":** today it only steps aside and comes back. A real walk-off needs the Director.
  - **Scene-specific reactions:** add them per scene, e.g. octopus, reindeer pulling a sleigh, Mrs. Claus offering cookies.
- **Santa's Workshop:**
  - The elves are still small at the default zoom. Try a closer default, or an even smaller room.
  - Many seeds get only 2–3 bench islands, so bench stations compete for space.
  - The bicycle ride and the kite flight have never been seen on screen.
- **North Pole Village:** the bounded, organic layout is done (`village/plan.ts`). Left to do:
  - **Density, the main gap:** about 35–45 houses per seed, where 120–150 is the aim. The plan's `why` counters show why houses are refused. Try smaller reserved areas, a ring lane, closer side lanes and a looser overlap margin.
  - **Sledding:** the slope is often missing because the hill district can be absent.
  - **Spots with no activity yet:** sledding and ice fishing have no activities. The plan reserves `slope` and `pond` spots for them, and carolers should head for the `green`.
  - **Shop activities:** these appear less often, because shops register only where a district builds them.
  - **Close-up check:** the ends of the paths to turned houses, and whether front fences clip the door steps.
- **Winter Clearing weather:** built in `winter/weather.ts`. A blizzard holds 60 fps. In the dev build, `__winterWx.force('blizzard')` forces a state and `__winterWx.speed = 20` speeds up the weather clock. Left to do:
  - **Watch it at normal speed:**
    - mounds growing and blowing away, with their puff of snow
    - packed patches appearing as a front passes
    - ponds getting covered and then swept clear
    - any seam at chunk edges
  - **Check the people:**
    - Walkers should lean into the wind in a blizzard (untested).
    - The number of people should go back to the slider value after a storm.
    - Pond cover should line up with the activities that need clear ice.
  - **Compare seeds:** how different is the weather from seed to seed over 10 minutes?
  - **Haze:** I lowered it (blizzard 0.34 → 0.18). Check how it looks.
  - **Not built yet:** trees shedding snow as a front passes, a puddle that freezes into a pond, and hoods (these need engine changes).
- **Engine:**
  - A gain argument on `Ambience.sfx`.
  - A tidy hook for leftover props in fixed-view scenes like the gallery.
  - A Chunks option to bound the area.
- **New scenes:**
  - A summer park (hopscotch belongs there).
  - A harbour.
  - A night market.
- **Screensaver mode:** fullscreen with drift on, and macOS screensaver packaging.
- **Instruments:** Web MIDI output to locally hosted virtual instruments.
- **Play-through:** a pass across every scene looking for pop-in, stuck characters and audio balance.

## Flow audit: what's left (see docs/flow-audit.md)

Fixed across every scene (2026-12-01): engine stocks, haulers and entrances; the workshop belt and stations; autumn; gallery; winter items 1–10; the village; the reef; Powder Run. Most fixes were checked through logs and counters, not watched on screen, so a play-through is the first job.

- **Workshop:**
  - The sweeper's dust goes nowhere.
  - The long belt appears in only about 1 room in 4.
  - Santa is rare unless forced.
  - The door can queue several haulers.
- **Winter:**
  - Fox and owl have no prey.
  - Fort blocks and tree bulbs have no source.
  - Hockey has no score.
  - The hauled tree is never seen again.
  - The campfire's sticks and logs are never restocked.
  - Trips cross the clearing rather than going to real landmarks.
- **Village:**
  - Pond and fountain skating still loop.
  - A stall whose bakery is in another chunk never restocks.
  - The hay stack is rebuilt for each run instead of persisting.
- **Autumn:** the squirrel disappears into the treetop at the end.
- **Reef:**
  - The turtle rests on bare sand.
  - Nudibranchs freeze when their activity ends.
  - Rocks are built per activity instead of being permanent scenery.
  - The anchor boat isn't visible overhead.
- **Powder Run:**
  - No glade lights.
  - Cones don't drop from branches.
  - Skaters still loop.
  - Station houses sit among the trees.
- **Music driven by characters (queued):**
  - Each character's personality gives them a short tune.
  - Events change the harmony: a finished task resolves the chord, an arrival brings in an instrument, a gathering lines the tunes up.
  - Activities set the rhythm.
  - Weather shifts the mode.
  - Zooming in brings the nearest characters' tunes forward.
