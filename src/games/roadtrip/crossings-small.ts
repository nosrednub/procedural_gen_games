// The small crossings, over a creek: a humpless old stone arch, a short concrete
// slab with a bridge rail, a timber trestle, and an embankment with a culvert
// under guard rails. Each returns the line its rail or coping makes for the hand.
import { ROAD, WATER } from './route';
import { B, BridgeGuide, Style, DECK, v3, Z, X } from './crossings-lib';
import { K } from './crossings-paint';

/** Stone arch: a semi-elliptical barrel between spandrel walls, a dressed ring, a coping. */
const stoneArch: Style = {
  name: 'stone arch',
  limit: 8,
  warn: true,
  build(b: B): BridgeGuide {
    const a = b.half * 0.74;
    const crown = -1.05;
    const rise = Math.min(a * 0.85, 4.1);
    const spring = crown - rise;
    const arch = (x: number) => (Math.abs(x) >= a ? spring : spring + rise * Math.sqrt(1 - (x / a) ** 2));
    const zo = DECK.z1 + 0.15;
    const zi = DECK.z0 - 0.15;
    const wall = 0.55;
    const top = 0.85;
    b.slices(2.2, (xa, xb) => {
      const m = (xa + xb) / 2;
      if (Math.abs(m) < a) {
        // The barrel and its fill, the spandrel walls above the ring, a dressed ring round the opening.
        const lo = Math.max(xa, -a);
        const hi = Math.min(xb, a);
        b.stone.column(lo, hi, 0.55, arch, () => -0.05, zi, zo, 0, false, true);
        for (const [z0, z1] of [[zo - wall, zo], [zi, zi + wall]] as const) {
          b.stone.column(lo, hi, 0.55, arch, () => top, z0, z1, 0, true, false);
          const out = z1 === zo ? 0.07 : -0.07;
          b.stone.column(lo, hi, 0.55, arch, (x) => arch(x) + 0.5, Math.min(z1, z1 + out), Math.max(z1, z1 + out), 1);
        }
        if (!b.far) b.stone.box(xa, xb, top, top + 0.12, zo - wall - 0.06, zo + 0.06, 1), b.stone.box(xa, xb, top, top + 0.12, zi - 0.06, zi + wall + 0.06, 1);
      } else {
        // Solid abutment masonry down to the bank, wing walls running off along the road.
        const bottom = Math.min(b.bottom(m), -2.5);
        b.stone.box(xa, xb, bottom, -0.05, zi, zo);
        b.stone.box(xa, xb, -0.05, top, zi, zi + wall);
        b.stone.box(xa, xb, -0.05, top, zo - wall, zo);
        b.stone.box(xa, xb, top, top + 0.12, zi - 0.06, zi + wall + 0.06, 1);
        b.stone.box(xa, xb, top, top + 0.12, zo - wall - 0.06, zo + 0.06, 1);
      }
    });
    // The arch springs from the water's edge: a stone footing at each side.
    b.joints((x, _m, end) => {
      if (end) {
        const dir = x < 0 ? -1 : 1;
        if (!b.far) for (const z of [zo, zi]) b.stone.box(Math.min(x + dir * 6, x + dir * 14), Math.max(x + dir * 6, x + dir * 14), Math.min(b.bottom(x), -2.5) + 1.2, top - 0.2, z - 0.28, z + 0.28);
      }
    });
    return { z: zo - wall / 2, y: () => top + 0.12 };
  },
};

