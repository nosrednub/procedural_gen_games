---
name: pixel-scenes
description: Build calm, procedurally generated pixel-art scenes and screensavers in the browser with three.js. Endless (or single-room) seeded worlds seen from a tilted orthographic camera, rendered at low resolution with hard shadows and dithering, populated by little characters doing activities with full life cycles, with generative ambient music. Use when someone wants a pixel-art diorama, a cozy screensaver, a "living" scene (a snowy forest, a park, a village, a workshop, a seafloor), procedural characters/activities, or a seeded world to pan and zoom around.
---

# Pixel scenes

This skill ships a small, working engine (in `template/`) plus the rules that make the scenes feel alive and calm. Start from the template; don't re-derive the engine. The template includes five finished scenes (`winter`, `fall`, `village`, `workshop`, `seafloor`) and a small game (`ski.html`) to learn from.

## Quick start

```bash
cp -R template my-scenes && cd my-scenes
npm install
npm run dev          # http://localhost:5180  development (silent unless ?sound)
npm run play         # http://localhost:5200  packaged last commit; never reloads by itself
npm run package      # artifact/: built site + skill bundle, from the last commit
```

Open `?scene=winter&seed=7`. Controls appear when the mouse moves: scene (and the game), seed + new, time of day (moving or fixed), day length, music style, zoom, fullscreen, mute, reset, and volume / music / ambience / people sliders. Arrows or drag pan; wheel or pinch zooms smoothly around the cursor; `N` new seed, `[ ]` switch scene, `H` hide the panels. Left alone for 45 s the view drifts slowly like a screensaver. URL options: `seed`, `scene`, `time` (0..1 frozen), `cycle` (seconds per day), `sound` (dev), `silent`, `still` (no idle drift).

## How it fits together

```
src/engine/
  app.ts        shell: boot state, renderer, controls, input, zoom, loop, audio wiring
  pixel.ts      low-res render target -> sRGB -> 24-level palette + 4x4 Bayer dither -> integer CSS upscale
  kit.ts        PixelCamera (tilted ortho, pixel snapping, pan/zoom, optional room bounds), cached
                lam()/box()/mesh(), DayCycle (keyed sun/moon, hard shadows fitted to the view), Drift
                (particles around the camera), Glows, Lamps (fixed light pool), batchStatic, disposeTree
  chunks.ts     48x48 chunks built on demand from hash(seed, cx, cz); off-screen chunks hidden and
                paused, far ones freed; static meshes merged per material; `only` limits to one room
  world.ts      World (obstacles, places, spot(), sound(), cue(), stamp()), Shared state,
                ActivityDef/Activity contract, populate(), spawnAt(), pickDef()
  director.ts   people slider, life cycles, walk-in/walk-away (and swim/fly), props built piece by
                piece and packed up, leftovers tidied once off screen
  actors.ts     makeFigure (kids, hats, aprons; `detail` for close views), makeElf, makeSanta,
                makeMrsClaus, makeDog, Walker, stride/arms/bend, canLeave/canFly
  ground.ts     canvas-texture ground: paint with 2D calls, stamp() tracks that heal, markSurface()
                for per-surface track styles, reshade() to repaint
  terrain.ts    rolling hills by bending every vertex in three's shader chunks (no scene changes)
  flora.ts      recursive bare trees, conifers with snow, rocks/drifts (vertex colours)
  audio.ts      Web Audio only: generative composer (moods, sections, key changes, cues), five
                styles, ambient beds, soft sfx; one tab plays at a time
  zip.ts        tiny in-browser zip writer (the skill download)
  personality.ts  per-character temperament (two traits + energy, sociability), kind-aware, seeded
  interact.ts   click/tap picking, reactions as a pose overlay, pixel icons overhead, quiet idles
src/scenes/<id>/  one folder per scene; index.ts default-exports a SceneDef
src/scenes/index.ts  the registry: every scene and page the menu offers
```

## Make a new scene

