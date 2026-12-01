// The chairlift's clockwork. One global phase P = t * speed / PYLON_GAP drives
// every pylon, so a chair leaving one span arrives exactly where the next span
// starts: no jumps at the pylons. Up chairs (left cable) and down chairs (right)
// are 12 m apart. At the first and last pylon of a lift a station wraps the
// chairs round a bullwheel; one chair is always in the station and slows to a
// stop-and-go crawl there while riders walk out of the door and sit down (bottom),
// or stand up and walk into the door (top). Whether a chair carries someone is
// a function of its number, so it does not change between pylons.
import * as THREE from 'three';
import { lam } from '../../engine/kit';
import { PYLON_GAP, LiftParts, LIFT_BOTTOM, LIFT_TOP, LIFT_BELOW_TOP, CABLE_Y, STATION_Y } from './props';

const SPEED = 1.4;
const PI = Math.PI;
const COATS = [0xd8453c, 0x3a6aa8, 0xffd24a, 0x3f8a52, 0xff8a3a, 0xb06ad8, 0x2f2f3a, 0xf2f2f8];
const SLOPE = Math.atan((CABLE_Y - STATION_Y) / PYLON_GAP);

const frac = (v: number) => v - Math.floor(v);
const mix = (n: number, seed: number) => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(seed + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
};
const rides = (id: number, seed: number) => mix(id, seed) < 0.6;
const coatOf = (id: number, seed: number) => COATS[Math.floor(mix(id, seed + 7) * COATS.length)];

function setCoat(g: THREE.Object3D, id: number, seed: number) {
  const c = g.userData.coat as THREE.Mesh;
  const m = lam(coatOf(id, seed));
  if (c.material !== m) c.material = m;
}

/** Lay a pooled pylon out for its place in its lift. m = span from the bottom, M = top pylon's span. */
export function configurePylon(o: THREE.Object3D, flags: number, m: number, M: number, seed: number, outward: number): void {
  const L = o.userData.lift as LiftParts;
  L.flags = flags;
  L.m = m;
  L.M = M;
  L.seed = seed;
  const station = (flags & (LIFT_BOTTOM | LIFT_TOP)) !== 0;
  L.tower.visible = !station;
  L.station.visible = station;
  L.loop.visible = station;
  L.walker.g.visible = false;
  // The station house stands on the outward side (away from the run); its door faces the wheel.
  L.house.position.x = outward * 4.8;
  L.house.rotation.y = outward < 0 ? PI : 0;
  L.seed = seed;
  L.out = outward;
  // Spans that run down into a station slope their cables.
  L.wire.position.y = 0;
  L.wire.rotation.x = 0;
  if (flags & LIFT_BOTTOM) {
    L.wire.position.y = STATION_Y;
    L.wire.rotation.x = SLOPE;
  } else if (flags & LIFT_BELOW_TOP) {
    L.wire.position.y = CABLE_Y;
    L.wire.rotation.x = -SLOPE;
  } else L.wire.position.y = CABLE_Y;
}

/** Height of the cable at u (0 at this pylon, 1 at the one uphill). */
function cableY(flags: number, u: number): number {
  if (flags & LIFT_BOTTOM) return STATION_Y + (CABLE_Y - STATION_Y) * u;
  if (flags & LIFT_BELOW_TOP) return CABLE_Y - (CABLE_Y - STATION_Y) * u;
  return CABLE_Y;
}

export function updatePylon(o: THREE.Object3D, t: number): void {
  const L = o.userData.lift as LiftParts;
  const P = (t * SPEED) / PYLON_GAP;
  const { flags, m, M, seed } = L;
  const station = (flags & (LIFT_BOTTOM | LIFT_TOP)) !== 0;
  // The span above this pylon (the top station has none).
  if (!(flags & LIFT_TOP)) {
    for (let i = 0; i < 4; i++) {
      const up = i < 2;
      const ph = (i & 1) * 0.5;
      const u = up ? frac(P + ph) : frac(-P + ph);
      const c = L.chairs[i];
      c.position.set(up ? -1.5 : 1.5, cableY(flags, u), -u * PYLON_GAP);
      if (up) {
        const id = Math.floor(P + ph) - m;
        const r = L.riders[i];
        const on = rides(id, seed);
        // Riders get off at the top, so every chair that reaches it still carries them.
        if (r.visible !== on) r.visible = on;
        if (on) setCoat(r, id, seed);
      }
    }
  }
  if (!station) return;
  // The station: the chair wrapping round the wheel, and the rider boarding or leaving it.
  const n = Math.floor(P * 2);
  const w = frac(P * 2);
  const bottom = (flags & LIFT_BOTTOM) !== 0;
  const a = w * PI;
  const loop = L.loop;
  const wk = L.walker;
  if (bottom) {
    loop.position.set(1.5 * Math.cos(a), STATION_Y, 1.5 * Math.sin(a));
    loop.rotation.y = 0;
    const id = Math.ceil((n + 1) / 2);
    const on = rides(id, seed);
    // Sits down at w = 0.62; before that the walker is crossing from the door.
    L.loopRider.visible = on && w > 0.62;
    if (on) setCoat(L.loopRider, id, seed);
    if (on && w > 0.04 && w <= 0.62) {
      const k = (w - 0.04) / 0.58;
      const bx = 1.5 * Math.cos(0.62 * PI);
      const bz = 1.5 * Math.sin(0.62 * PI);
      wk.g.visible = true;
      const dx = L.out * 2.6;
      wk.g.position.set(dx + (bx - dx) * k, 0, bz * k);
      wk.g.rotation.y = Math.atan2(bx - dx, bz);
      wk.legL.rotation.x = Math.sin(t * 7) * 0.6;
      wk.legR.rotation.x = -Math.sin(t * 7) * 0.6;
      setCoat(wk.g, id, seed);
    } else wk.g.visible = false;
  } else {
    // Top: chairs arrive on the up cable and wrap uphill round the wheel to the down cable.
    loop.position.set(-1.5 * Math.cos(a), STATION_Y, -1.5 * Math.sin(a));
    loop.rotation.y = 0;
    const id = Math.ceil(n / 2) - M;
    const on = rides(id, seed);
    L.loopRider.visible = on && w < 0.28;
    if (on) setCoat(L.loopRider, id, seed);
    if (on && w >= 0.28 && w < 0.9) {
      // Steps off and walks to the door in the back wall.
      const k = (w - 0.28) / 0.62;
      const sx = -1.5 * Math.cos(0.28 * PI);
      const sz = -1.5 * Math.sin(0.28 * PI);
      wk.g.visible = true;
      const dx = L.out * 2.6;
      wk.g.position.set(sx + (dx - sx) * k, 0, sz * (1 - k));
      wk.g.rotation.y = Math.atan2(dx - sx, -sz);
      wk.legL.rotation.x = Math.sin(t * 7) * 0.6;
      wk.legR.rotation.x = -Math.sin(t * 7) * 0.6;
      setCoat(wk.g, id, seed);
    } else wk.g.visible = false;
  }
}
