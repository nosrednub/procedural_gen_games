# Procedural Gen Games

Small living worlds made entirely in code. Every scene, game and screensaver here is built from a **seed**: the same seed always grows the same world, and a new seed grows a new one. Nothing is a prerecorded loop. People, animals, weather and traffic each come from somewhere and go somewhere, so what you see keeps changing the longer you watch.

Everything runs in the browser with [three.js](https://threejs.org/). There are no game engines, downloads or servers.

**Play it:** https://nosrednub.com/procedural_gen_games/

## What the repo is trying to do

- **Calm, endless places.** Worlds stream in as you move, so they never run out. Left alone, they drift like a screensaver.
- **Generated, not authored.** Terrain, trees, buildings, characters, animals, music and stories all come from the seed. The aim is for every seed to feel hand-made.
- **Everything has a flow.** Every moving thing has a reason to be there and an outcome. Characters arrive, do something, and leave; what they make stays behind.
- **Characters with personality.** Characters react when you poke them, and each new pass makes them more generative.
- **One framework, many kinds of world.** Scenes, games and pages plug into one shared engine through a registry, so adding a new one doesn't mean special cases elsewhere.

## The scenes

### Pixel scenes (the scene menu)

Seeded pixel-art dioramas seen from a tilted overhead camera. Each one is rendered small with a limited palette and dithering, then scaled up with crisp square pixels. Generative ambient music plays underneath, and the controls appear when you move the mouse.

| Scene | What it is |
| --- | --- |
| [Winter Clearing](https://nosrednub.com/procedural_gen_games/?scene=winter) | An endless snowy woodland: clearings, frozen lakes, creeks, cabins, kids building snowmen. |
| [Autumn Park](https://nosrednub.com/procedural_gen_games/?scene=fall) | An endless park in late October: maple and birch groves, ponds, benches, gazebos. |
| [North Pole Village](https://nosrednub.com/procedural_gen_games/?scene=village) | A whole village laid out fresh for each seed: the square, neighbourhoods, shops, farms. |
| [Santa's Workshop](https://nosrednub.com/procedural_gen_games/?scene=workshop) | One cosy timber room where elves make, paint, test and wrap toys. |
| [Shallow Reef](https://nosrednub.com/procedural_gen_games/?scene=seafloor) | A warm, shallow seabed with dancing light, kelp and passing creatures. |

The scene menu is at the [main page](https://nosrednub.com/procedural_gen_games/). Add `&seed=7` (any number) to any link for a particular world.

### Road Trip

**[Road Trip](https://nosrednub.com/procedural_gen_games/roadtrip.html)**: the back seat of the family car on an endless drive through the country.

- You are a child in the back seat, on the right or the left (choose on the title card, or add `&side=left`), with your hand out of the window riding the lines going by, or drawing in the fog on the glass when the window is up. The car keeps to the right-hand side of the road from either seat.
- **Everything can be changed as you ride**, on the child's tablet: press P, or the tablet in the pocket of the seat in front, or the corner button on a phone. "You and the car" has the seat, the skin, the clothes, the thing in the hand, the car and its paint. "The trip" has the hour, the length of a day, the weather and the season, which change at once, and a new trip: a special trip, a part of the world, a landscape, more towns, railways or tunnels, a new world or this one again, and a link to it. "Settings" has pixel art, the picture's quality, the sound, the words and the camera hand. The title card has most of it too.
- "You and the car" on the title card (beside the seats) chooses the child's skin, the top (T-shirt, long sleeves, stripes, jumper, rain jacket) and its colour, the car (family wagon, little round car, camper van; each with an inside of its own) and its paint; "As it comes" leaves them to the seed, and the sleeve to the weather the trip starts in. Remembered on the device, also in the address: `&skin=1..10 &sleeve=jumper &cloth=navy &car=round &paint=yellow`.
- The child can hold something out of the window for the wind to play with: a pinwheel that whirrs with the car, slows edge on and rocks to a stop when the car does, or a long ribbon on a stick that streams, ripples and draws what the hand draws, and hangs down when the car stands, or a bubble wand (little ones in a stream at speed, big ones when the car goes slowly, frozen ones on the moon), dipped again in its pot now and then. They are kept in the door's pocket, come in as the window goes up, and stand in the window when you step outside. G, the pinwheel button on a phone, "In the hand" on the title card, or `&hold=pinwheel`, `&hold=ribbon`, `&hold=bubbles`.
- There are sixteen landscapes (farmland, prairie, pine woods, lakeside, coast, desert, canyon, mountain pass, vineyards, rice terraces, bamboo groves and more) in regions from New England to the Alps and southern China. Each has its own geology, towns, trains, tunnels, bridges, traffic, wildlife and weather through day and night.
- Three special trips leave the open road: under the mountain (`?trip=cavern`), under the sea (`?trip=sea`) and on the moon (`?trip=moon`), chosen on the title card or on the tablet.
- **Ride along** is a screensaver: the hand moves on its own. **Play** scores you for staying on the line.

This one is full 3D at full resolution, with a pixel look you can switch on (K).

Controls (keyboard; on a phone, drag a finger to move the hand and use the corner button for the rest):

| Key | What it does |
| --- | --- |
| Arrow keys | Move the hand (in Ride along, take it over from the autopilot) |
| Q / E | Tilt the hand down / up into the wind (it dives or climbs; drag up or down on a phone) |
| F | Turn the palm to the wind |
| Z / X / C / V | Point / turn the hand over / make a fist / wave |
| Space | Pinch, or grip a rail |
| G | The next thing to hold out of the window, then an empty hand |
| L | Look down at your feet |
| O | Step outside the car |
| N | Next landscape |
| P | The tablet, or put it away (arrow keys and Enter go everywhere on it) |
| M | The map |
| R | Radio: music or stories |
| H | Your own hand, on camera, moves the child's (on or off) |
| K | Pixel-art look on or off |
| Esc | Back to the title card |

**Camera control** (H, or the switch on the title card and in the tablet's settings): hold a hand up to your webcam and the child's hand follows it, with your wrist and every finger. A pinch, fist, point, wave, spread hand or upturned palm made on camera counts in Play as its key does. Hold a fist for a second and the menu opens: point at a button and pinch to choose it; hold a fist again, or click Close, to put it away. The picture stays on your device and is never shown, saved or sent; the hand tracker (MediaPipe) is downloaded from Google and jsDelivr the first time you turn it on. It is off on every visit until you turn it on, and Esc back to the title card turns the camera off.

On a phone it can be added to the home screen, and once visited it works offline.

### Powder Run

**[Powder Run](https://nosrednub.com/procedural_gen_games/ski.html)**: an endless downhill ski run with an avalanche at your heels and, if you get too good, a yeti. The mountain, skiers on the hill and secrets to find are all generated.

### Twelve Little Scenes

**[Twelve Little Scenes](https://nosrednub.com/procedural_gen_games/gallery.html)**: an advent calendar of tiny living Christmas dioramas. All twelve boxes run at once in one pixel frame; click one to open it large.

### All Screens

**[All Screens](https://nosrednub.com/procedural_gen_games/screens.html)**: a screensaver that spreads one world across every monitor you have, so people and weather walk from screen to screen. It needs Chrome or Edge (the Window Management API) and fills a single screen elsewhere.

## Running it locally

```bash
npm install
npm run dev
```

Then open http://localhost:5180. The dev server stays quiet unless `?sound` is in the URL.

Other commands:

- `npm run typecheck`: type-checks the TypeScript.
- `npm run package`: builds the last commit into `artifact/site`, the same build the website uses.
- `npm run play`: builds the last commit and serves it on port 5200.
- `npm test`: the automated checks (Playwright, in a hidden browser): every page loads without errors; Road Trip's title card, Ride along and Play; the hand's gestures, arrow keys, touch drag and the wind; camera control (with a made-up hand, never a real camera); the arm's joint limits; sitting on the left; driving on the right from either seat; the special trips; the tablet, with every option on it; the animals; same seed, same world; the offline cache. `PW_PORT=5201 npm test` runs them on another port.

Useful URL options: `seed`, `scene`, `time` (0 to 1, frozen time of day), `silent` (no sound), `still` (no idle drift).

## How it's laid out

```
index.html, roadtrip.html, ski.html, gallery.html, screens.html   one page each
src/engine/          the shared engine: pixel pipeline, world, terrain, chunks, director, audio
src/scenes/<name>/   one folder per pixel scene; src/scenes/index.ts is the registry
src/games/roadtrip/  Road Trip
src/games/ski/       Powder Run
src/gallery/         Twelve Little Scenes
skill/               a guide for building new scenes with this engine
saver/               a native macOS screensaver wrapper (optional)
scripts/             packaging
```

To add a scene, make `src/scenes/<id>/index.ts` and add it to `src/scenes/index.ts`. To add a page, add its `.html` at the root and add it to the same registry. The build picks up every root `.html` file on its own.

## Publishing

Every push to `main` builds the site, runs the automated checks on several GitHub machines at once (desktop Chrome, Chrome as a phone, and Safari's engine as an iPhone), and only if they all pass publishes it to GitHub Pages (`.github/workflows/pages.yml`). It's live about 10 to 15 minutes after the push. Pull requests run the same checks without publishing.
