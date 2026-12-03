# Next steps

Where Seeded Pixel Worlds stood when work paused (2026-12-01), and what to pick up next.

## How to run it

- `npm run dev`: dev server on port 5180. It stays quiet unless `?sound` is in the URL, so test tabs don't play over each other.
- Steady copy on 5190 (`npx vite --config vite.still.mjs`): no reloads while files change, sound on. Restart it to see edits.
- `npm run play`: builds the last commit and serves it on 5200, the closest thing to the published artifact.
- `npm run package`: builds the last commit into `artifact/` for republishing.
- `npm run saver`: builds the last commit into the macOS screensaver and installs it in `~/Library/Screen Savers/Pixel Scenes.saver` (only useful on a Mac that accepts unsigned screensavers; see below).

## The screensaver

**In the browser, on every monitor (works on this managed Mac):** `npm run play`, then open `http://localhost:5200/screens.html` in Chrome or Edge (or pick "All Screens" in the scene menu) and click. One world spans all your monitors: one simulation, rendered once at the size of every screen together and cut into one slice per monitor, so people and weather cross from screen to screen.
- First time: Chrome asks to manage windows on all your displays (allow it), and may block the extra windows (allow pop-ups for localhost). Each extra screen needs one click to go full screen.
- Esc on the main screen, or Q on any screen, ends it everywhere. `?minutes=5` sets minutes per scene; `?px=` the pixel size.
- Scenes change by reloading only the inner frame, so full screen survives it. A single monitor works the same way: this is the better browser screensaver even for one screen.
- `screens.html?sim=1920x1080+0+0,1920x1080+1920+0` simulates a layout in one page for testing (checked: 2×2, three in a row, and an L shape with a portrait monitor and a laptop).
- Four 1080p screens cost about 2 ms a frame once loaded; snow keeps its density (Drift scales with the view) and people scale with the screen area.
- Not checked yet: real popups and full screen on several real monitors (only one was connected).
- Your company's own screensaver and lock still take over after 10 idle minutes; nothing here keeps the Mac awake.

**The native .saver** (blocked on this Mac: Gatekeeper rejects unsigned code, so System Settings doesn't list it. Uninstalled 2026-12-03, and the post-commit hook that rebuilt it was removed; the code stays for a Mac that allows it):

- `saver/PixelScenesView.swift` is a thin shell: a WKWebView serving the built site from inside the bundle through a private `pixel://` scheme.
- The page runs with `?saver` (`src/engine/saver.ts`): no controls, cursor or sound, drift from the first frame, a new scene and seed every 10 minutes (`?saver=<minutes>` changes it).
- Page errors go to the system log: `log show --predicate 'subsystem == "local.pixelscenes.saver"' --last 10m`.
- `saver/harness.swift` loads a built `.saver` in a window and saves a snapshot, for testing without the real screensaver host.
- Not yet: an options sheet (pick scenes, minutes per scene, sound), and checking that the host process goes idle after the screensaver is dismissed.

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
- **Instruments:** Web MIDI output to locally hosted virtual instruments.
- **Play-through:** a pass across every scene looking for pop-in, stuck characters and audio balance.

## Where it stands (2026-12-02)

All the flow-audit leftovers are fixed. Music from the characters is in, and so is the trees slider. Most of it was checked through logs and stepped runs on a slow machine, not watched at normal speed.

- **Play-through first.** Watch each scene at normal speed. Look for anything that pops in or out, people who get stuck, and how the music sounds:
  - Character tunes, a chord resolving when something is finished, darker music in a winter storm.
  - Clicking a character plays its tune once. No one has heard this yet.
- **Done since:**
  - The trees slider works in every outdoor scene and is hidden in the workshop and gallery.
  - Rhythm from activities: skaters sway the music, sleds add a glide.
  - Winter trips can pair landmarks in neighbouring chunks.
  - Skaters turn in arcs, and characters leaving ease into their pace.
  - Lift stations are clear of trees.
- **Check by eye:**
  - Village skating sets the lilt (not seen yet).
  - How often winter trips form now.
  - Glides while sledding.
  - The new exit pace looks natural.
- **Screensaver:** done in the browser (All Screens); the native .saver is uninstalled (see above).
- **Back burner:**
  - New scenes: a summer park (with hopscotch), a harbour, a night market.
  - Web MIDI output to virtual instruments.
