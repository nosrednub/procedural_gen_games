// The beam and arch bridges: a concrete deck arch on its ribs and spandrel
// columns, a steel plate girder (deck or through) with a lattice railing, and a
// long concrete viaduct on slender piers. Each gives the line of its railing.
import { B, BridgeGuide, Style, DECK, v3, Z, X } from './crossings-lib';
import { K } from './crossings-paint';

/** A concrete deck arch: ribs under the deck, spandrel columns, a post-and-panel parapet; piers between the spans. */
const concreteArch: Style = {
  name: 'concrete arch',
  limit: 13,
  build(b: B): BridgeGuide {
    const ribs = [DECK.z0 + 0.9, (DECK.z0 + DECK.z1) / 2, DECK.z1 - 0.9];
    const deckT = 0.7;
    const spanOf = (x: number) => Math.min(b.nSpans - 1, Math.max(0, Math.floor(((x + b.half) / b.length) * b.nSpans - 1e-9)));
    const crown = -1.7;
    const spring = -4.9;
    const sw = 1.3; // pier width at the springing
    const arch = (x: number) => {
      const m = spanOf(x);
      const a = b.spanX(m) + sw;
      const e = b.spanX(m + 1) - sw;
      const u = (x - a) / (e - a);
      return spring + (crown - spring) * (1 - (2 * Math.min(1, Math.max(0, u)) - 1) ** 2);
    };
    b.slices(3, (xa, xb) => {
      b.conc.box(xa, xb, -deckT, 0, DECK.z0, DECK.z1);
      // The fascia: a deeper edge girder either side, with a drip line.
      for (const z of [DECK.z1, DECK.z0]) b.conc.box(xa, xb, -deckT - 0.35, -deckT, z - 0.3, z + 0.3);
      for (const z of [DECK.z1 - 0.1, DECK.z0 + 0.1]) {
        b.conc.box(xa, xb, 0, 0.3, z - 0.2, z + 0.2);
        b.postRail(xa, xb, z, 1.12, 1.5);
      }
      // Ribs and their columns, per span.
      const m = (xa + xb) / 2;
      const sp = spanOf(m);
      const a = b.spanX(sp) + sw;
      const e = b.spanX(sp + 1) - sw;
      if (m > a && m < e) {
        for (const z of ribs) {
          b.conc.column(Math.max(xa, a), Math.min(xb, e), 1, (x) => arch(x) - 0.42, (x) => arch(x) + 0.42, z - 0.65, z + 0.65, 0, true, true);
        }
        // Columns every 3 m, a cross beam under the deck on top of each.
        for (let x = Math.ceil(xa / 3) * 3; x < xb - 1e-6; x += 3) {
          if (x < a + 1 || x > e - 1) continue;
          for (const z of ribs) b.conc.box(x - 0.28, x + 0.28, arch(x), -deckT, z - 0.3, z + 0.3);
          b.conc.box(x - 0.3, x + 0.3, -deckT - 0.25, -deckT, DECK.z0, DECK.z1);
        }
      }
    });
    b.joints((x, m, end) => {
      if (end) {
        b.abutment(x, m === 0 ? -1 : 1, 'conc', DECK.z0 - 0.2, DECK.z1 + 0.2, 6);
        return;
      }
      // A wall pier up to the deck, its nose rounded; an arch springs either side.
      b.pier(x, -deckT, DECK.z0 + 0.3, DECK.z1 - 0.3, sw, sw + 0.1);
    });
    return { z: DECK.z1 - 0.1, y: () => 1.12 };
  },
};

