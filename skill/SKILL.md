---
name: pixel-scenes
description: Build calm, procedurally generated pixel-art scenes and screensavers in the browser with three.js. Endless seeded worlds seen from a tilted orthographic camera, rendered at low resolution with hard shadows and dithering, populated by little characters doing activities with full life cycles, with generative ambient music. Use when someone wants a pixel-art diorama, a cozy screensaver, a "living" scene (a snowy forest, a park, a village, a workshop, a seafloor), procedural characters/activities, or a seeded endless world to pan and zoom around.
---

# Pixel scenes

This skill ships a small, working engine (in `template/`) plus the rules that make the scenes feel alive and calm. Start from the template; don't re-derive the engine.

## Quick start

```bash
cp -R template my-scenes && cd my-scenes
npm install
npm run dev          # http://localhost:5180  (dev, hot reload)
npm run play         # http://localhost:5200  (built copy that never reloads)
```

Open `?scene=winter&seed=7`. Controls appear when the mouse moves: scene, seed, time of day, day length, zoom, fullscreen, mute, reset, volume / music / ambience / people sliders. Arrows or drag pan, wheel zooms (smooth, anchored on the cursor), `N` new seed, `[ ]` switch scene, `H` hide the panels. URL options: `seed`, `scene`, `time` (0..1 frozen), `cycle` (seconds per day), `silent` (no audio, for testing), `still` (no idle drift).

## How it fits together

```
src/engine/
  app.ts        shell: URL, renderer, controls, input, loop, audio wiring
  pixel.ts      low-res render target -> sRGB -> 24-level palette + 4x4 Bayer dither -> integer CSS upscale
  kit.ts        PixelCamera (tilted ortho, pixel snapping, pan/zoom), cached lam()/box()/mesh(),
                DayCycle (keyed sun/moon light, hard shadows that follow the camera), Drift (particles),
                Glows (things lit at night), Lamps (fixed pool of point lights), batchStatic, disposeTree
  chunks.ts     endless world: 48x48 chunks built on demand from hash(seed, cx, cz), hidden when off
                screen, unloaded when far; static meshes merged per material
  world.ts      World (obstacles, places, spot(), sound(), cue(), stamp()), Shared state,
                ActivityDef/Activity contract, populate()
  director.ts   keeps the scene alive: people slider, life cycles, walk-in/walk-away,
                props built piece by piece, pack-up, tidying leftovers
  actors.ts     makeFigure (kids, elves, Santa, Mrs. Claus, hats, aprons...), makeDog, Walker
                (steering, footprints, footstep sounds), stride/arms/bend, canLeave/canFly
  ground.ts     the ground is an HTML canvas texture: paint it with 2D calls; stamp() presses
                tracks that heal; markSurface() gives areas their own track style; reshade() repaints
  terrain.ts    rolling hills by bending every vertex in three's shader chunks (no scene changes)
  flora.ts      recursive bare trees, conifers with snow, rocks/drifts (vertex colours)
  audio.ts      Web Audio only: generative composer (moods, sections, key changes, cues), instruments,
                ambient beds (wind, breeze, hearth, underwater, village), soft sfx, music styles
  scene.ts      SceneDef / SceneHandle / Mood types
src/scenes/<id>/  one folder per scene; index.ts default-exports a SceneDef
src/scenes/index.ts  the registry (lazy imports)
```

## Make a new scene

1. Create `src/scenes/<id>/index.ts` exporting `default { title, mood, create }` and add one line to `src/scenes/index.ts`.
2. In `create(seed, opts)`:
   - `installTerrain(seed, amp, scale)` first if you want hills (or skip for flat/interiors).
   - Make `THREE.Scene`, `PixelCamera(elevation)` (58 outdoors, 62-66 for close interiors), `Shared`, a root `World`, `DayCycle(scene, KEYS, extent)`, `Lamps(scene, 6)`.
   - `new Chunks({ parent, cam, shared, seed, noise, lamps, build, pool })`.
   - Each frame: `sky.apply(opts.time)`, `sky.follow(cam.target, max(cam.hx, cam.hz) + 18)`, set `shared.night` / `shared.gust`, `lamps.update(night, t, cam.target)`, `chunks.update(dt, t)`, particles.
   - Return `{ scene, camera: cam.camera, view: cam, world, resize, update }`.
3. `build(c)` fills ONE chunk: paint `c.ground` then `c.ground.freeze()`; add static scenery to `c.group` (merged automatically, never move it later); landmarks into `c.world.places`; obstacles with `c.world.block`; lights with `c.lamp(...)`; glowing things with `c.glows.add(...)`; finish with `c.populate()`.
4. Anything that must line up across chunk edges (paths, rivers, forest density, wall grids) is a function of WORLD coordinates (noise or hashes of x/z), never per-chunk rng. Per-chunk rng is for things that live inside one chunk.
5. Light keys: a handful of `{t, el, az, sun, amb, night}` moments through the day. Set `sun` to `OFF` where the light jumps (sun to moon). Keep the moon off to one side: shadows pointing straight down the screen read as reflections.

