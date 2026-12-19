// The cable bridges: a suspension bridge with steel towers and a main cable that
// droops between them (the hand rides its curve), and a cable-stayed bridge with
// two H pylons and fans of stays (the hand rides the outermost stay on each side).
import { B, BridgeGuide, Style, DECK, v3, Z, X } from './crossings-lib';
import { K } from './crossings-paint';

/** A stiffening girder under the deck with a lattice railing on top: what both cable bridges share. */
function deckWith(b: B, rail: 'lattice' | 'postrail' = 'lattice'): void {
  b.slices(3, (xa, xb) => {
    b.conc.box(xa, xb, -0.3, 0, DECK.z0, DECK.z1);
    for (const z of [DECK.z1 + 0.1, DECK.z0 - 0.1]) {
      b.main.beam(v3(xa, -0.95, z), v3(xb, -0.95, z), Z, 1.3, 0.1, K.plain, K.edge, xa);
      b.main.beam(v3(xa, -0.3, z), v3(xb, -0.3, z), Z, 0.3, 0.3, K.riveted, K.edge, xa);
      b.main.beam(v3(xa, -1.6, z), v3(xb, -1.6, z), Z, 0.3, 0.3, K.riveted, K.edge, xa);
    }
    for (const z of [DECK.z1 - 0.3, DECK.z0 + 0.3]) {
      if (rail === 'lattice') b.lattice(xa, xb, z);
      else b.postRail(xa, xb, z, 1.1, 2);
    }
    b.main.beam(v3(xa, -0.8, DECK.z0), v3(xa, -0.8, DECK.z1), X, 0.4, 0.2, K.plain, K.edge, 0);
  });
}

const suspension: Style = {
  name: 'suspension',
  limit: 14,
  build(b: B): BridgeGuide {
    const T = b.half * 0.74;
    const main = 2 * T;
    const sag = Math.min(main * 0.1, 26);
    const base = 1.3; // cable height at mid-span, above the deck
    const Ht = base + sag;
    const zc = [DECK.z1 + 0.75, DECK.z0 - 0.75];
    const cableY = (x: number) => {
      const ax = Math.abs(x);
      if (ax <= T) return base + sag * (x / T) ** 2;
      // Side span: straight down from the tower top to the anchorage at deck height.
      return Ht + (1.6 - Ht) * ((ax - T) / (b.half - T));
    };
    deckWith(b);
    // The cable in slices, each with a hanger down to the deck edge.
    b.slices(5, (xa, xb) => {
      for (const z of zc) {
        b.main.beam(v3(xa, cableY(xa), z), v3(xb, cableY(xb), z), Z, 0.42, 0.42, K.plain, K.edge, xa);
        if (!b.far) {
          const dz = z > 0 ? DECK.z1 + 0.1 : DECK.z0 - 0.1;
          for (const x of [xa + 1.0, xa + 3.0]) {
            if (Math.abs(x) > b.half - 0.5) continue;
            b.main.beam(v3(x, -0.3, dz), v3(x, cableY(x) - 0.15, z), Z, 0.07, 0.07, K.plain, K.edge, 0);
          }
        }
      }
    });
    // Towers: two legs with a saddle at the top, cross struts, and an X of braces.
    for (const t of [-T, T]) {
      if (!b.ownX(t)) continue;
      const bottom = b.bottom(t);
      b.conc.box(t - 1.6, t + 1.6, bottom, -0.6, DECK.z0 - 1.4, DECK.z1 + 1.4);
      for (const z of zc) {
        b.main.beam(v3(t, -0.6, z), v3(t, Ht + 0.8, z), Z, 1.05, 1.05, K.riveted, K.edge, 0.3);
        if (!b.far) {
          b.main.beam(v3(t - 0.1, Ht + 0.8, z), v3(t + 0.1, Ht + 0.8, z), Z, 1.3, 1.3, K.plain, K.edge, 0);
          b.fine.beam(v3(t - 0.56, Ht * 0.3, z), v3(t - 0.56, Ht * 0.7, z), Z, 0.6, 0.02, K.gusset, K.edge, 0);
        }
      }
      for (const f of [0.45, 0.78, 1.0]) b.main.beam(v3(t, Ht * f + 0.4, zc[1]), v3(t, Ht * f + 0.4, zc[0]), X, 0.7, 0.5, K.laced, K.edge, 0);
      if (!b.far) {
        b.main.beam(v3(t, 2.0, zc[1]), v3(t, Ht * 0.45, zc[0]), X, 0.3, 0.25, K.laced, K.edge, 0);
        b.main.beam(v3(t, 2.0, zc[0]), v3(t, Ht * 0.45, zc[1]), X, 0.3, 0.25, K.laced, K.edge, 0);
        b.main.beam(v3(t, Ht * 0.45, zc[1]), v3(t, Ht * 0.78, zc[0]), X, 0.3, 0.25, K.laced, K.edge, 0);
        b.main.beam(v3(t, Ht * 0.45, zc[0]), v3(t, Ht * 0.78, zc[1]), X, 0.3, 0.25, K.laced, K.edge, 0);
      }
    }
    b.joints((x, m, end) => {
      if (end) b.abutment(x, m === 0 ? -1 : 1, 'conc', DECK.z0 - 1.0, DECK.z1 + 1.0, 7);
    });
    // Where the cable is up out of the window, the hand rides the railing instead.
    return { z: zc[0], y: (x) => (cableY(x) < 6.5 ? cableY(x) : 1.1) };
  },
};

