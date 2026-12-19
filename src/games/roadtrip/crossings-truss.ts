// The truss bridges. The camelback pony truss (a low polygonal top chord over every
// span, its top chord the hand's line, built node for node from `route.bridgeY`),
// and the tall through truss of the reference photograph: Warren diagonals with
// posts, overhead sway bracing, portals, a guard rail inside; the hand rides the
// diagonals' zig-zag.
import { ROAD } from './route';
import { clamp } from '../../engine/rng';
import { B, BridgeGuide, Style, v3, X, Z } from './crossings-lib';
import { K, W } from './crossings-paint';

const PANELS = 5;
const CHORD_DEP = 0.4;
const BOTTOM_Y = 0.15;

const pony: Style = {
  name: 'pony truss',
  limit: 11,
  warn: true,
  build(b: B): BridgeGuide {
    const { c, r, rng, far, main, fine, conc, zR, zL } = b;
    const ps = c.span / PANELS;
    const N = Math.round((c.s1 - c.s0) / ps);
    const nodeX = (k: number) => -b.half + k * ps;
    const topY = (k: number) => (k % PANELS === 0 ? c.low : r.bridgeY(c, Math.min(c.s0 + k * ps, c.s1 - 1e-6))!);
    b.slices(ps, (xa, xb, k) => {
      const p = k % PANELS;
      const ya = topY(k);
      const yb = topY(k + 1);
      for (const [z, inward] of [[zR, -1], [zL, 1]] as const) {
        // Top chord: centred exactly on the guide line. Bottom chord at the deck.
        main.beam(v3(xa, ya, z), v3(xb, yb, z), Z, W.riveted, CHORD_DEP, K.riveted, K.edge, xa);
        main.beam(v3(xa, BOTTOM_Y, z), v3(xb, BOTTOM_Y, z), Z, 0.3, CHORD_DEP + 0.02, K.riveted, K.edge, xa + 0.05);
        const diag = (x0: number, y0: number, x1: number) => main.beam(v3(x0, y0 - 0.1, z), v3(x1, BOTTOM_Y + 0.12, z), Z, W.laced, 0.28, K.laced, K.edge, rng.range(0, 3));
        if (p <= 2) diag(xa, ya, xb);
        if (p >= 2) diag(xb, yb, xa);
        const post = (xp: number, yp: number, joint: boolean) =>
          joint ? main.beam(v3(xp, -0.05, z), v3(xp, yp + 0.17, z), Z, 0.36, CHORD_DEP + 0.04, K.riveted, K.edge, 0.3) : main.beam(v3(xp, BOTTOM_Y + 0.15, z), v3(xp, yp - 0.15, z), Z, W.laced, 0.3, K.laced, K.edge, rng.range(0, 3));
        post(xa, ya, p === 0);
        if (k === N - 1) post(xb, yb, true);
        if (!far) {
          for (const side of [1, -1]) {
            const zz = z + side * (CHORD_DEP / 2 + 0.03);
            fine.beam(v3(xa - W.gusset / 2, ya - 0.12, zz), v3(xa + W.gusset / 2, ya - 0.12, zz), Z, W.gusset, 0.025, K.gusset, K.edge, 0);
            fine.beam(v3(xa - W.gusset / 2, 0.33, zz), v3(xa + W.gusset / 2, 0.33, zz), Z, W.gusset, 0.025, K.gusset, K.edge, 0);
            if (k === N - 1) {
              fine.beam(v3(xb - W.gusset / 2, yb - 0.12, zz), v3(xb + W.gusset / 2, yb - 0.12, zz), Z, W.gusset, 0.025, K.gusset, K.edge, 0);
              fine.beam(v3(xb - W.gusset / 2, 0.33, zz), v3(xb + W.gusset / 2, 0.33, zz), Z, W.gusset, 0.025, K.gusset, K.edge, 0);
            }
          }
          const zc = z + inward * 0.45;
          conc.box(xa, xb, 0, 0.2, Math.min(zc, zc + inward * 0.3), Math.max(zc, zc + inward * 0.3));
          const zr = zc + inward * 0.12;
          fine.beam(v3(xa, 0.2 + W.lattice / 2, zr), v3(xb, 0.2 + W.lattice / 2, zr), Z, W.lattice, 0.03, K.lattice, K.edge, xa);
          main.beam(v3(xa, 1.04, zr), v3(xb, 1.04, zr), Z, 0.08, 0.12, K.plain, K.edge, xa);
        }
      }
      conc.box(xa, xb, -0.26, 0.0, zL - 0.45, zR + 0.45);
      main.beam(v3(xa, -0.55, zL - 0.3), v3(xa, -0.55, zR + 0.3), X, 0.58, 0.22, K.plain, K.edge, 0);
      if (!far) for (const z of [zR + 0.42, zL - 0.42]) main.beam(v3(xa, -0.42, z), v3(xb, -0.42, z), Z, 0.34, 0.14, K.riveted, K.edge, xa);
    });
    void nodeX;
    b.joints((x, _m, end) => {
      if (!far) main.box(x - 0.16, x + 0.16, 0.025, 0.045, ROAD.far - 0.2, ROAD.near + 1.4, K.plate);
      if (!end) {
        b.pier(x, -0.85, zL - 0.2, zR + 0.2, 0.6, 0.85);
        conc.box(x - 0.85, x + 0.85, -0.85, -0.6, zL - 1.0, zR + 1.0);
        for (const z of [zR, zL]) main.box(x - 0.3, x + 0.3, -0.6, -0.3, z - 0.3, z + 0.3, K.plain);
      } else b.abutment(x, x < 0 ? -1 : 1, 'conc', zL - 1.4, zR + 1.4);
    });
    return { z: zR, y: (x) => r.bridgeY(c, clamp(c.s + x, c.s0, c.s1)) };
  },
};

