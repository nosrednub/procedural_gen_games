// The light (and sound) of being in a tunnel, shared without the modules importing each other:
// tunnel.ts writes it every frame from where the car is in the bore; sky.ts dims the day to the
// lamps' orange (or white) by it, compose.ts lays it on the painted cabin and sweeps each lamp's
// light across it, soundscape.ts muffles the world and lets the roar echo. sky.ts also leaves
// the light outside here (before dimming it), for the lining's daylit ends.
import * as THREE from 'three';

export const tunnelLight = {
  /** 0..1 how far into a tunnel the car is (0 outside, 1 deep inside; it eases at the portals). */
  k: 0,
  /** 0..1 a lamp passing right by the window now (it peaks once per lamp). */
  pulse: 0,
  /** Where that lamp's light falls across the cabin (reference px, from the front at the left to the back at the right). */
  sweep: 672,
  /** The lamps' colour (linear). */
  color: new THREE.Color(1, 0.55, 0.2),
  /** 0..1 the car is under the tunnel's roof (sharp at the portal: rain, snow and drops on the glass stop there). */
  roof: 0,
  /** Which tunnel is writing (its index), or -1. */
  owner: -1,
};

/** The light outside, as the sky set it before any tunnel dimmed it (linear, roughly a white surface's brightness). */
export const outsideLight = new THREE.Color(1, 1, 1);