const stayed: Style = {
  name: 'cable-stayed',
  limit: 15,
  build(b: B): BridgeGuide {
    const T = b.half * 0.5;
    const n = 9;
    const Ht = Math.min(12 + b.length * 0.045, 28);
    const gap = Math.min(7, (b.half - T - 6) / n + 1.5);
    const zc = [DECK.z1 + 0.6, DECK.z0 - 0.6];
    const run = 5 + (n - 1) * gap; // horizontal reach of the longest stay
    deckWith(b, 'postrail');
    for (const t of [-T, T]) {
      if (!b.ownX(t)) continue;
      const bottom = b.bottom(t);
      b.conc.box(t - 1.5, t + 1.5, bottom, -0.6, DECK.z0 - 1.3, DECK.z1 + 1.3);
      // The H pylon: concrete legs tapering in, a crossbeam under the deck and one at the top.
      for (const z of zc) {
        b.conc.box(t - 0.8, t + 0.8, -0.6, Ht * 0.6, z - 0.55, z + 0.55);
        b.conc.box(t - 0.65, t + 0.65, Ht * 0.6, Ht + 1.2, z - 0.45, z + 0.45);
      }
      b.conc.box(t - 0.65, t + 0.65, Ht - 0.4, Ht + 0.8, zc[1] - 0.45, zc[0] + 0.45);
      b.conc.box(t - 0.7, t + 0.7, -1.3, -0.9, zc[1], zc[0]);
      // Stays: a fan each side, to anchors along the deck edge.
      for (const z of zc) {
        const dz = z > 0 ? DECK.z1 + 0.1 : DECK.z0 - 0.1;
        for (let i = 0; i < n; i++) {
          const y = Ht - 0.3 - i * ((Ht - 6) / n);
          for (const dir of [-1, 1]) {
            const xa = t + dir * (5 + (n - 1 - i) * gap);
            b.main.beam(v3(t, y, z), v3(xa, 0.2, dz), Z, 0.09, 0.09, K.plain, K.edge, 0);
          }
        }
      }
    }
    deckEnds(b);
    // The outermost stay on each side of each pylon: the highest, reaching furthest.
    const stay = (x: number): number | null => {
      const t = Math.abs(x + T) < Math.abs(x - T) ? -T : T;
      const d = Math.abs(x - t);
      if (d > run) return null;
      return Ht - 0.3 + (0.2 - (Ht - 0.3)) * (d / run);
    };
    return { z: zc[0], y: (x) => { const y = stay(x); return y !== null && y < 6.5 ? y : 1.12; } };
  },
};

function deckEnds(b: B): void {
  b.joints((x, m, end) => {
    if (end) b.abutment(x, m === 0 ? -1 : 1, 'conc', DECK.z0 - 1.0, DECK.z1 + 1.0, 7);
  });
}

export const CABLE = { suspension, stayed };
