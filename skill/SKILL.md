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
src/scenes/<id>/  one folder per scene; index.ts default-exports a SceneDef
src/scenes/index.ts  the registry (lazy imports)
```

## Make a new scene

1. Create `src/scenes/<id>/index.ts` exporting `default { title, mood, create }` and add one line to `src/scenes/index.ts`.
2. In `create(seed, opts)`:
   - `installTerrain(seed, amp, scale)` first if you want hills (skip for interiors).
   - `THREE.Scene`, `PixelCamera(elevation)` (58 outdoors, 62-66 for close interiors), `Shared`, a root `World`, `DayCycle(scene, KEYS, extent)`, `Lamps(scene, 6)`.
   - `new Chunks({ parent, cam, shared, seed, noise, lamps, build, pool })`.
   - Each frame: `sky.apply(opts.time)` (the app owns the clock; always read `opts.time`), `sky.follow(cam.target, max(cam.hx, cam.hz) + 18)`, set `shared.night`/`shared.gust`, `lamps.update(night, t, cam.target)`, `chunks.update(dt, t)`, particles.
   - Return `{ scene, camera: cam.camera, view: cam, world, resize, update }`.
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

## Look

- Low internal resolution (about 300 px tall), integer upscale, `image-rendering: pixelated`. Zoom changes world units per pixel, never the pixel size.
- Hard shadows (`BasicShadowMap`) from one directional light; ambient colour fills shadows (blue-violet in snow, warm in autumn). Long low light is most of the charm.
- Flat-shaded Lambert, small palettes, vertex colours for merged scenery. Snap moving things to the pixel lattice with `cam.place(obj, x, z, y)`.
- Don't overfill. A "clearing" scene should be mostly open with forest at the edges; clutter hides the characters. Vary species and shapes rather than adding more of the same.
- Close views (interiors) need per-figure detail (`makeFigure(rng, { detail: true })`: faces, belts, boots, hats) and fuller rooms; far views need clear silhouettes.
- Falling things (leaves) should be real particles that land and deposit where they land; repainting the ground in bands looks jerky.

## Performance rules

- Static scenery: merged per material by the chunk streamer. Use cached `lam(color)` and `boxGeo` (sizes round to 1/32).
- Figures merge their body boxes per part (a person is ~6 draw calls; mark boxes you'll change later with `userData.keep`).
- Fixed light pool (about 6). Adding lights recompiles every material.
- Off-screen chunks are hidden (no draw, no shadow) and their activities pause. Shadow box fitted to the view.
- No per-frame allocations in update loops; reuse vectors.
- Measure: `renderer.info.autoReset = false`, reset per frame, read `render.calls`. A few hundred at normal zoom is healthy; under ~2000 is fine on a laptop.

## Audio

`Mood { scale, roots, bpm, lead, bed, density?, padCutoff?, style? }` per scene. The composer moves through sections, changes key, rotates instruments, follows energy (how much people move), night and weather, and answers cues. Styles apply to any scene: `ambient`, `musicbox`, `groove` (work sounds like taps and knocks are quantised into a soft beat), `lofi`, `drone`. Only one browser tab plays at a time; the dev server is silent unless `?sound`; `?silent` quiets any page.

## Sharing it

- `npm run package` builds the LAST COMMIT (never the working folder) into `artifact/`: the site with relative paths, `page.html` for a claude.ai artifact (content only, no html/head/body), and `pixel-scenes-skill.json` (this skill, zipped in the browser on download because artifacts can't serve .zip).
- Inside an artifact the page keeps its place across republishes (`window.claude.hot` snapshot) and across scene/seed switches (sessionStorage), so viewers aren't thrown back to the start screen. Republish in batches anyway.

## Working on it (and with helpers)

- Use the dev server for work and `npm run play` for enjoying a stable copy.
- Test headless where you can (step `update()` in a script). In a browser, never fly the camera quickly through the world in a visible tab (it strobes); jump in a few steps instead. Close tabs you open.
- If you split work across several agents, give each its own folder (one scene, or one new activities file) and keep the engine edited by one at a time. Write briefs with exact interfaces, numbers and done criteria; review screenshots yourself and commit only what you've seen working.

## Ideas for new scenes

A harbour at dusk, a tea garden in spring rain, a night market with lanterns, a mountain hut, a desert caravan stop, a lighthouse island, a train station in snow, a library, a farm in summer, a koi pond. Same recipe: a light-key day, a painted ground, landmarks per chunk (or one room), and 15-30 activities with full arcs and little moments.