1. Create `src/scenes/<id>/index.ts` exporting `default { title, mood, create }` and add one line to `src/scenes/index.ts`.
   Everything plugs in through that registry, never by special-casing `app.ts`. A stand-alone page (a game, a gallery) is a root `.html` file plus a `{ id, title, page }` line there; the build and the packager pick up every root `.html` on their own.
2. In `create(seed, opts)`:
   - `installTerrain(seed, amp, scale)` first if you want hills (skip for interiors).
   - `THREE.Scene`, `PixelCamera(elevation)` (58 outdoors, 62-66 for close interiors), `Shared`, a root `World`, `DayCycle(scene, KEYS, extent)`, `Lamps(scene, 6)`.
   - `new Chunks({ parent, cam, shared, seed, noise, lamps, build, pool })`.
   - Each frame: `sky.apply(opts.time)` (the app owns the clock; always read `opts.time`), `sky.follow(cam.target, max(cam.hx, cam.hz) + 18)`, set `shared.night`/`shared.gust`, `lamps.update(night, t, cam.target)`, `chunks.update(dt, t)`, particles.
   - Return `{ scene, camera: cam.camera, view: cam, world, resize, update }`.
   - Optional `uses: { flora: true }` on the SceneDef: the scene reads `opts.flora` (the "trees" slider, 0 open .. 1 wooded, 0.5 = the scene's own balance; scale odds/counts by it, don't add rng draws, so 0.5 keeps every seed). The app hides the slider for scenes that don't declare it.