/** A short concrete slab bridge: a thin deck, a kerb, and a post-and-rail bridge rail (or a solid barrier). */
const slab: Style = {
  name: 'slab',
  limit: 13,
  build(b: B): BridgeGuide {
    const barrier = b.rng.chance(0.4);
    const t = 0.5;
    b.slices(4, (xa, xb) => {
      b.slab(xa, xb, t);
      // The deck's edge: a lip below, so it reads as a slab with a fascia.
      b.conc.box(xa, xb, -t - 0.12, -t, DECK.z0, DECK.z0 + 0.2);
      b.conc.box(xa, xb, -t - 0.12, -t, DECK.z1 - 0.2, DECK.z1);
      for (const z of [DECK.z1 - 0.1, DECK.z0 + 0.1]) {
        if (barrier) b.parapet(xa, xb, z, 0.34, 0.85);
        else {
          b.conc.box(xa, xb, 0, 0.22, z - 0.18, z + 0.18);
          b.postRail(xa, xb, z, 1.1, 2);
        }
      }
    });
    b.joints((x, m, end) => {
      if (end) b.abutment(x, m === 0 ? -1 : 1, 'conc', DECK.z0 - 0.3, DECK.z1 + 0.3);
      else {
        // A long creek bridge sits on a pair of round piers.
        const bottom = b.bottom(x);
        for (const z of [DECK.z0 + 1.2, DECK.z1 - 1.2, (DECK.z0 + DECK.z1) / 2]) {
          b.conc.prism(x, z, 0.4, bottom, -0.6, 8);
        }
        b.conc.box(x - 0.55, x + 0.55, -0.6, -0.5, DECK.z0, DECK.z1);
      }
    });
    // A centre pier when it's a long one.
    if (b.length > 17 && b.nSpans === 1) {
      const x = 0;
      if (b.ownX(x)) {
        const bottom = b.bottom(x);
        for (const z of [DECK.z0 + 1.2, DECK.z1 - 1.2, (DECK.z0 + DECK.z1) / 2]) b.conc.prism(x, z, 0.42, bottom, -0.6, 8);
        b.conc.box(x - 0.55, x + 0.55, -0.62, -0.5, DECK.z0, DECK.z1);
      }
    }
    return { z: DECK.z1 - 0.1, y: () => (barrier ? 0.95 : 1.1) };
  },
};

/** A timber trestle: pile bents with a cap, sway braces, timber kerbs and a rustic two-rail fence. */
const trestle: Style = {
  name: 'trestle',
  limit: 6.5,
  warn: true,
  build(b: B): BridgeGuide {
    const bay = 4.2;
    const zs = [DECK.z0 + 0.6, DECK.z0 + 3.2, DECK.z1 - 3.2, DECK.z1 - 0.6];
    const nB = Math.max(2, Math.round(b.length / bay));
    const bx = (i: number) => -b.half + (i * b.length) / nB;
    const rail = 1.0;
    for (let i = 0; i <= nB; i++) {
      const x = bx(i);
      if (!b.ownX(x)) continue;
      const bottom = b.bottom(x);
      const end = i === 0 || i === nB;
      if (end) {
        // A crib wall of horizontal timber at each end.
        const dir = i === 0 ? -1 : 1;
        b.wood.box(Math.min(x, x + dir * 1.2), Math.max(x, x + dir * 1.2), Math.min(bottom, -2.5), -0.1, DECK.z0 - 0.2, DECK.z1 + 0.2, 1);
        continue;
      }
      // Piles, the outer pair raking out; a cap across the top; a sway brace each way.
      zs.forEach((z, k) => {
        const outer = k === 0 || k === zs.length - 1;
        const zb = z + (outer ? (k === 0 ? -0.8 : 0.8) : 0);
        b.wood.beam(v3(x, bottom, zb), v3(x, -0.45, z), X, 0.34, 0.34, 0, 0, bottom);
      });
      b.wood.beam(v3(x, -0.55, DECK.z0 - 0.1), v3(x, -0.55, DECK.z1 + 0.1), X, 0.4, 0.34, 0, 0, 0);
      if (!b.far) {
        const mid = Math.max(bottom + 1.2, WATER - 1.5);
        b.wood.beam(v3(x, -0.6, zs[0] - 0.1), v3(x, mid, zs[2] + 0.05), X, 0.2, 0.12, 0, 0, 0);
        b.wood.beam(v3(x, -0.6, zs[3] + 0.1), v3(x, mid, zs[1] - 0.05), X, 0.2, 0.12, 0, 0, 0);
        // Longitudinal braces to the next bent on the outer piles.
        if (i < nB - 1) {
          const xn = bx(i + 1);
          for (const z of [zs[0], zs[3]]) {
            b.wood.beam(v3(x, -0.7, z + (z > 0 ? 0.12 : -0.12)), v3(xn, mid, z + (z > 0 ? 0.12 : -0.12)), Z, 0.2, 0.1, 0, 0, 0);
            b.wood.beam(v3(xn, -0.7, z + (z > 0 ? 0.12 : -0.12)), v3(x, mid, z + (z > 0 ? 0.12 : -0.12)), Z, 0.2, 0.1, 0, 0, 0);
          }
        }
      }
    }
    b.slices(bay, (xa, xb) => {
      // Stringers and the plank deck (paved over by the road): a timber fascia below, a kerb and rail above.
      b.wood.box(xa, xb, -0.5, -0.05, DECK.z0, DECK.z1, 1);
      b.conc.box(xa, xb, -0.05, 0, DECK.z0, DECK.z1);
      for (const z of [DECK.z1 - 0.15, DECK.z0 + 0.15]) {
        b.wood.box(xa, xb, 0, 0.28, z - 0.17, z + 0.17, 0);
        if (!b.far) {
          for (let p = Math.ceil(xa / 2.1) * 2.1; p < xb - 1e-6; p += 2.1) b.wood.box(p - 0.1, p + 0.1, 0.28, rail, z - 0.1, z + 0.1, 0);
          b.wood.box(xa, xb, rail * 0.5, rail * 0.5 + 0.14, z - 0.05, z + 0.05, 0);
        }
        b.wood.box(xa, xb, rail, rail + 0.15, z - 0.09, z + 0.09, 0);
      }
    });
    return { z: DECK.z1 - 0.15, y: () => rail + 0.075 };
  },
};

