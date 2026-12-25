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

## Road Trip

The back seat of a family car on an endless drive, looking out of the right side window (or the left), a child's hand riding the lines going by. `roadtrip.html` plus `src/games/roadtrip/`.

**Run it:** `npm run dev`, then `http://localhost:5180/roadtrip.html`. Add `&sound` for sound in the dev build (it's quiet otherwise).

**URL options:** `options.ts` lists every one: a player's (on the tablet, `ui-pages.ts`, and most on the title card), and those only for testing. A new option goes there, and a player's needs its control on the tablet marked `data-opt`; `tests/roadtrip-tablet.spec.ts` fails without either. The address wins at load; a choice made later changes an address that names it, else leaves it alone. The hour, weather and season chosen are held in `choices.ts` (for the trip only; the picture's two are kept on the device), and come over the land in a second or two (`hours.ts`, `weather.ts` `glide`, `main.ts` `comeOn`) though the ride waits under the tablet.
- `?seed=7`: the world (random if left out).
- `?biome=desert`: start in that landscape (only the start: the drive moves on to other landscapes as usual) (farm, pasture, meadow, prairie, forest, pine, birch, lake, wetland, coast, desert, canyon, mountain, vineyard, paddy, bamboo).
- `?region=alps`: start in that part of the world (american-west, midwest, new-england, pacific-northwest, alps, mediterranean, wine-country, scandinavia, southern-china, tibetan-plateau, southwest).
- `?weather=rain`: hold one weather (clear, fair, overcast, drizzle, rain, storm, fog, snow, blizzard, clearing).
- `?season=0..4`: hold the time of year (0 spring, 1 summer, 2 autumn, 3 winter; fractions blend).
- `?time=0..1`: freeze the hour (0.15 day, 0.36 sunset, 0.6 night, 0.92 sunrise). `?cycle=` seconds per day (1800 by default).
- `?town`, `?train`, `?tunnel`: a town at every crossroads in open country, a railway or a tunnel wherever one can be ("See more of" on the tablet).
- `?quality=high|med|low`, `?pixel`: the picture (the tablet's Settings; remembered on the device).
- `?s=`: start further along the road (metres).
- `?bridge=through-truss`: every bridge one style (stone-arch, slab, trestle, culvert, pony-truss, through-truss, concrete-arch, girder, suspension, viaduct, cable-stayed).
- `?side=left`: sit on the left, the left hand out of the window (the title card's "Sit on"; remembered on the device, but the address wins). The finished picture is turned over by CSS, and `side.ts` turns over what comes in from the player, the words placed on the picture and the lettering out in the world. New lettering in the world goes through `lettering()` there. So that the player still sees everyone drive on the right, the game underneath drives on the left for this seat: `lane.ts` alone decides which lane is ours, which side our signs, lights, stop lines and gates stand on, and where the wheel is. Anything new that belongs to a side of the road asks it (`lane.ourSide()`, `lane.way`), and anything that measures from the car uses `lane.d`, never 0. On a special trip the car keeps the lane by the sights and the road is painted one-way instead.
- `?skin=1..10`, `?sleeve=`, `?cloth=`, `?car=`, `?paint=` (`looks.ts`; the title card's "You and the car", `ui-looks.ts`): remembered on the device, the address wins, '' is as the seed gives it. A new choice is a line in `looks.ts`; it goes on at once (`main.ts` `looks.on`). The long sleeves are a second baked arm (`roadtrip-sleeve-*.bin`), fetched only when worn; as it comes, `arm.sleeveComes` follows the weather the trip starts in. A car other than the wagon is a chunk of its own (`cars.ts`: its hull and trim, and for the painted cabin a colour map by part, `Painter.part`, and the parts it has instead); no car changes the window, the seat or the eye, so the arm moves the same. Builds take the comments out of `glsl` templates (`vite.config.ts` plainShaders).
- `?hold=pinwheel`: a thing in the hand (`looks.ts` HOLDS, '' an empty hand and nothing of it loaded). `hold.ts` is the choosing; `held.ts` a chunk of its own: when the arm fetches it and puts it away (`Grip` in `hand3d.ts` is all the arm knows of it), the air where it is, 120 steps a second. A new thing is a `Thing` (`held-pinwheel.ts`) and a line in HOLDS and in `held.ts` ORDER. Seen from outside it stands in the window, the glass wound up to it. The ribbon (`held-ribbon.ts`) is a chain that cannot stretch, each point laid the same way from the last; what it comes up against (`keepOut`) must stop a point and not throw it, or it churns round the fist for ever. On the moon trip `water` is not 0 (it is only how slowly all goes): `held.ts` takes `rise` off it. The bubbles (`held-bubbles.ts`) are a fixed pool, one draw; they go on by themselves when the wand is put away (`Held.linger`), and each is counted by what ended it (`ends`). They drift far slower than the wind on purpose: at its speed one is gone before it is seen. A paper plane on a thread was tried and left out: the wind carries it behind the window's pillar, and on an upright phone out of the picture.
- `?trip=cavern`, `?trip=sea`, `?trip=moon`: a special trip, under the mountain, under the sea or on the moon (the title card's "Special trip" row; `trips.ts`, `trip-*.ts`).
- `?autoplay`: skip the title card and start playing. `?px=1`: one screen pixel per art pixel (the default is 2 on screens 900 px tall or more). `?silent`: no sound.

**Controls:** arrow keys or WASD move the hand anywhere in the window. In play: space pinches or grips, Z points, X turns the palm over, C makes a fist, V waves. N skips on to the next landscape. O steps out of the car to a camera following it (arrows or a mouse drag look round, the wheel zooms; O or Esc gets back in), the child's arm out of the open window. P (or Tab, or a click or tap on the tablet in the seat pocket: `pocket.ts`) brings up the tablet with the score, you and the car, the trip, map, badges, journal and settings (the trip pauses); M opens it on the map. Esc goes back to the title.

**Touching the lines (`feedback.ts`):** whatever the fingertips are on answers at once, in ride and play alike. A power line is plucked (a wave runs out along the strand from the touch and dies away, `pluckWire` in `strips.ts`) and a glint runs along it into the fingers; birds on it go up. A fence ticks at each post with a puff of dust and a sparkle (a stone wall knocks). A bridge rail rumbles as the hand takes it, a light streak with marks fixed to the rail slides into the fingers, and each joint knocks. Tree tops shed leaves (autumn colours in autumn). A streak that keeps going gets the combo card ("Wire rider × 12"); a small "+N" floats up from the fingers about once a second. Riding along scores trip points at half the rate of play, so objectives, badges and the journal fill in either mode.

**The journey:** each landscape lasts about 1.3 to 2.3 km (a mountain pass 3.8 to 5 km), a minute or two at cruising speed. The next landscape always looks different from the last (open fields, woods, water, dry country, mountains), and there are never more than two gentle ones (fields, woods) in a row before water, desert or canyon, or a pass. A region is left as soon as it has no such change to offer (`terrain-regions.ts`). A card at top left names the region and the landscape on the way in.

**Testing hooks (dev):** `__rt.step(n)` runs n frames at once, `__rt.jump(s)` moves along the road, `__rt.skip()` is N, `__rt.route.stretches` lists the landscapes ahead, `__rt.land.settled` says the land near the car is built. `__wx.set('rain')` eases into a weather (`__wx.set('rain', true)` at once, `'auto'` resumes). `__hand.force(intent)` holds a hand pose.

**Which file does what:**
- `main.ts`: the frame (drive, land, light, hand, score, draw), input, music choice, the hooks.
- The child's arm: `hand3d.ts` (the rig: reach on the eye's ray, two-bone IK with the elbow low in the bottom right, the wind on the hand, the window), `hand3d-mesh.ts` (the arm sculpted once at load as a distance field, meshed, skin-weighted), `hand3d-mat.ts` (skin lit by the scene's sun and sky), `hand-motion.ts` (poses, springs, idle gestures). `compose.ts` lays its two layers (outside the window, inside the car) under and over the cabin. `outside-view.ts`: O, the view from outside, with the car's body (`car-body.ts`).
- The road and the world: `route.ts` (the endless road, landscapes, terrain, guides for the hand), `terrain-regions.ts` and `terrain-relief.ts` (regions and land shapes), `land.ts` (terrain tiles, snow line, the water sheet), `strips.ts` (road, poles, wires, fences), `track.ts` (where a line crosses the hand's column).
- Plants and places: `scenery.ts` (planting), `flora-paint.ts` and `flora-mat.ts` (painted trees, shrubs, grass; seasons, snow, wind), `scenery-poi*.ts` (buildings, windows lit at night, the tractor), `scenery-leaves.ts` (falling leaves), `ground-shade.ts` (painted ground), `water.ts` (lakes, rivers and sea).
- Bridges: `crossings.ts`, `crossings-pick.ts` (style by size), `crossings-small/span/truss/cable.ts` (the 12 styles), `crossings-paint.ts` and `crossings-mat.ts` (steel, stone, concrete, the river's current), `crossings-geo.ts` and `crossings-lib.ts` (shared parts).
- Traffic and stops: `traffic*.ts` (cars, tractors, herds, road works, junctions), `drive.ts` (speed and stops, each with a reason), `animals*.ts`, `wildlife*.ts`.
- Sky and weather: `sky.ts` (sun, moon, haze), `skylife.ts` and `weather.ts` (weather, seasons, rain and snow, the window going up), `env.ts` (shared weather state).
- The car: `car.ts` (camera and bumps), `interior.ts` (the cabin layout, `LAYOUT`) with `cabin-front/side/seat/kit.ts` (the painting) and `cabin-light.ts` (sun patches, and the dashboard and tablet glow), `compose.ts` (world plus cabin, the rising glass with drops and frost, the night tint, the dither).
- The hand: `hand2d.ts`, `hand-paint.ts`, `hand-motion.ts`, `hand-intent.ts`.
- Game and interface: `score.ts` (gestures and points), `feedback.ts` (what a touched line does), `progress.ts` (events), `ui*.ts` (pop-ups, the place card, the tablet, badges), `soundscape*.ts` (road and weather sounds).

**What's left:**
- Speed (average of stepped frames, measured while other tabs were busy, so rough): about 8 ms at 1344×756 on the start road and up to about 15 ms in thick grass (paddy, pasture). At 1080p (2-px art) it's about 7 ms in pasture and 5 ms in a meadow in rain. With `?px=1` at 1080p it's about 11 ms. Most of it is the painted overlay: the cabin and hand are drawn on a 2D canvas and uploaded every frame (the hand alone is 1.3 to 3 ms). Drawing the hand in WebGL, or uploading only the part that changes, would cut it a lot.
- The hand's left limit follows the window's straight front edge. In the rounded top corner, the fingertips can still reach about 50 px over the frame.
- With the window up in rain, the hand stays on the glass until the game draws it in. Check that this reads well.
- Buildings are dimmed at night (walls about a third as bright, lit windows unchanged). Check this on more seeds; a red barn may now be too dark.
- The tablet screen in the back seat wakes for a few seconds when a badge or a new sight comes in. It might be nice to show the actual badge on it.
- "The road disappears" didn't come back in this pass. A scan of the ground mesh against the road over 80 km of seed 7 and 60 km of seeds 42 and 1 (Alps) found no ground above the road, and a stepped drive (about 3 km through night and sunrise, seed 11) showed none. If it comes back, note the seed, `__rt.drive.s` and the landscape.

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