## Activities: the heart of it

Scenes are interesting because of the characters doing things. An activity is a small vignette: `ActivityDef { id, radius, weight?, max?, needs?, at?, life?, packUp?, spawn(w, x, z, rng, home) }` returning `{ update(dt, t) }`.

Rules that make it feel right:

- **Full arc.** Arrive, do something with visible progress, finish at a natural moment, leave. Keep a reference: `const self: Activity = { update(dt, t) { ... } }; return self;`. When the engine sets `self.ending`, finish the current step (the swing lands, the angel is finished), stand everyone up, then set `self.done = true`. When the story completes on its own (snowman built and admired), set `self.done` yourself. The director then walks the people off and brings someone new elsewhere.
- **Nothing appears from nowhere.** Props that exist at spawn are built piece by piece by the director once the people arrive. Anything added during the activity is carried in or built visibly by a character. Portable setups set `packUp: true` and are taken apart piece by piece before the people leave. Things people made (a snowman, a fort) stay until they've been off screen a while.
- **Calm.** Unhurried speeds (adults 1.4-2.4 units/s, kids a bit quicker, elves small strides). Soft sounds only (`w.sound('snow'|'leaf'|'wood'|'stone'|'puff'|'tap'|'chime'|'bubble'|'swish', x, z)`). No voices, laughter or alarms.
- **Room to breathe.** The director keeps the number of people on screen near the viewer's "people" slider and changes it gradually. Size `radius` to the area the activity uses: it reserves that circle. Walkers inside get `{ home }` so they may enter it.
- **Variety inside each activity.** Colours, counts, speeds, paths and small variants from the activity's own `rng`, so two copies differ. Aim for dozens of activities per scene; each seed picks a few.
- **Leaving gracefully.** Figures made by `makeFigure`/`makeDog` can be walked away by the engine; tag custom creatures with `canLeave(fig, sfx)` or `canFly(obj)`.
- **Seeded.** Every choice from the passed `rng`, never `Math.random`, so a seed replays.
- **Music cues.** `w.cue('finish'|'arrive'|'gather', x, z)` for moments worth a small musical gesture.

## Look

- Low internal resolution (about 300 px tall), integer upscale, `image-rendering: pixelated`. Zoom changes world units per pixel, never the pixel size.
- Hard shadows (`BasicShadowMap`) from one directional light; ambient colour fills shadows (blue-violet in snow, warm in autumn). Long low light is most of the charm.
- Flat-shaded Lambert, small palettes, vertex colours for merged scenery. Snap moving things to the pixel lattice with `cam.place(obj, x, z, y)` so they don't shimmer.
- Ground detail lives in the canvas texture: noise drifts, painted ponds and paths, tracks that heal. Weather can slowly repaint it (`reshade`) a few rows at a time; for falling things (leaves) move real particles and deposit them where they land rather than repainting bands, or it looks jerky.
- Close views (interiors) need more detail per figure: faces, buttons, belts, boots. Far views need clear silhouettes.

## Performance rules

- Static scenery: merged per material by the chunk streamer. Use cached `lam(color)` and `boxGeo` (sizes round to 1/32).
- Fixed light pool (6 or so). Adding lights recompiles every material.
- Off-screen chunks are hidden (no draw, no shadow) and their activities pause. Shadow box fitted to the view.
- No per-frame allocations in update loops; reuse vectors.
- Measure: `renderer.info.autoReset = false`, reset per frame, read `render.calls`. A few hundred calls at normal zoom is healthy.

## Audio

`Mood { scale, roots, bpm, lead, bed, density?, padCutoff?, style? }` per scene. The composer moves through sections, changes key, rotates instruments, follows energy (how much people move), night and weather, and answers cues. Styles (`ambient`, `music box`, `workshop groove` where work sounds become the beat, `lo-fi`, `drone`) apply to any scene. Only one browser tab plays at a time; `?silent` keeps a page quiet.

## Working on it (and with helpers)

- The dev server is silent unless the URL has `?sound`, so test tabs never play over each other (built copies play normally; `?silent` quiets any page).
- The dev server reloads pages on engine edits; scene edits hot-update quietly. For a page that never reloads, use `npm run play`.
- Close the browser tabs you open when you finish testing.
- If you split work across several agents, give each its own folder (one scene, or one new activities file) and keep the engine edited by one at a time. Write briefs with exact interfaces, numbers and done criteria; review screenshots yourself before calling it done.

## Ideas for new scenes

A harbour at dusk, a tea garden in spring rain, a night market, a mountain hut, a desert caravan stop, a lighthouse island, a train station in snow, a library, a farm in summer, a koi pond. Same recipe: a light-key day, a painted ground, landmarks per chunk, and 15-30 activities with full arcs.