/** A steel plate girder bridge: web plate with stiffeners; a deck girder with a lattice railing, or a through girder's high web. */
const girder: Style = {
  name: 'girder',
  limit: 13,
  build(b: B): BridgeGuide {
    const through = b.rng.chance(0.3);
    const web = through ? 1.45 : 1.6;
    const zo = DECK.z1 + 0.05;
    const zi = DECK.z0 - 0.05;
    b.slices(2.4, (xa, xb, k) => {
      b.conc.box(xa, xb, -0.28, 0, zi, zo);
      for (const z of [zo, zi]) {
        const dir = z === zo ? 1 : -1;
        const y1 = through ? web - 0.2 : -0.28;
        const y0 = through ? -1.05 : -0.28 - web;
        // The web plate, flanges, and a pair of stiffeners per bay.
        b.main.beam(v3(xa, (y0 + y1) / 2, z + dir * 0.12), v3(xb, (y0 + y1) / 2, z + dir * 0.12), Z, y1 - y0, 0.08, K.plain, K.edge, xa);
        b.main.beam(v3(xa, y1, z + dir * 0.12), v3(xb, y1, z + dir * 0.12), Z, 0.46, 0.26, K.riveted, K.edge, xa);
        b.main.beam(v3(xa, y0, z + dir * 0.12), v3(xb, y0, z + dir * 0.12), Z, 0.46, 0.26, K.riveted, K.edge, xa);
        if (!b.far) {
          b.fine.beam(v3(xa + 0.1, y0 + 0.2, z + dir * 0.2), v3(xa + 0.1, y1 - 0.2, z + dir * 0.2), Z, 0.16, 0.06, K.riveted, K.edge, 0);
          b.fine.beam(v3(xa + 1.3, y0 + 0.2, z + dir * 0.2), v3(xa + 1.3, y1 - 0.2, z + dir * 0.2), Z, 0.16, 0.06, K.riveted, K.edge, 0);
        }
      }
      if (!through) {
        b.lattice(xa, xb, zo - 0.35);
        b.lattice(xa, xb, zi + 0.35);
      } else if (!b.far) {
        for (const z of [zo, zi]) b.conc.box(xa, xb, 0, 0.18, z - 0.3 * Math.sign(z - 1.2) - 0.18, z - 0.3 * Math.sign(z - 1.2) + 0.18);
        b.wbeam(xa, xb, zo - 0.65, -1, 0.7);
        b.wbeam(xa, xb, zi + 0.65, 1, 0.7);
      }
      // Floor beams between the girders, below the slab.
      b.main.beam(v3(xa, -0.55, zi), v3(xa, -0.55, zo), X, 0.4, 0.18, K.plain, K.edge, 0);
      void k;
    });
    b.joints((x, m, end) => {
      if (end) {
        b.abutment(x, m === 0 ? -1 : 1, 'conc', DECK.z0 - 0.4, DECK.z1 + 0.4);
        return;
      }
      // Steel bents: two round-nosed concrete columns under a hammerhead.
      const bottom = b.bottom(x);
      for (const z of [DECK.z0 + 1.6, DECK.z1 - 1.6]) b.conc.prism(x, z, 0.62, bottom, -1.5, 10);
      b.conc.box(x - 0.9, x + 0.9, -1.5, -0.95, DECK.z0, DECK.z1);
    });
    return { z: through ? zo : zo - 0.35, y: () => (through ? web - 0.2 : 1.04) };
  },
};

/** A long concrete viaduct: box-girder fascia haunched over slender twin-column piers at every half span. */
const viaduct: Style = {
  name: 'viaduct',
  limit: 15,
  build(b: B): BridgeGuide {
    const pitch = b.c.span / 2;
    const nP = Math.max(2, Math.round(b.length / pitch));
    const px = (i: number) => -b.half + (i * b.length) / nP;
    const deckT = 1.1;
    const haunch = (x: number) => {
      let d = Infinity;
      for (let i = 0; i <= nP; i++) d = Math.min(d, Math.abs(x - px(i)));
      return 0.75 * Math.exp(-((d / 5.5) ** 2));
    };
    b.slices(2.5, (xa, xb) => {
      b.conc.box(xa, xb, -0.3, 0, DECK.z0, DECK.z1);
      for (const z of [DECK.z1, DECK.z0]) {
        // The box girder's side: curved underside, deeper over the piers.
        const dz = z === DECK.z1 ? 0.35 : -0.35;
        b.conc.column(xa, xb, 0.6, (x) => -deckT - haunch(x), () => -0.3, Math.min(z, z + dz), Math.max(z, z + dz), 0, false, true);
      }
      b.conc.column(xa, xb, 0.8, (x) => -deckT - haunch(x), (x) => -deckT - haunch(x) + 0.1, DECK.z0, DECK.z1, 0, false, true);
      for (const z of [DECK.z1 - 0.15, DECK.z0 + 0.15]) {
        b.conc.box(xa, xb, 0, 0.25, z - 0.2, z + 0.2);
        b.postRail(xa, xb, z, 1.1, 2.5);
      }
    });
    for (let i = 0; i <= nP; i++) {
      const x = px(i);
      if (!b.ownX(x)) continue;
      if (i === 0 || i === nP) {
        b.abutment(x, i === 0 ? -1 : 1, 'conc', DECK.z0 - 0.3, DECK.z1 + 0.3, 5);
        continue;
      }
      const bottom = b.bottom(x);
      // Twin columns, the faces slightly tapered by a step; a hammerhead cap under the girder.
      for (const z of [DECK.z0 + 1.7, DECK.z1 - 1.7]) {
        b.conc.box(x - 0.55, x + 0.55, bottom, -deckT - 0.75, z - 0.75, z + 0.75);
        b.conc.box(x - 0.45, x + 0.45, bottom + 0.6, -deckT - 0.75, z - 0.85, z + 0.85);
      }
      b.conc.box(x - 0.9, x + 0.9, -deckT - 0.9, -deckT - 0.5, DECK.z0 + 0.2, DECK.z1 - 0.2);
      b.conc.box(x - 0.5, x + 0.5, bottom + 1, bottom + 1.2, DECK.z0 + 1.7 - 0.75, DECK.z1 - 1.7 + 0.75);
    }
    return { z: DECK.z1 - 0.15, y: () => 1.1 };
  },
};

export const SPAN = { concreteArch, girder, viaduct };
void Z;
