// The air round the car as the child's hand out of the window feels it, beyond the car's own speed and
// the weather's wind (hand3d.ts aero has those):
// - the bow wave of a vehicle going by: the air shoved ahead of a truck's nose pushes the hand away
//   and back, then the low pressure along its side and the wake behind it pull it in, a buffet that
//   grows with the closing speed squared and the vehicle's size and falls off with how far across the
//   road it passes (oncoming traffic is across the road from the right seat, and in the next lane by
//   the child's own window from the left one: lane.ts; a car pulled onto our shoulder is close);
// - a tunnel: the walls close round the car, the crosswind goes and the air churns off them;
// - a bridge: out over the water or the valley, the crosswind is stronger and gustier.
// Read only: the traffic is traffic.ts's own list (window.__rtTraffic.road, as soundscape.ts reads it).
import { lane } from './lane';

/** What the air needs of a vehicle on the road (traffic.ts Veh). */
interface Veh {
  kind: string;
  s: number;
  d: number;
  v: number;
  dir: number;
  len: number;
}

/** How far out from our lane's middle the hand is (m, + toward the child's side of the road): the car's half-width and the arm. */
const HAND_OUT = 0.3 + 1.05;
/** How big each kind of vehicle is to the air (a car 1). */
const SIZE: Partial<Record<string, number>> = { semi: 2.1, truck: 1.7, bus: 1.9, schoolbus: 1.9, camper: 1.6, van: 1.2, minivan: 1.1, pickup: 1.05, suv: 1.05, microvan: 0.85, moto: 0.3, scooter: 0.25 };

export interface AirNow {
  /** The bow wave's push on the hand now (N, + away from the car and back along it, − drawn in). */
  buffet: number;
  /** 0..1 in a tunnel, and out on a bridge (eased). */
  tunnel: number;
  bridge: number;
  /** 0..1 it is water, not air (a trip under the sea). */
  water: number;
  /** 0..1 things weigh little and there is no air (a trip on the moon): nothing blows, and the hand floats up. */
  rise: number;
}

export class HandAir implements AirNow {
  buffet = 0;
  tunnel = 0;
  bridge = 0;
  water = 0;
  rise = 0;
  /** The bow wave's strongest push lately (0..1), for the sound and the tests. */
  gust = 0;

  /**
   * `s` the car's distance along the road (m) and `v` its speed (m/s); `tunnelK` 0..1 under a tunnel's
   * roof (tunnel-light.ts); `onBridge` the car is on a bridge's deck.
   */
  update(dt: number, s: number, v: number, tunnelK: number, onBridge: boolean): void {
    const road = (globalThis as unknown as { __rtTraffic?: { road?: Veh[] } }).__rtTraffic?.road;
    let f = 0;
    const handD = lane.d + HAND_OUT;
    if (road)
      for (const o of road) {
        // Along the road from the hand (m, + ahead of it), and across (m).
        const x = o.s - s;
        if (x > 60 || x < -60) continue;
        const across = Math.abs(o.d - handD);
        const closing = v - o.dir * o.v;
        if (Math.abs(closing) < 1) continue;
        const size = SIZE[o.kind] ?? 1;
        const sig = 2.5 + 0.25 * o.len;
        // A pressure pulse as the nose comes past (out and back), then the side's and the wake's pull in.
        const u = (x - Math.sign(closing) * 0.5 * o.len) / sig;
        const pulse = u * Math.exp(-0.5 * u * u) * Math.sign(closing);
        f += 0.0028 * size * closing * closing * pulse / (1 + (across / 2.2) ** 2);
      }
    this.buffet = f;
    this.gust = Math.max(Math.min(1, Math.abs(f) / 1.2), this.gust - dt * 1.5);
    const ease = (a: number, b: number, r: number) => a + (b - a) * Math.min(1, dt * r);
    // (Under water a lamp's light is a tunnel's, but not its churn.)
    this.tunnel = ease(this.tunnel, Math.min(1, Math.max(0, tunnelK)) * (1 - this.water), 3);
    this.bridge = ease(this.bridge, onBridge ? 1 : 0, 1.2);
  }
}