/** An embankment carrying the road over the creek, a culvert through it, galvanised guard rails along the top. */
const culvert: Style = {
  name: 'culvert',
  limit: 14,
  build(b: B): BridgeGuide {
    const zo = DECK.z1 + 1.4;
    const zi = DECK.z0 - 1.4;
    const open = 1.9 + b.rng.range(0, 0.8);
    b.slices(5, (xa, xb) => {
      const m = (xa + xb) / 2;
      const bottom = Math.min(b.bottom(m), -3);
      b.stone.box(xa, xb, bottom, 0, zi, zo, 2);
      // Gravel shoulder on top, then the guard rails.
      b.conc.box(xa, xb, -0.04, 0, DECK.z0, DECK.z1);
      b.wbeam(xa, xb, DECK.z1 + 0.35, 1);
      b.wbeam(xa, xb, DECK.z0 - 0.35, -1);
    });
    // The headwalls and the dark mouth, either side; the guard rails run on past the ends and flare.
    if (b.ownX(0)) {
      for (const [z, n] of [[zo, 1], [zi, -1]] as const) {
        const zz = z + n * 0.02;
        b.conc.box(-open - 0.7, open + 0.7, Math.min(b.bottom(0), -3), -0.35, Math.min(z, z + n * 0.4), Math.max(z, z + n * 0.4));
        // The opening: a flat arch, dark.
        const top = WATER + 0.15 + open * 0.9;
        const y0 = WATER - 2.5;
        const arch = (x: number) => top + (open > 0 ? 0 : 0) - ((x / open) ** 2) * 0.9;
        const q = (x: number, y: number) => v3(x, y, zz + n * 0.38);
        const nn = v3(0, 0, n);
        const pts: [number, number][] = [];
        for (let k = 0; k <= 8; k++) {
          const x = -open + (2 * open * k) / 8;
          pts.push([x, arch(x)]);
        }
        for (let k = 0; k < 8; k++) {
          const [xa, ya] = pts[k];
          const [xb, yb] = pts[k + 1];
          b.dark.quad([q(xa, y0), q(xb, y0), q(xb, yb), q(xa, ya)], nn, [0, 0, 1, 0, 1, 1, 0, 1]);
        }
      }
    }
    b.joints((x, _m, end) => {
      if (!end) return;
      const dir = x < 0 ? -1 : 1;
      b.wbeam(Math.min(x, x + dir * 24), Math.max(x, x + dir * 24), DECK.z1 + 0.35, 1);
      b.wbeam(Math.min(x, x + dir * 24), Math.max(x, x + dir * 24), DECK.z0 - 0.35, -1);
    });
    void ROAD;
    void K;
    return { z: DECK.z1 + 0.35, y: () => 0.65, from: -b.half - 24, to: b.half + 24 };
  },
};

export const SMALL: Style[] = [stoneArch, slab, trestle, culvert];
