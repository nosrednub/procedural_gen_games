# Flow audit (2026-12-01)

The rule: every moving thing comes from somewhere and goes somewhere. Nothing appears from nowhere, vanishes on screen, loops like a stage prop, or piles up with no outcome. In rooms, characters come and go through entrances (doors, a chimney for Santa), never through walls.

Read-only reviewers checked each scene against that rule. These are their findings, most visible first. Line numbers are approximate and drift as files change.

## Cross-cutting causes

- **No stocks:** piles only ever grow up to a cap, and anything brought after that vanishes. Materials never run out and finished goods never leave. The fix is an engine `Stock`: a counted, visible pile you take from and put into. Haulers move goods between stocks and through doors.
- **`visible = false` as an ending:** many activities hide their props and then set `done`. The Director only takes props apart piece by piece when `packUp` is set. Use `packUp`, or have someone carry the thing off.
- **Loop set pieces:** circuits round a fixed centre, `%`-wrapped motion, scripts that loop forever. Make these one-way trips between real places, ending with a purpose.
- **No entrances:** arrivals and departures happen at the view edge, which is a wall in the workshop room.

## Santa's Workshop (being fixed now: stocks, haulers, entrances)

1. **Long belt (`bay.ts` `belt()`):** eight toys on a `%` loop. They appear in the hopper and vanish at the sack, and the sack never fills.
2. **`conveyor` activity:** toys vanish at the belt end, the crate is infinite, and a full sack sits forever.
3. **Gift tags (`more.ts`):** the finished stack vanishes and a new one pops in.
4. **Snow globe and xylophone:** parts appear from nowhere, the xylophone resets to grey, and boxed globes vanish past a cap of 3.
5. **Tree pile of presents:** it only grows, presents vanish past the cap of 14, and nobody takes any away.
6. **Bench work:** a new part-built toy appears without taking any material, and painted toys vanish past the drying rack's cap of 3.
7. **Ladder:** a toy appears in hand at the shelf, the basket caps at 4, and the 5th toy vanishes.
8. **Train set:** track pieces appear and vanish without being carried, and the train circles forever.
9. **Tea party:** the teapot vanishes and the cups fill from nothing.
10. **Mrs. Claus:** the tray and baking sheet vanish, a full tray arrives from nowhere, and the rack cap throws cookies away.
11. **Carrier:** it often starts already holding a load, and the stores it uses have no counts.
12. **Fire:** the log stack never runs down.
13. **Kite:** hidden when reeled in.
14. **Sweeper:** the dust goes nowhere.

**Good patterns:** `wrapStation`, Mrs. Claus's cookies (counts carry through each step), the letters refill, `Hop`/`reveal`/`ShowOff`, and the train cars hopping in and out of their box.

## Gallery

- **Tidy:** made things are hidden or melted after a while, with nobody taking them. Keep melting for snow only.
- **Letter drop:** envelopes appear in hand, and the mailbox never fills or gets emptied.

## Winter Clearing

1. **Photographer:** the tripod pops in at each stop and vanishes when they walk on.
2. **Woodcutter:** the woodpile empties all at once, the log snaps back onto the block, and `firewood-carry` refills the pile instantly. Share one woodpile between the chopper and the carrier.
3. **Ice fishing:** the catch vanishes from the bucket, and fish are hidden mid-air.
4. **Cocoa stand:** cups pop into hands and vanish half the time, and the stand never restocks.
5. **Mail carrier:** the letter vanishes at the door. It needs a mailbox, and someone to collect it.
6. **Campfire:** the roasting stick appears and vanishes, and nobody feeds the fire.
7. **Well:** the bucket and rope appear and vanish. Leave them hanging there.
8. **Bird feeder:** the seed bag vanishes and no birds come. Spawn birds to eat the seed.
9. **Circuits round a fixed centre:** horse ride, dog sled, snowshoe hike, skier, toboggan, jogger, lantern walk. Make them one-way trips between places.
10. **Bird-watcher's flock:** pops in and out mid-screen, then repeats.
11. **Fox and owl:** the fox pounces on nothing, and the owl moves between trees for no reason.
12. **Snow fort and Christmas tree:** fort blocks come from a pile that never shrinks, and bulbs appear on the tree without being carried.
13. **Hockey:** no score or outcome.
14. **Tree haul:** the tree goes into the cabin and is never seen again.

**Good patterns:**
- The snowman.
- The ice sculptor, snow lanterns, and the fort and igloo.
- Deer feeding: the trough fills, then empties as they eat.
- Claus gifts.
- The kite.
- Weather mounds, where the snow blown off one drift builds up another.
- Shrine candles.

## North Pole Village

1. **Hanging lights:** the ladder vanishes at the end.
2. **Market and baker:**
   - The shopper's bag vanishes while it's still in hand.
   - The stall's goods never run out.
   - The baker's loaves vanish at the stall, then reappear.