3. `build(c)` fills ONE chunk: paint `c.ground` then `c.ground.freeze()`; static scenery into `c.group` (merged automatically, never move it later); landmarks into `c.world.places`; obstacles with `c.world.block`; lights with `c.lamp(...)`; glows with `c.glows.add(...)`; finish with `c.populate()`.
4. **Single room instead of an endless world** (an interior): pass `only: { x0, z0, x1, z1 }` to Chunks (and `size` so the room is one chunk), set `cam.bounds` to the room, and start with `cam.setZoom(cam.minPpu)` at its centre. The camera then can't pan out or zoom past the walls; reset returns there.
5. Anything that must line up across chunk edges (paths, rivers, lakes, forest density, wall grids, the snow's drift pattern) is a function of WORLD coordinates, never per-chunk rng. If weather repaints the ground over time, paint every chunk with the same function and advance it in small shared steps, or chunk edges show as hard-edged blocks.
6. Light keys: a handful of `{t, el, az, sun, amb, night}` moments. Set `sun` to `OFF` where the light jumps (sun to moon). Keep the moon off to one side: shadows pointing straight down the screen read as reflections.

## Activities: the heart of it

Scenes are interesting because of the characters doing things. An activity is `ActivityDef { id, radius, weight?, max?, needs?, at?, life?, packUp?, spawn(w, x, z, rng, home) }` returning `{ update(dt, t) }`.

- **Full arc.** Arrive, do something with visible progress, finish at a natural moment, leave. Keep a reference: `const self: Activity = { update(dt, t) { ... } }; return self;`. When the engine sets `self.ending`, finish the current step (the throw lands, the angel is finished), stand everyone up, then set `self.done = true`. When the story completes on its own (snowman built and admired), set `self.done` yourself. The director walks the people off and later brings someone new elsewhere; it waits 25 s before forcing it.
- **Nothing appears from nowhere.** Make every prop an activity needs in `spawn()` (and make its people there too, not later inside the loop): the director hides them, walks the people in from the edge, then builds the props piece by piece. Anything added during the activity is carried in or built visibly. Portable setups set `packUp: true` and are taken apart piece by piece before the people leave. Things people made (a snowman, a fort) stay until they've been off screen for 40 s.
- **Calm.** Unhurried speeds (adults 1.4-2.4 units/s, kids a bit quicker, elves small strides). Soft sounds only: `w.sound('snow'|'leaf'|'wood'|'stone'|'puff'|'tap'|'chime'|'bubble'|'swish', x, z)`. No voices, laughter or alarms.
- **Room to breathe.** The viewer's "people" slider sets how many are on screen. The director moves toward it gradually: a little over is fine; one group at a time wraps up and leaves; newcomers walk in. Size `radius` to the area the activity uses (it reserves that circle). Walkers inside get `{ home }`.
- **Leaving gracefully.** `makeFigure`/`makeDog` figures can be walked away by the engine. Tag custom creatures with `canLeave(fig, sfx)` (walkers) or `canFly(obj, { yaw, speed })` (swimmers, birds: they keep their heading and depth, then curve off). `yaw` corrects models whose nose isn't along +z.
- **Variety inside each activity** from the activity's own `rng`: colours, counts, speeds, paths, variants, so two copies differ. Aim for dozens of activities per scene; each seed and moment picks a few.
- **Little moments** make it: a kid ducks a snowball, someone slips and is helped up, a scarf is handed over, a cat breathes by the fire.
- **Seeded.** Every choice from the passed `rng`, never `Math.random`.
- **Music cues.** `w.cue('finish'|'arrive'|'gather', x, z)` for moments worth a small musical gesture.

## Flows: stocks and haulers

Every moving thing has a source and an outcome: made from stock, delivered, carried in; piled, carried away, used up. Nothing appears from nowhere, vanishes on screen, or loops like a stage prop. `engine/stock.ts` gives the pieces:

- **`Stock`**: a counted, visible pile (`name`, `x`, `z`, `n`, `cap`, `low`, `high`, `show(n)`, optional `slot(i, out)` and `stand`). `take()` and `put()` refuse instead of cheating, so a feeder facing a full stock waits holding its item. Register with `w.addStock(...)`, find with `w.stocksOf(name)`; set `owner` to the station so the stock closes when it packs up. Show it with `reveal(group, n)` (pre-built pieces appear bottom-up). `Hop` carries one item along an arc between hands and stock.
- **`haul({ id, from, to, batch, who, load, item?, swap? })`**: an `urgent` activity that exists only while there is work (`at()` finds a stock that `wantsMore` or `wantsHaul`). `from`/`to` are a stock name or `DOOR`: a hauler from `DOOR` walks in through an entrance already carrying the load and fills the stock; one to `DOOR` takes things and walks out through it. `swap` makes it trade a full container for an empty one (a full sack out, a fresh sack set down).

```ts
const hopper = w.addStock(new Stock({ name: 'toyFeed', x, z, cap: 6, low: 1, show: (n) => reveal(heap, n) }));
export const toysIn = haul({ id: 'toysIn', from: DOOR, to: 'toyFeed', batch: [4, 6], who: (rng) => elf(rng, true), load: (rng) => toyCrate(rng) });
// In the machine's update: only run while hopper.n > 0 and the sack is not full.
```

Add the haul defs to the scene's pool. A station that consumes or makes from a stock only starts when its inputs exist, and gives up (`done`) if a world has no entrances to restock it.

## Entrances

A scene with a fixed room registers ways in with `w.entrance({ kind: 'door' | 'chimney' | 'hatch' | 'window', x, z, ox, oz, mx?, mz?, who?, begin?, pass?, end?, speed? })`. `x, z` is the clear floor just inside, `ox, oz` is outside (unseen), `mx, mz` the opening in between. When a world has entrances the Director walks arrivals in THROUGH one and sends leavers out through one, never through a wall; with none (the open-world scenes) it keeps the edge behaviour. One character at a time passes (others wait a step back); `who(obj)` gives per-character odds (0 = never). Callbacks animate the scene: swing the door in `pass`, twinkle in `begin`.

```ts
w.entrance({ kind: 'chimney', x: cx, z: z0 + 5.4, ox: cx, oz: z0 + 1, speed: 1.1,
  who: (o) => (o.userData.kind === 'santa' ? 8 : 0.01),
  begin: (_o, inward) => inward && twinkle(),             // sparkle points + 'chime', no pop
  pass: (o, u, inward) => { o.position.y = fall(u, inward); } });  // down or up the flue, hidden by the hearth
```

## Interaction and personality

Every tagged character (anything with `userData.leave`: `makeFigure`/`makeElf`/`makeSanta`/`makeMrsClaus`/`makeDog`, and creatures tagged with `canLeave`/`canFly`) can be clicked or tapped, and has a personality. Scenes get this for free; nothing to call.

- **Personality** (`personality.ts`): a primary and a secondary trait from `cheerful, shy, grumpy, playful, sleepy, curious, hungry, proud, clumsy, polite`, plus `energy` and `sociability` (0..1). Odds depend on the kind (`person, child, elf, santa, mrs, dog, beast, bird, fish, crawler, thing`): Santa is never grumpy, dogs are mostly playful or hungry. Engine figures carry `userData.kind` and a seed `userData.pseed` read from the rng's state without drawing, so adding personalities changed no scene's random stream. Other creatures get a seed from the scene seed and where they were first seen. A scene may preset traits: `obj.userData.personality = { primary: 'grumpy' }` (the rest is filled in).
- **Kinds** are inferred when not tagged: `canFly` is a bird (a fish if the mood's bed is `underwater`), a figure with `head` and `tail` is a `beast`, a walker underwater is a `crawler`, anything else is a `thing`. Set `userData.kind` to be exact, or to your own name.
- **Clicks** (`interact.ts`): a press that moves under 5 px and lets go within 0.6 s is a click; anything more is a pan. The ray is tested against each character's box padded by 0.3 units, and the box whose middle is nearest the ray wins (riders before their vehicle). The cursor turns into a hand over a character.
- **Reactions** last 1-3 s. They are picked by personality, never the same one twice in a row. A second click favours bigger reactions. A third click is a big one, or a shy, polite or grumpy character steps politely aside and comes back. From the fifth click on, reactions stay small. Arm gestures happen only when the arms hang free and hold nothing. Turning and stepping happen only when the character stands still. Otherwise the character answers with a hop, a nod, a glance, or a head shake.
- **Overlay, not interference.** After the scene's update each frame, the overlay saves the rig's transforms (group, torso, arms, legs, head, neck, tail, body, plus anything a reaction `track()`s) and applies the reaction on top. Before the next update it puts them back. The activity never sees the reaction, and the pose comes back exactly. The app calls `interact.before()` and `interact.after(dt, t)` around `handle.update`.
- **Icons**: off by default (`new Interact({ ..., icons: true })` turns them on). In an ambient scene the reaction itself is the answer; nothing should float over the world. They exist for games: heart, note, !, ?, zZ, sparkle, sweat, anger, crumb, dots and bubble, pixel art drawn unlit and on top.
- **Idles**: a character that has stood still for 1.5 s, with an unchanged pose, may now and then do a small thing of its own: glance round, nod, yawn, tap a foot, take a nibble, or wave at someone walking past. A dog may wag or sit, a deer may lift its head. Idles are skipped while the character's activity is arriving, ending or retired (`spawnAt` stores `userData.act` on what it owns). At most two run at once, and each character waits at least 20 s between them.
- **Sound**: soft sfx only ('chime' for a wave, 'puff' for a landing or sitting down, 'tap' for foot taps, 'bubble' underwater). Three different characters clicked within 10 s cue `'gather'`, at most every 30 s.

**Adding reactions from a scene.** Use the registry for a kind:

```ts
import { registerReaction } from '../../engine/interact';
octopus.userData.kind = 'octopus';
registerReaction({
  id: 'ink', kinds: ['octopus'], dur: [1.5, 2], traits: { shy: 4 }, icon: 'bang',
  start(c) { c.track(arms[0]); c.sound('bubble'); },     // track() anything else you'll move
  pose(c) { arms[0].rotation.x += Math.sin(c.t * 12) * 0.4 * c.k; },  // c.k: 0..1 envelope
});
```

Or give one object its own: `obj.userData.reactions = [{ id, kinds: '*', dur, pose }]`. These are favoured over the defaults. A `ReactionDef` can set `arms` (needs free arms), `still` (needs standing), `big` (favoured on repeat clicks), and `idle: amp` (also usable as a quiet idle at that amplitude). In `pose(c)` write the rig's transforms freely, relative to their current values (`+=`, or blend toward a target with `c.k`). `c.at(sec)` is true on the frame the reaction passes `sec`. `c.icon(name)` and `c.sound(sfx)` are there too. Never allocate in `pose`. `interact.react(obj, id?)` plays a reaction from a script. `pickCharacter(scene, camera, rect, x, y)` picks without an Interact (the gallery).

## Touching the world

Characters aren't the only thing to touch. A scene's handle may have `touch(t)` (`t.phase` is `'tap' | 'start' | 'move' | 'end'`, at ground point `t.x, t.z`):

- A click on empty ground (no character hit) is a `'tap'`.
- With **draw** on in the controls (or Shift held while dragging), a drag is a stroke (`start`, `move`..., `end`) instead of a pan. The draw toggle only shows in scenes that have `touch`.
- `trace(stamp, opts)` in `engine/touch.ts` turns strokes into lines pressed into the ground texture, the same tracks footprints use, so they heal the way that ground heals. A track depth above 1 shows fully and lasts longer. Winter heals faster while it snows, so drawings fill back in with fresh snow.

```ts
const draw = trace((x, z, amt, r) => chunks.at(x, z)?.ground.stamp(x, z, amt, r), { depth: 3 });
touch: (t) => (t.phase === 'tap' ? world.sound('snow', t.x, t.z) : draw(t)),
```

Keep answers in the world: a puff of powder, a soft sound, a mark that fades. No pop-ups.

## Look

- Low internal resolution (about 300 px tall), integer upscale, `image-rendering: pixelated`. Zoom changes world units per pixel, never the pixel size.
- Hard shadows (`BasicShadowMap`) from one directional light; ambient colour fills shadows (blue-violet in snow, warm in autumn). Long low light is most of the charm.
- Flat-shaded Lambert, small palettes, vertex colours for merged scenery. Snap moving things to the pixel lattice with `cam.place(obj, x, z, y)`.
- Don't overfill. A "clearing" scene should be mostly open with forest at the edges; clutter hides the characters. Vary species and shapes rather than adding more of the same.
- Close views (interiors) need per-figure detail (`makeFigure(rng, { detail: true })`: faces, belts, boots, hats) and fuller rooms; far views need clear silhouettes.
- Falling things (leaves) should be real particles that land and deposit where they land; repainting the ground in bands looks jerky.
- Per-texel randomness (sparkle, grain, scatter) uses `cellRand(x, y)` from `rng.ts`. Quick hashes like `(x * A) ^ (y * B)` show diagonal lines of dots when thresholded.

## Performance rules

- Static scenery: merged per material by the chunk streamer. Use cached `lam(color)` and `boxGeo` (sizes round to 1/32).
- Figures merge their body boxes per part (a person is ~6 draw calls; mark boxes you'll change later with `userData.keep`).
- Fixed light pool (about 6). Adding lights recompiles every material.
- Off-screen chunks are hidden (no draw, no shadow) and their activities pause. Shadow box fitted to the view.
- No per-frame allocations in update loops; reuse vectors.
- Measure: `renderer.info.autoReset = false`, reset per frame, read `render.calls`. A few hundred at normal zoom is healthy; under ~2000 is fine on a laptop.

## Audio

`Mood { scale, roots, bpm, lead, bed, density?, padCutoff?, style? }` per scene. The composer moves through sections, changes key, rotates instruments, follows energy (how much people move), night and weather, and answers cues. Styles apply to any scene: `ambient`, `musicbox`, `groove` (work sounds like taps and knocks are quantised into a soft beat), `lofi`, `drone`. Only one browser tab plays at a time; the dev server is silent unless `?sound`; `?silent` quiets any page.

### Music from the cast

Scenes get this for free. About once a second the app sends `ambience.setCast(interact.cast())`: up to 8 visible characters, each `{ id, seed, trait, kind, pan, near }`. Each character has a motif made from its seed and primary trait (3-5 scale degrees on a pentatonic ladder, so it fits any key or mode; cheerful = rising bell, sleepy = two low pad notes, playful = skipping kalimba, grumpy = plucked bass, curious = flute question, proud = keys, shy = soft celesta, hungry = marimba, clumsy = a hair-late kalimba, polite = gentle bell). Once per phrase (2-4 bars) the composer picks one or two, weighted by `near`, and plays them quantised to the bar, quietly, panned by `pan`.

- **Cues as harmony**: `finish` = the next chord is home (tonic). `arrive` = the nearest cast member's instrument fades in under the next phrase. `gather` = the cast's motifs line up on one downbeat. Someone leaving drops their voice at the end of the phrase.
- **Weather**: `world.shared.storm` and `world.shared.sparkle` (0..1; winter sets them). Storm is sparser, darker (dorian/aeolian lean); sparkle leans lydian with a rare high bell. The mode moves one step per phrase.
- **Zoom** (`ambience.setZoom`): closer, motifs come forward and play more often; far, one wash.
- **Clicks**: `world.shared.onMotif(seed, trait, kind, pan)` plays the clicked character's motif once, softly.
- **Calm guards**: everything waits for a bar or phrase; at most 3 melodic voices (lead + 2 motifs, 1 while the counter line plays); the cast bus sits at 55% of the style's music level; every style honours it (drone least).
- **Rhythm from activities**: a scene reports it through Shared: `world.shared.lilt` (0..1: swaying or skating; the composer leans into a soft 3-beat pulse on the pad and bass, no extra voice) and `world.shared.glide` (0..1: sledding or sliding; now and then, at the end of a phrase, a soft six-note glissando on the bell, counted as one melodic voice). The Director sets both for you: give an `ActivityDef` a `rhythm: { lilt?, glide? }` (summed over the activities on screen, capped at 1, eased), or add its id to the `RHYTHM` table in `director.ts` (skating, fountain-skate, canal-skate, sled-hill, toboggan, sled-ramp, belly-slide, creek-slide, dog-sled...). The composer eases them once per phrase and switches only at a phrase line; nothing is louder than the pad, drones ignore the lilt. The workshop's work-as-beat is separate and unchanged.
- **Test without sound**: `Composer` and `SPECS` are exported; drive `scheduleStep` with mock instruments, and read `composer.stats` (`ambience.motifStats()` live).

## Screensaver and all screens

- `?saver` (src/engine/saver.ts): no controls, cursor or sound, drift from the start, a new scene every 10 minutes.
- `screens.html` (src/engine/screens.ts): one world across every monitor. The app runs once in a frame sized to all the screens together and hands each finished frame to the host (`present`), which copies each monitor's slice into a window on that monitor. Scenes need nothing special, but anything sized by count must scale with the view (Drift does: `count` is per screen).

## Sharing it

- `npm run package` builds the LAST COMMIT (never the working folder) into `artifact/`: the site with relative paths, `page.html` for a claude.ai artifact (content only, no html/head/body), and `pixel-scenes-skill.json` (this skill, zipped in the browser on download because artifacts can't serve .zip).
- Inside an artifact the page keeps its place across republishes (`window.claude.hot` snapshot) and across scene/seed switches (sessionStorage), so viewers aren't thrown back to the start screen. Republish in batches anyway.

## Working on it (and with helpers)

- Use the dev server for work and `npm run play` for enjoying a stable copy.
- Test headless where you can (step `update()` in a script). In a browser, never fly the camera quickly through the world in a visible tab (it strobes); jump in a few steps instead. Close tabs you open.
- If you split work across several agents, give each its own folder (one scene, or one new activities file) and keep the engine edited by one at a time. Write briefs with exact interfaces, numbers and done criteria; review screenshots yourself and commit only what you've seen working.

## Ideas for new scenes

A harbour at dusk, a tea garden in spring rain, a night market with lanterns, a mountain hut, a desert caravan stop, a lighthouse island, a train station in snow, a library, a farm in summer, a koi pond. Same recipe: a light-key day, a painted ground, landmarks per chunk (or one room), and 15-30 activities with full arcs and little moments.