/** The tall through truss: Warren diagonals between posts, a guard rail inside, sway bracing across the top. */
const through: Style = {
  name: 'through truss',
  limit: 9,
  warn: true,
  build(b: B): BridgeGuide {
    const { c, rng, far, main, fine, conc, zR, zL } = b;
    const H = rng.range(4.9, 5.8);
    const yb = 0.35;
    const q = c.span / rng.pick([4, 5, 6] as const);
    const nSp = b.nSpans;
    const hump = rng.chance(0.4) ? rng.range(0.4, 0.9) : 0;
    // Top height at a panel point: a gentle polygonal arch over each span when `hump` > 0.
    const top = (x: number) => {
      const u = ((((x + b.half) / c.span) % 1) + 1) % 1;
      return H + hump * Math.sin(Math.PI * u);
    };
    const nPan = Math.max(2, Math.round(c.span / q));
    const pan = c.span / nPan;
    // Which way the diagonal in panel k leans (alternating: a Warren): bottom node on even k's left, top on its right.
    const zig = (x: number): number => {
      // Local zig-zag along the whole bridge: panel index counted from the start of the span.
      const u = ((x + b.half) % c.span + c.span) % c.span;
      const k = Math.min(nPan - 1, Math.floor(u / pan));
      const f = (u - k * pan) / pan;
      const xa = x - (u - k * pan);
      const up = k % 2 === 0;
      const ya = up ? yb + 0.1 : top(xa) - 0.1;
      const yb2 = up ? top(xa + pan) - 0.1 : yb + 0.1;
      return ya + (yb2 - ya) * f;
    };
    b.slices(pan, (xa, xb, k) => {
      const kk = k % nPan;
      const up = kk % 2 === 0;
      const ta = top(xa);
      const tb = top(xb);
      for (const [z, inward] of [[zR, -1], [zL, 1]] as const) {
        main.beam(v3(xa, ta, z), v3(xb, tb, z), Z, 0.46, 0.5, K.riveted, K.edge, xa);
        main.beam(v3(xa, yb, z), v3(xb, yb, z), Z, 0.36, 0.5, K.riveted, K.edge, xa);
        // The diagonal: heavy and laced, with a riveted gusset at each end.
        const A = up ? v3(xa, yb + 0.1, z) : v3(xa, ta - 0.1, z);
        const Bn = up ? v3(xb, tb - 0.1, z) : v3(xb, yb + 0.1, z);
        main.beam(A, Bn, Z, 0.42, 0.34, K.laced, K.edge, rng.range(0, 3));
        // Posts at every panel point; a heavy one at the span joints.
        const joint = kk === 0;
        main.beam(v3(xa, -0.05, z), v3(xa, ta + (joint ? 0.2 : -0.2), z), Z, joint ? 0.5 : 0.36, joint ? 0.56 : 0.44, joint ? K.riveted : K.laced, K.edge, 0.3);
        if (!far) {
          for (const side of [1, -1]) {
            const zz = z + side * 0.3;
            fine.beam(v3(xa - 0.45, up ? yb + 0.35 : ta - 0.4, zz), v3(xa + 0.45, up ? yb + 0.35 : ta - 0.4, zz), Z, 0.7, 0.025, K.gusset, K.edge, 0);
            fine.beam(v3(xa - 0.45, up ? ta - 0.4 : yb + 0.35, zz), v3(xa + 0.45, up ? ta - 0.4 : yb + 0.35, zz), Z, 0.7, 0.025, K.gusset, K.edge, 0);
          }
          // Inside the truss: a kerb and the W-beam guard rail the hand might trail along.
          const zc = z + inward * 0.55;
          conc.box(xa, xb, 0, 0.18, Math.min(zc, zc + inward * 0.35), Math.max(zc, zc + inward * 0.35));
          b.wbeam(xa, xb, z + inward * 0.9, (-inward) as 1 | -1, 0.72);
        }
        // Sway bracing across the top at each post, and diagonal bracing between them (seen from below).
      }
      conc.box(xa, xb, -0.26, 0, zL - 0.45, zR + 0.45);
      main.beam(v3(xa, -0.55, zL - 0.3), v3(xa, -0.55, zR + 0.3), X, 0.58, 0.22, K.plain, K.edge, 0);
      if (!far) for (const z of [zR + 0.42, zL - 0.42]) main.beam(v3(xa, -0.42, z), v3(xb, -0.42, z), Z, 0.34, 0.14, K.riveted, K.edge, xa);
      // The overhead strut across the road: a lattice beam with knee braces at the posts.
      const zm = (zR + zL) / 2;
      main.beam(v3(xa, ta - 0.55, zL), v3(xa, ta - 0.55, zR), X, 0.5, 0.3, K.laced, K.edge, 0);
      if (!far) {
        main.beam(v3(xa, ta - 0.9, zR - 0.1), v3(xa, ta - 0.3, zR - 1.1), X, 0.3, 0.2, K.laced, K.edge, 0);
        main.beam(v3(xa, ta - 0.9, zL + 0.1), v3(xa, ta - 0.3, zL + 1.1), X, 0.3, 0.2, K.laced, K.edge, 0);
        // X bracing in the roof plane between this strut and the next.
        const zq = [zL + 0.3, zR - 0.3];
        main.beam(v3(xa, ta - 0.4, zq[0]), v3(xb, tb - 0.4, zq[1]), Z, 0.2, 0.2, K.laced, K.edge, 0);
        main.beam(v3(xa, ta - 0.4, zq[1]), v3(xb, tb - 0.4, zq[0]), Z, 0.2, 0.2, K.laced, K.edge, 0);
        void zm;
      }
    });
    // The last post of the bridge, and portals at the ends.
    b.joints((x, m, end) => {
      if (!far) main.box(x - 0.16, x + 0.16, 0.025, 0.045, ROAD.far - 0.2, ROAD.near + 1.4, K.plate);
      if (m === nSp || m === 0) {
        const t = top(x);
        if (m === nSp) {
          for (const z of [zR, zL]) main.beam(v3(x, -0.05, z), v3(x, t + 0.2, z), Z, 0.5, 0.56, K.riveted, K.edge, 0.3);
          main.beam(v3(x, t - 0.55, zL), v3(x, t - 0.55, zR), X, 0.5, 0.3, K.laced, K.edge, 0);
        }
        // Portal: raking end posts reaching out over the approach, with a knee-braced top strut.
        const dir = m === 0 ? -1 : 1;
        if (!far) {
          for (const z of [zR, zL]) main.beam(v3(x, t - 0.2, z), v3(x + dir * 0.9, 1.0, z), Z, 0.4, 0.4, K.laced, K.edge, 0.5);
        }
      }
      if (!end) {
        b.pier(x, -0.85, zL - 0.2, zR + 0.2, 0.6, 0.85);
        conc.box(x - 0.85, x + 0.85, -0.85, -0.6, zL - 1.0, zR + 1.0);
        for (const z of [zR, zL]) main.box(x - 0.3, x + 0.3, -0.6, -0.3, z - 0.3, z + 0.3, K.plain);
      } else b.abutment(x, x < 0 ? -1 : 1, 'conc', zL - 1.4, zR + 1.4);
    });
    return { z: zR, y: (x) => zig(x) };
  },
};

export const TRUSS = { pony, through };