3. **Delivery sleigh and lane cart:** the presents on board never change, a new present is conjured at each stop, and it's deleted at the doorstep.
4. **Shopkeeper:** the broom is hidden while still in hand, and sweeping leaves no mark.
5. **Ice sculptor:** what's left of the block snaps away at the end.
6. **Loops with no outcome:**
   - `cart`, `listCheck` and `errands`.
   - `carrier`: presents are deleted at the door and conjured at the exit.
   - `shovel`: snow heaps teleport.
7. **`sleighRun` / `mailSort`:** the fallback conjures a present, and the mail pile has no source. Link it to the `mail` activity.
8. **`mail`:** letters vanish at doors.
9. **Feeding:** the hay mound snaps to full, and the hay stack never shrinks.
10. **Skating:** instant reversals at the ends of the canal.
11. **Minor:** a cookie vanishes without being eaten, and the band steps up onto the stage without walking there.

**Good patterns:** `mailSort`, `treeDecorate`, `garlandHang`, the cookies, the shopper who goes home through their own door, and `sleighRun` leaving by the edge of the view.

## Autumn Park

1. **Picnic:** the blanket, food and basket blink out while people still sit there.
2. **Painter:** the easel vanishes. Let the finished painting stay.
3. **Apples:**
   - The ladder and the full basket vanish.
   - Apples pop back onto the tree as cubes.
4. **Pumpkin barrow:** the stall's pumpkins vanish with no buyer, and the barrow arrives full from a patch that doesn't exist.
5. **Dog and leaf:** the leaf is hidden next to the dog.
6. **Minor:**
   - The reader's book, the kite, the ball and the bottle all vanish or appear without anyone moving them.
   - The squirrel's acorns reappear.
   - A finished raked pile has no outcome. Bag it, or have kids jump in it.

**Good patterns:**
- The scarecrow: the straw pile shrinks as it's stuffed. It's the best full flow in the codebase.
- Cider: cups come off a stack that runs down.
- Bulbs: planted mounds stay, and the basket leaves with the gardener.
- Balloons.
- Catch and release.
- Raking from real leaves on the ground.
- Movers that leave by the edge of the view.

## Shallow Reef

1. **Rocks, anemones, seagrass and dens pop in on screen when a creature's activity starts.** `prop()` in `bits.ts` adds them to the chunk's static group, which the Director doesn't build piece by piece. The ground decals also appear instantly.
2. **Clownfish jump up to 3 units after arriving:** their position is computed from the clock, not moved step by step.
3. **Nudibranchs, sea cucumbers and flatfish freeze mid-crawl when their activity ends:** they aren't tagged to swim or crawl away.
4. **Nudibranchs circle an ellipse forever and never graze the algae.**
5. **The manta circles a fixed point.**
6. **The cleaning-station grouper:** shuttles to an "away" point that is still on screen, forever.
7. **The anchor chain hangs from nothing.** Tie it to the boat shadow overhead.
8. **Treasure:**
   - The find pops out of the sand, and digging leaves no hole.
   - A coin can vanish mid-lift.
   - The bag's size snaps.
9. **The chest opens and closes forever,** and nobody takes the gold.
10. **Overhead shadows:** at dawn and dusk they may appear and disappear inside the view. They also have no link to the world below.
11. **Cuttlefish colours and puffer puffs run on timers:** they should react to what's around them. The diver photographs nothing.
12. **Jellyfish drift up to the ceiling and stay there.**
13. **Minor:**
    - The hermit crab's legs snap in and out.
    - The parrotfish's coral never changes.
    - The flatfish loops forever.
    - The turtle rests on bare sand.

**Good patterns:** the hermit crab's shell swap, the lobster's den, garden eels, the anchor, the moray feed, trails that heal, and the fish budget.

## Powder Run (game)

1. **The skier vanishes when caught,** and the beast hugs empty air. Have the beast carry the skier, and let the avalanche bury them as it passes.
2. **Chairlift:**
   - Chairs jump back at every pylon.
   - There's no station at the bottom or the top.
   - The chairs are always empty.
3. **Reindeer herd:** probably released while still on screen. It also bolts from standing with no startle.
4. **Pickups and smashables:**
   - Cones float in the air and vanish when picked up.
   - The snowman and fort vanish when hit. They have an unused `blocks` array made for breaking them apart.
5. **The beast's snack has no outcome:** the picnic stays untouched.
6. **The beast doesn't use its cave.**
7. **The avalanche:**
   - It has no trigger and keeps itself close by snapping forward.
   - A lurch teleports it.
   - Folk caught in its path get no reaction.
8. **Folk that loop:**
   - The photographer never turns to follow you.
   - The snowman builder pumps their arms forever.
   - The cocoa drinkers sip from empty cups.
   - The skaters circle an ellipse, and the waver waves at nothing.
9. **Deer and the dog sled cross through trees.** Make the tree line their way in and out.
10. **The balloon comes from nowhere and floats on forever.**
11. **Glade lights have no source in the world.**
12. **Check:** tall props may pop in at the bottom of the screen.

**Good patterns:**
- Riders who weave round you and hurry away from the avalanche.
- The beast getting smarter each visit.
- Heat from tricks summoning the beast.
- A crash making the avalanche lurch.
- The pool's rule that no obstacle is ever left invisible.
