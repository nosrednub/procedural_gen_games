// 3D trees: branching trunks of bark and leaf-card crowns, built once per species
// as a few prototypes and instanced wherever that species grows near the road.
//
// A tree is grown, not modelled: limbs are polylines that wander (gnarl), lean
// toward the light (up) or sag (droop), and fork at golden-angle turns; each limb
// is a tube of bark (flared and lobed at the root); leaf clusters sit on the
// outer limbs, each a handful of painted spray cards whose normals follow the
// crown's own roundness (so the crown shades as one volume) with darker cards
// toward its heart. Conifers grow in whorls, poplars and cypresses in a column,
// willows hang strands, palms spread fronds, bamboo stands in clumps of culms,
// saguaros raise their arms, Joshua trees end in spiky pom-poms.
//
// Geometry is built in metres for a nominal tree, then scaled so its top sits at
// `top` (fraction of instance height): the same top as the species' billboard,
// so a tree of height h tops out at h * top either way (the hand's tree line).
import * as THREE from 'three';
import { LEAF, LeafKind, leafUV, BarkKind } from './tree-tex';
import { growRock } from './rocks';

type V = THREE.Vector3;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V3(0, 1, 0);

class Rnd {
  constructor(private s: number) {
    this.s = (s % 2147483646) + 1;
  }
  next(): number {
    this.s = (this.s * 16807) % 2147483647;
    return (this.s - 1) / 2147483646;
  }
  r(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  /** A random unit vector. */
  dir(): V {
    const z = this.r(-1, 1);
    const a = this.r(0, Math.PI * 2);
    const s = Math.sqrt(1 - z * z);
    return V3(Math.cos(a) * s, z, Math.sin(a) * s);
  }
}

/** A limb: points and radii along it. trunk: flare the root. */
interface Limb {
  p: V[];
  r: number[];
  trunk?: boolean;
}
/** A leaf card: centre, its facing, its up (along the spray), size, foliage cell; hang: hangs from its top. */
interface Card {
  c: V;
  n: V;
  up: V;
  w: number;
  h: number;
  cell: number;
  hang?: boolean;
  /** A long bent strip (palm fronds): segments, and how far it arches down. */
  segs?: number;
  arch?: number;
}

interface Built {
  limbs: Limb[];
  cards: Card[];
  /** A ready-made solid (rocks), drawn with the bark material instead of limbs; and its far version. */
  solid?: THREE.BufferGeometry;
  solidLo?: THREE.BufferGeometry;
  /** Flat ends to close the limbs (a log's cut ends, a stump's top): centre, outward axis, radius. */
  caps?: { c: V; n: V; r: number }[];
}

// ---- Growing --------------------------------------------------------------------------------

/** A limb from `from` heading `dir`, `len` long, radius r0 → r1; wanders by gnarl, bends up/down. */
function limb(rng: Rnd, from: V, dir: V, len: number, r0: number, r1: number, gnarl: number, up: number, droop: number, segLen = 0.6): Limb {
  const n = Math.max(2, Math.round(len / segLen));
  const p: V[] = [from.clone()];
  const r: number[] = [r0];
  const d = dir.clone().normalize();
  const cur = from.clone();
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    d.addScaledVector(rng.dir(), gnarl).addScaledVector(UP, up - droop * t).normalize();
    cur.addScaledVector(d, len / n);
    p.push(cur.clone());
    r.push(r0 + (r1 - r0) * t);
  }
  return { p, r };
}

/** Point and direction along a limb at t (0..1). */
function along(l: Limb, t: number): { p: V; d: V; r: number } {
  const f = t * (l.p.length - 1);
  const i = Math.min(l.p.length - 2, Math.floor(f));
  const u = f - i;
  const p = l.p[i].clone().lerp(l.p[i + 1], u);
  const d = l.p[i + 1].clone().sub(l.p[i]).normalize();
  return { p, d, r: l.r[i] + (l.r[i + 1] - l.r[i]) * u };
}

/** A direction turned `ang` away from `d`, around it by azimuth `az`. */
function turn(d: V, ang: number, az: number): V {
  const a = Math.abs(d.y) < 0.9 ? UP : V3(1, 0, 0);
  const s1 = V3().crossVectors(d, a).normalize();
  const s2 = V3().crossVectors(d, s1).normalize();
  const side = s1.multiplyScalar(Math.cos(az)).addScaledVector(s2, Math.sin(az));
  return d.clone().multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang)).normalize();
}

interface Broad {
  /** Trunk length before it forks (m) and base radius. */
  trunk: number;
  r0: number;
  /** Per level (1..): limb length, kids per parent, angle from parent, where along the parent kids start. */
  len: number[];
  kids: number[];
  angle: number[];
  start: number[];
  gnarl: number;
  up: number;
  droop: number;
  /** Levels at and beyond which leaf clusters grow; clusters per metre of limb. */
  leafFrom: number;
  clusterStep: number;
  cards: number;
  card: number;
  clusterR: number;
  leaf: LeafKind;
  /** Several trunks from the root (cherry, olive). */
  stems?: number;
  /** Trunk continues up through the crown (birch). */
  leader?: boolean;
  /** Hanging strands (willow): strand length. */
  strands?: number;
  radRatio?: number;
}

function growBroad(rng: Rnd, P: Broad): Built {
  const limbs: Limb[] = [];
  const clusters: { p: V; d: V }[] = [];
  const depth = P.len.length;
  const rr = P.radRatio ?? 0.62;
  const grow = (l: Limb, level: number) => {
    limbs.push(l);
    if (level >= P.leafFrom) {
      const L = l.p[0].distanceTo(l.p[l.p.length - 1]);
      const n = Math.max(1, Math.round(L * P.clusterStep));
      for (let k = 0; k < n; k++) {
        const t = 0.35 + 0.65 * ((k + rng.next()) / n);
        const a = along(l, t);
        clusters.push({ p: a.p, d: a.d });
      }
      clusters.push({ p: l.p[l.p.length - 1], d: along(l, 1).d });
    }
    if (level >= depth) return;
    const kids = P.kids[level];
    const az0 = rng.r(0, 6.28);
    for (let k = 0; k < kids; k++) {
      const t = P.start[level] + (1 - P.start[level]) * ((k + rng.r(0.2, 0.8)) / kids);
      const a = along(l, level === 0 && !P.leader ? Math.max(t, 0.92) : t);
      const dir = turn(a.d, P.angle[level] * rng.r(0.8, 1.2), az0 + k * 2.39996);
      const len = P.len[level] * rng.r(0.75, 1.15) * (level > 0 ? 1 - 0.35 * t : P.leader ? 1 - 0.55 * t : 1);
      const r0 = Math.max(0.012, a.r * rr);
      grow(limb(rng, a.p, dir, len, r0, Math.max(0.008, r0 * 0.45), P.gnarl, P.up * (level + 1) * 0.25, P.droop * (level + 1) * 0.3, Math.max(0.3, len / 5)), level + 1);
    }
  };
  const stems = P.stems ?? 1;
  for (let s = 0; s < stems; s++) {
    const lean = stems > 1 ? turn(UP, rng.r(0.15, 0.3), (s / stems) * 6.28 + rng.r(-0.3, 0.3)) : turn(UP, rng.r(0, 0.06), rng.r(0, 6.28));
    const r0 = P.r0 / Math.sqrt(stems);
    const tl = limb(rng, V3(rng.r(-0.1, 0.1) * (stems - 1), 0, rng.r(-0.1, 0.1) * (stems - 1)), lean, P.trunk, r0, r0 * (P.leader ? 0.25 : 0.7), P.gnarl * 0.5, 0.02, 0, 0.7);
    tl.trunk = true;
    grow(tl, 0);
  }
  // The crown's middle and size, for card normals.
  const cards: Card[] = [];
  for (const c of clusters) {
    if (P.strands) {
      // Willow: strands hang from the clusters, almost to the ground.
      const n = Math.max(1, Math.round(P.cards * 0.5));
      for (let k = 0; k < n; k++) {
        const out = V3(c.p.x, 0, c.p.z).normalize().add(rng.dir().multiplyScalar(0.4)).setY(0).normalize();
        const h = P.strands * rng.r(0.6, 1.15) * Math.min(1, c.p.y / (P.strands + 1));
        cards.push({ c: c.p.clone().add(V3(rng.r(-0.6, 0.6), 0, rng.r(-0.6, 0.6))), n: out, up: UP.clone(), w: P.card, h, cell: LEAF.willow, hang: true });
      }
      continue;
    }
    for (let k = 0; k < P.cards; k++) {
      const off = rng.dir().multiplyScalar(P.clusterR * Math.cbrt(rng.next()));
      const up = c.d.clone().addScaledVector(rng.dir(), 0.7).normalize();
      const n = rng.dir();
      cards.push({ c: c.p.clone().add(off), n, up, w: P.card * rng.r(0.75, 1.2), h: P.card * rng.r(0.75, 1.2), cell: LEAF[P.leaf] });
    }
  }
  return { limbs, cards };
}

/** Conifers: a straight leader with whorls of branches, needle pads along them. */
function growConifer(rng: Rnd, H: number, r0: number, crownFrom: number, maxL: number, shape: 'cone' | 'umbrella' | 'column', leaf: LeafKind, card: number): Built {
  const limbs: Limb[] = [];
  const cards: Card[] = [];
  const trunk = limb(rng, V3(), UP, H, r0, r0 * 0.12, 0.02, 0.01, 0, 0.8);
  trunk.trunk = true;
  limbs.push(trunk);
  const spacing = shape === 'column' ? 0.45 : 0.7;
  let az = rng.r(0, 6);
  for (let y = H * crownFrom; y < H * 0.97; y += spacing * rng.r(0.8, 1.2)) {
    const rel = (y - H * crownFrom) / (H * (1 - crownFrom));
    const L = maxL * (shape === 'cone' ? Math.pow(1 - rel, 0.9) * 0.95 + 0.08 : shape === 'umbrella' ? Math.sin(Math.min(1, rel * 1.15) * Math.PI * 0.85) * 0.9 + 0.15 : (1 - rel * 0.6) * (0.5 + 0.5 * Math.sin(rel * Math.PI)));
    const per = shape === 'column' ? 3 : rng.next() < 0.5 ? 4 : 5;
    const a = along(trunk, y / H);
    for (let k = 0; k < per; k++) {
      az += 2.39996;
      const tilt = shape === 'column' ? 0.35 : shape === 'umbrella' ? 1.2 : 1.35 + rel * -0.4;
      const dir = turn(UP, tilt * rng.r(0.85, 1.1), az);
      const len = L * rng.r(0.75, 1.1);
      const br = limb(rng, a.p, dir, len, Math.max(0.015, a.r * 0.28), 0.01, 0.12, shape === 'umbrella' ? 0.12 : 0.02, shape === 'cone' ? 0.25 : 0.05, 0.5);
      limbs.push(br);
      // Needle pads along the branch, lying flat-ish, facing up.
      const n = Math.max(1, Math.round(len / (card * 0.45)));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.6) / n;
        const p = along(br, t);
        const side = V3().crossVectors(p.d, UP).normalize();
        for (let j = 0; j < (shape === 'column' ? 1 : 2); j++) {
          const nrm = UP.clone().addScaledVector(side, rng.r(-0.6, 0.6)).addScaledVector(rng.dir(), 0.35).normalize();
          const sz = card * (1.05 - t * 0.3) * rng.r(0.8, 1.2) * (shape === 'column' ? 1 : 1);
          cards.push({ c: p.p.clone().addScaledVector(rng.dir(), 0.12), n: nrm, up: p.d.clone().addScaledVector(rng.dir(), 0.3).normalize(), w: sz, h: sz * 1.1, cell: LEAF[leaf] });
        }
      }
    }
  }
  // A tuft at the very top.
  for (let k = 0; k < 4; k++) cards.push({ c: V3(0, H * rng.r(0.93, 1.0), 0).addScaledVector(rng.dir(), 0.2), n: rng.dir(), up: UP.clone().addScaledVector(rng.dir(), 0.3).normalize(), w: card * 0.7, h: card * 0.9, cell: LEAF[leaf] });
  return { limbs, cards };
}

function growPalm(rng: Rnd, H: number): Built {
  const lean = turn(UP, rng.r(0.05, 0.2), rng.r(0, 6.28));
  const trunk = limb(rng, V3(), lean, H, 0.22, 0.16, 0.025, 0.03, 0, 0.8);
  trunk.trunk = true;
  const top = trunk.p[trunk.p.length - 1];
  const cards: Card[] = [];
  const n = 14;
  for (let k = 0; k < n; k++) {
    const az = k * 2.39996;
    const rise = rng.r(-0.1, 0.9);
    const dir = V3(Math.cos(az), rise, Math.sin(az)).normalize();
    const L = rng.r(3.2, 4.4);
    // The frond's face lies flat-ish, along its length.
    const side = V3().crossVectors(dir, UP).normalize();
    const nrm = V3().crossVectors(side, dir).normalize();
    cards.push({ c: top.clone(), n: nrm, up: dir, w: 1.5, h: L, cell: LEAF.frond, segs: 5, arch: 0.55 + (1 - rise) * 0.35 });
  }
  return { limbs: [trunk], cards };
}

function growBamboo(rng: Rnd, H: number): Built {
  const limbs: Limb[] = [];
  const cards: Card[] = [];
  // A grove of tall, clean canes, arching a little; leaves only in their upper part.
  const culms = 12;
  for (let k = 0; k < culms; k++) {
    const at = V3(rng.r(-0.8, 0.8), 0, rng.r(-0.8, 0.8));
    const dir = turn(UP, rng.r(0.03, 0.14), Math.atan2(at.z, at.x) + rng.r(-0.4, 0.4));
    const h = H * rng.r(0.75, 1.0);
    const r0 = rng.r(0.055, 0.085);
    const l = limb(rng, at, dir, h, r0, r0 * 0.55, 0.006, 0, 0.035, 0.9);
    limbs.push(l);
    const n = 7;
    for (let i = 0; i < n; i++) {
      const t = 0.6 + 0.4 * ((i + rng.next()) / n);
      const p = along(l, t);
      const out = turn(p.d, rng.r(0.7, 1.3), rng.r(0, 6.28));
      // A short side twig carrying the leaves.
      limbs.push(limb(rng, p.p, out, 0.6, 0.012, 0.006, 0.1, 0, 0.1, 0.3));
      cards.push({ c: p.p.clone().addScaledVector(out, 0.45), n: rng.dir(), up: out.clone().addScaledVector(UP, -0.3).normalize(), w: 0.9, h: 1.0, cell: LEAF.lance });
    }
  }
  return { limbs, cards };
}

function growSaguaro(rng: Rnd, H: number): Built {
  const limbs: Limb[] = [];
  const R0 = 0.34;
  const trunk = limb(rng, V3(), UP, H, R0, R0 * 0.85, 0.004, 0, 0, 0.5);
  // A rounded crown.
  trunk.r[trunk.r.length - 1] = R0 * 0.35;
  trunk.trunk = false;
  limbs.push(trunk);
  const arms = Math.floor(rng.r(0.7, 3.8));
  for (let k = 0; k < arms; k++) {
    const az = rng.r(0, 6.28) + k * 2.1;
    const y = H * rng.r(0.35, 0.6);
    const out = V3(Math.cos(az), 0, Math.sin(az));
    const ra = R0 * 0.72;
    const p0 = V3(0, y, 0);
    // Out from the trunk, round the elbow, then up.
    const pts: V[] = [p0];
    const rs: number[] = [ra];
    const L1 = rng.r(0.45, 0.75);
    for (let i = 1; i <= 4; i++) {
      const a = (i / 4) * Math.PI * 0.5;
      pts.push(p0.clone().addScaledVector(out, R0 * 0.5 + L1 * Math.sin(a)).add(V3(0, L1 * (1 - Math.cos(a)) * 0.9, 0)));
      rs.push(ra);
    }
    const up = rng.r(1.2, Math.max(1.4, H - y - 0.8));
    const last = pts[pts.length - 1];
    for (let i = 1; i <= 4; i++) {
      pts.push(last.clone().add(V3(0, (up * i) / 4, 0)));
      rs.push(ra * (i === 4 ? 0.4 : 1));
    }
    limbs.push({ p: pts, r: rs });
  }
  return { limbs, cards: [] };
}

function growJoshua(rng: Rnd, H: number): Built {
  const P: Broad = { trunk: H * 0.42, r0: 0.2, len: [H * 0.3, H * 0.22, H * 0.15], kids: [3, 2, 2], angle: [0.75, 0.6, 0.6], start: [0.95, 0.85, 0.85], gnarl: 0.18, up: 0.25, droop: 0, leafFrom: 9, clusterStep: 0, cards: 0, card: 0, clusterR: 0, leaf: 'needle', radRatio: 0.8 };
  const b = growBroad(rng, P);
  const cards: Card[] = [];
  // Spiky rosettes at the arm ends.
  for (const l of b.limbs) {
    if (l.trunk) continue;
    const end = l.p[l.p.length - 1];
    if (l.r[l.r.length - 1] > 0.07) continue;
    for (let k = 0; k < 7; k++) {
      const d = rng.dir();
      d.y = Math.abs(d.y) * 0.8 + 0.2;
      d.normalize();
      cards.push({ c: end.clone().addScaledVector(d, 0.25), n: rng.dir(), up: d, w: 0.75, h: 0.75, cell: LEAF.needle });
    }
  }
  // Every arm in a Joshua tree is a terminal one: mark the thin ends for rosettes above.
  return { limbs: b.limbs, cards };
}

/**
 * A shrub: short woody stems from the root, and leaf clusters over a dome (or, with
 * `box` > 2, a rounded box: a clipped hedge), with a core of cards so it reads solid.
 */
function growMound(rng: Rnd, W: number, H: number, D: number, leaf: LeafKind, card: number, density: number, box = 2): Built {
  const limbs: Limb[] = [];
  const cards: Card[] = [];
  const shell = (d: V) => {
    const k = Math.pow(Math.pow(Math.abs(d.x), box) + Math.pow(Math.abs(d.y), box) + Math.pow(Math.abs(d.z), box), 1 / box);
    return V3((d.x / k) * W * 0.5, (d.y / k) * H, (d.z / k) * D * 0.5);
  };
  const stems = Math.round(6 + W * 2);
  for (let k = 0; k < stems; k++) {
    const d = rng.dir();
    d.y = Math.abs(d.y) * 0.8 + 0.35;
    const end = shell(d.normalize()).multiplyScalar(0.8);
    const from = V3(rng.r(-0.15, 0.15) * W, 0, rng.r(-0.15, 0.15) * D);
    const l = limb(rng, from, end.clone().sub(from), end.distanceTo(from), 0.035, 0.012, 0.15, 0.05, 0, 0.3);
    limbs.push(l);
    for (let j = 0; j < 2; j++) {
      const a = along(l, rng.r(0.5, 0.9));
      limbs.push(limb(rng, a.p, turn(a.d, 0.6, rng.r(0, 6.28)), end.distanceTo(from) * 0.35, 0.012, 0.008, 0.2, 0.05, 0, 0.25));
    }
  }
  const area = W * H + H * D + W * D;
  const n = Math.round(area * density);
  for (let k = 0; k < n; k++) {
    const d = rng.dir();
    d.y = Math.abs(d.y) * 0.9 + 0.08;
    d.normalize();
    const p = shell(d).multiplyScalar(Math.sqrt(rng.r(0.55, 1)));
    p.y = Math.max(p.y, card * 0.3);
    const out = shell(d).normalize();
    cards.push({ c: p, n: out.clone().addScaledVector(rng.dir(), 0.6).normalize(), up: UP.clone().addScaledVector(rng.dir(), 0.7).normalize(), w: card * rng.r(0.8, 1.2), h: card * rng.r(0.8, 1.2), cell: LEAF[leaf] });
  }
  return { limbs, cards };
}

/** Rocks: one to three lumpy stones (a displaced sphere each), sunk a little into the ground. */
function growRocks(rng: Rnd): Built {
  const parts: THREE.BufferGeometry[] = [];
  const n = 1 + Math.floor(rng.r(0, 2.2));
  const seeds = [rng.r(0, 100), rng.r(0, 100), rng.r(0, 100)];
  const noise = (p: V) => {
    let v = 0;
    let a = 0.5;
    let f = 1.3;
    for (let o = 0; o < 4; o++) {
      v += a * Math.sin(p.x * f + seeds[0] + o) * Math.sin(p.y * f * 1.3 + seeds[1]) * Math.sin(p.z * f * 0.9 + seeds[2] + o * 2);
      a *= 0.5;
      f *= 2.1;
    }
    return v;
  };
  for (let k = 0; k < n; k++) {
    const g = new THREE.IcosahedronGeometry(1, 4);
    const pa = g.attributes.position as THREE.BufferAttribute;
    const r = k === 0 ? 1 : rng.r(0.45, 0.7);
    const sx = rng.r(0.8, 1.05) * r;
    const sy = rng.r(0.75, 1.0) * r;
    const sz = rng.r(0.75, 1.0) * r;
    const off = k === 0 ? V3() : V3(rng.r(-0.9, 0.9), 0, rng.r(-0.8, 0.8));
    const v = V3();
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i);
      // Lumpy, with flattened facets (a quantised bump), and a flatter base.
      const bump = 1 + noise(v.clone().multiplyScalar(1.7)) * 0.32;
      v.multiplyScalar(bump);
      if (v.y < -0.3) v.y = -0.3 + (v.y + 0.3) * 0.3;
      pa.setXYZ(i, v.x * sx + off.x, v.y * sy + sy * 0.18, v.z * sz + off.z);
    }
    // Uv from the stone's own sides (a box projection is fine for a scan of rock).
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i);
      uv.setXY(i, (v.x + v.z) * 0.35, v.y * 0.35 + (v.x - v.z) * 0.1);
    }
    g.computeVertexNormals();
    smoothRock(g);
    parts.push(g);
  }
  const solid = mergeGeometries(parts);
  return { limbs: [], cards: [], solid };
}

/**
 * The icosahedron isn't indexed, so its computed normals are one per face: lit like that the
 * stone shows every triangle, and snow (which lies where the normal faces up) settles on
 * them one by one. Average the normals of coincident corners: light the stone mostly by
 * those (a hint of the facets kept) and give the snow the fully smooth up-ness (`aUp`).
 */
function smoothRock(g: THREE.BufferGeometry): void {
  const pa = g.attributes.position as THREE.BufferAttribute;
  const na = g.attributes.normal as THREE.BufferAttribute;
  const key = (i: number) => `${Math.round(pa.getX(i) * 1e4)},${Math.round(pa.getY(i) * 1e4)},${Math.round(pa.getZ(i) * 1e4)}`;
  const sum = new Map<string, [number, number, number]>();
  for (let i = 0; i < pa.count; i++) {
    const k = key(i);
    const s = sum.get(k) ?? [0, 0, 0];
    s[0] += na.getX(i);
    s[1] += na.getY(i);
    s[2] += na.getZ(i);
    sum.set(k, s);
  }
  const up = new Float32Array(pa.count);
  for (let i = 0; i < pa.count; i++) {
    const s = sum.get(key(i))!;
    const l = Math.hypot(s[0], s[1], s[2]) || 1;
    const x = s[0] / l, y = s[1] / l, z = s[2] / l;
    up[i] = y;
    const fx = na.getX(i) * 0.3 + x * 0.7, fy = na.getY(i) * 0.3 + y * 0.7, fz = na.getZ(i) * 0.3 + z * 0.7;
    const fl = Math.hypot(fx, fy, fz) || 1;
    na.setXYZ(i, fx / fl, fy / fl, fz / fl);
  }
  g.setAttribute('aUp', new THREE.BufferAttribute(up, 1));
}

/** Merge geometries with the same attributes (position, normal, uv; indexed; aUp if they all have it). */
function mergeGeometries(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const up: number[] = [];
  const idx: number[] = [];
  const withUp = gs.every((g) => g.attributes.aUp);
  let base = 0;
  for (const g of gs) {
    pos.push(...(g.attributes.position.array as Float32Array));
    if (withUp) up.push(...(g.attributes.aUp.array as Float32Array));
    nrm.push(...(g.attributes.normal.array as Float32Array));
    uv.push(...(g.attributes.uv.array as Float32Array));
    const ix = g.index ? Array.from(g.index.array) : [...Array(g.attributes.position.count).keys()];
    for (const i of ix) idx.push(i + base);
    base += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (withUp) out.setAttribute('aUp', new THREE.Float32BufferAttribute(up, 1));
  out.setIndex(idx);
  return out;
}

/** A rock of a given geology (rocks.ts), near and far versions. */
const rockOf = (name: string) => (rng: Rnd): Built => {
  const { hi, lo } = growRock(name, () => rng.next());
  return { limbs: [], cards: [], solid: hi, solidLo: lo };
};

/** A fallen log lying along x: a gnarled trunk, a stub or two of broken branches, cut ends. */
function growLog(rng: Rnd, H: number, drift = false): Built {
  const L = rng.r(3.2, 5.2);
  const r0 = rng.r(0.2, 0.3);
  const dir = V3(1, rng.r(-0.03, 0.03), rng.r(-0.08, 0.08)).normalize();
  const from = V3(-L / 2, r0 * 0.85, 0);
  const trunk = limb(rng, from, dir, L, r0, r0 * rng.r(0.6, 0.8), drift ? 0.05 : 0.02, 0, 0, 0.5);
  // Lying on the ground: keep it down (gnarl wanders it up and down).
  for (let i = 0; i < trunk.p.length; i++) trunk.p[i].y = trunk.r[i] * 0.85;
  const limbs: Limb[] = [trunk];
  const stubs = drift ? 2 : 1 + Math.floor(rng.r(0, 2.5));
  for (let k = 0; k < stubs; k++) {
    const a = along(trunk, rng.r(0.25, 0.85));
    // (Short and low: a tall stub would set the log's height, and the log is scaled to that.)
    const out = V3(rng.r(-0.3, 0.3), rng.r(0.15, 0.45), rng.r(-1, 1)).normalize();
    limbs.push(limb(rng, a.p, out, rng.r(0.25, 0.5), a.r * 0.35, a.r * 0.15, 0.1, 0, 0.05, 0.25));
  }
  if (drift) {
    // Driftwood keeps a few roots at its foot, worn smooth.
    for (let k = 0; k < 4; k++) {
      const out = V3(-rng.r(0.2, 1), rng.r(-0.1, 0.35), rng.r(-1, 1)).normalize();
      limbs.push(limb(rng, trunk.p[0].clone(), out, rng.r(0.4, 0.8), r0 * 0.45, r0 * 0.12, 0.2, 0, 0.05, 0.3));
    }
  }
  const caps = [
    { c: trunk.p[0].clone(), n: trunk.p[0].clone().sub(trunk.p[1]).normalize(), r: trunk.r[0] },
    { c: trunk.p[trunk.p.length - 1].clone(), n: trunk.p[trunk.p.length - 1].clone().sub(trunk.p[trunk.p.length - 2]).normalize(), r: trunk.r[trunk.r.length - 1] },
  ];
  void H;
  return { limbs, cards: [], caps };
}

/** A stump: a short flared trunk, cut flat (or broken off and ragged). */
function growStump(rng: Rnd): Built {
  const h = rng.r(0.35, 0.7);
  const r0 = rng.r(0.22, 0.34);
  const trunk = limb(rng, V3(), turn(UP, rng.r(0, 0.08), rng.r(0, 6.28)), h, r0, r0 * 0.92, 0.02, 0, 0, 0.15);
  trunk.trunk = true;
  const top = trunk.p[trunk.p.length - 1];
  return { limbs: [trunk], cards: [], caps: [{ c: top.clone(), n: top.clone().sub(trunk.p[trunk.p.length - 2]).normalize(), r: trunk.r[trunk.r.length - 1] }] };
}

/** A snag: a dead tree standing in the marsh, its top broken off, a few bare limbs left. */
function growSnag(rng: Rnd, H: number): Built {
  const P: Broad = { trunk: H * rng.r(0.55, 0.8), r0: 0.3, len: [H * 0.28, H * 0.14], kids: [4, 2], angle: [0.9, 0.7], start: [0.55, 0.4], gnarl: 0.16, up: 0.05, droop: 0.1, leafFrom: 9, clusterStep: 0, cards: 0, card: 0, clusterR: 0, leaf: 'broad', radRatio: 0.55 };
  const b = growBroad(rng, P);
  // Broken: drop some limbs, shorten the rest.
  const limbs = b.limbs.filter((l, i) => i === 0 || rng.next() < 0.6);
  return { limbs, cards: [] };
}

/** An ocotillo: a fan of long thorny whips from one root, leafing out after rain, red flowers at the tips in spring. */
function growOcotillo(rng: Rnd, H: number): Built {
  const limbs: Limb[] = [];
  const cards: Card[] = [];
  const n = 12 + Math.floor(rng.r(0, 8));
  for (let k = 0; k < n; k++) {
    const dir = turn(UP, rng.r(0.12, 0.5), rng.r(0, 6.28));
    const len = H * rng.r(0.7, 1.0);
    const l = limb(rng, V3(rng.r(-0.08, 0.08), 0, rng.r(-0.08, 0.08)), dir, len, 0.03, 0.012, 0.04, 0.03, 0, 0.5);
    limbs.push(l);
    for (let i = 0; i < 5; i++) {
      const a = along(l, 0.2 + 0.75 * (i / 5) + rng.r(0, 0.1));
      cards.push({ c: a.p.clone(), n: rng.dir(), up: a.d.clone(), w: 0.22, h: 0.5, cell: LEAF.lance });
    }
  }
  return { limbs, cards };
}

/** A tumbleweed: a ball of dry, wiry branches, caught against something. */
function growTumbleweed(rng: Rnd): Built {
  const limbs: Limb[] = [];
  const R = 0.45;
  for (let k = 0; k < 55; k++) {
    const d = rng.dir();
    const from = d.clone().multiplyScalar(R * rng.r(0, 0.5)).add(V3(0, R, 0));
    const out = turn(d, rng.r(0.6, 1.6), rng.r(0, 6.28));
    limbs.push(limb(rng, from, out, rng.r(0.25, 0.5), 0.012, 0.006, 0.6, 0, 0, 0.12));
  }
  return { limbs, cards: [] };
}

// ---- Species --------------------------------------------------------------------------------

export interface TreeSpec {
  bark: BarkKind;
  /** Bark tint (multiplies the scan) and its texture repeat in metres. */
  tint: string;
  barkM: number;
  /** Nominal height (m) the tree is grown at (the instance scales it). */
  H: number;
  grow(rng: Rnd, H: number): Built;
}

const broad = (P: (H: number) => Broad) => (rng: Rnd, H: number) => growBroad(rng, P(H));

export const TREE_SPECS: Record<string, TreeSpec> = {
  oak: { bark: 'brown', tint: '#b8aea0', barkM: 1.6, H: 14, grow: broad((H) => ({ trunk: H * 0.32, r0: 0.42, len: [H * 0.42, H * 0.3, H * 0.16], kids: [5, 3, 3], angle: [0.95, 0.75, 0.7], start: [0.5, 0.25, 0.3], gnarl: 0.22, up: 0.12, droop: 0.06, leafFrom: 2, clusterStep: 1.1, cards: 8, card: 1.6, clusterR: 0.9, leaf: 'broad' })) },
  maple: { bark: 'brown', tint: '#a8a49c', barkM: 1.4, H: 13, grow: broad((H) => ({ trunk: H * 0.3, r0: 0.32, len: [H * 0.4, H * 0.28, H * 0.15], kids: [5, 3, 3], angle: [0.7, 0.65, 0.6], start: [0.55, 0.3, 0.3], gnarl: 0.14, up: 0.22, droop: 0.02, leafFrom: 2, clusterStep: 1.1, cards: 8, card: 1.55, clusterR: 0.85, leaf: 'maple' })) },
  elm: { bark: 'brown', tint: '#a09a90', barkM: 1.5, H: 17, grow: broad((H) => ({ trunk: H * 0.38, r0: 0.36, len: [H * 0.46, H * 0.28, H * 0.14], kids: [4, 3, 3], angle: [0.48, 0.6, 0.7], start: [0.6, 0.35, 0.35], gnarl: 0.12, up: 0.18, droop: 0.12, leafFrom: 2, clusterStep: 1.1, cards: 7, card: 1.6, clusterR: 0.9, leaf: 'broad' })) },
  poplar: { bark: 'willow', tint: '#b4b0a4', barkM: 1.4, H: 19, grow: (rng, H) => growConifer(rng, H, 0.3, 0.1, 1.7, 'column', 'broad', 1.5) },
  willow: { bark: 'willow', tint: '#a8a094', barkM: 1.5, H: 11, grow: broad((H) => ({ trunk: H * 0.3, r0: 0.4, len: [H * 0.45, H * 0.3], kids: [5, 3], angle: [0.75, 0.7], start: [0.6, 0.3], gnarl: 0.18, up: 0.15, droop: 0.15, leafFrom: 2, clusterStep: 0.7, cards: 6, card: 1.1, clusterR: 0.5, leaf: 'willow', strands: H * 0.55 })) },
  birch: { bark: 'birch', tint: '#ffffff', barkM: 1.2, H: 14, grow: broad((H) => ({ trunk: H * 0.92, r0: 0.17, len: [H * 0.28, H * 0.14], kids: [14, 3], angle: [0.85, 0.7], start: [0.32, 0.3], gnarl: 0.1, up: 0.1, droop: 0.32, leafFrom: 1, clusterStep: 1.2, cards: 4, card: 1.1, clusterR: 0.55, leaf: 'birch', leader: true })) },
  pine: { bark: 'pine', tint: '#c0b0a0', barkM: 1.4, H: 19, grow: (rng, H) => growConifer(rng, H, 0.3, 0.42, 3.6, 'umbrella', 'needle', 1.7) },
  // Larch: an airy cone of soft needle tufts (gold in autumn, bare in winter: tree-mat's keep).
  larch: { bark: 'pine', tint: '#a88a78', barkM: 1.3, H: 17, grow: (rng, H) => growConifer(rng, H, 0.26, 0.12, 3.0, 'cone', 'needle', 1.25) },
  // Aspen: a slim, pale, upright birch-like tree that turns gold and orange in whole groves.
  aspen: { bark: 'birch', tint: '#eef2e2', barkM: 1.2, H: 13, grow: broad((H) => ({ trunk: H * 0.9, r0: 0.16, len: [H * 0.24, H * 0.12], kids: [12, 3], angle: [0.6, 0.6], start: [0.4, 0.3], gnarl: 0.08, up: 0.3, droop: 0.12, leafFrom: 1, clusterStep: 1.1, cards: 4, card: 1.05, clusterR: 0.55, leaf: 'birch', leader: true })) },
  fir: { bark: 'pine', tint: '#8c8078', barkM: 1.2, H: 17, grow: (rng, H) => growConifer(rng, H, 0.26, 0.08, 3.4, 'cone', 'scale', 1.5) },
  cypress: { bark: 'pine', tint: '#9a8a7a', barkM: 1.2, H: 13, grow: (rng, H) => growConifer(rng, H, 0.22, 0.06, 1.1, 'column', 'scale', 1.2) },
  olive: { bark: 'willow', tint: '#b0a898', barkM: 1.0, H: 6, grow: broad((H) => ({ trunk: H * 0.35, r0: 0.28, len: [H * 0.4, H * 0.3, H * 0.18], kids: [4, 3, 3], angle: [0.9, 0.75, 0.7], start: [0.6, 0.3, 0.3], gnarl: 0.3, up: 0.1, droop: 0.08, leafFrom: 2, clusterStep: 1.6, cards: 5, card: 0.9, clusterR: 0.45, leaf: 'lance', stems: 2 })) },
  palm: { bark: 'palm', tint: '#c8baa8', barkM: 1.0, H: 11, grow: growPalm },
  joshua: { bark: 'palm', tint: '#8a7a66', barkM: 0.8, H: 7, grow: growJoshua },
  saguaro: { bark: 'saguaro', tint: '#ffffff', barkM: 2.0, H: 8, grow: growSaguaro },
  bamboo: { bark: 'bamboo', tint: '#ffffff', barkM: 1.6, H: 11, grow: growBamboo },
  // Shrubs, hedges and rocks (drawn with the trees; they hand over to billboards nearer).
  bush: { bark: 'brown', tint: '#8a8078', barkM: 0.6, H: 2.6, grow: (rng) => growMound(rng, 3.2, 2.2, 2.8, 'broad', 0.75, 9) },
  blossom: { bark: 'brown', tint: '#8a8078', barkM: 0.6, H: 3, grow: (rng) => growMound(rng, 3.2, 2.6, 2.8, 'broad', 0.75, 9) },
  hedge: { bark: 'brown', tint: '#7a7068', barkM: 0.6, H: 2.4, grow: (rng) => growMound(rng, 4.4, 2.1, 1.8, 'broad', 0.7, 12, 4) },
  tea: { bark: 'brown', tint: '#7a7068', barkM: 0.6, H: 1.4, grow: (rng) => growMound(rng, 2.6, 1.2, 1.6, 'lance', 0.5, 14, 3) },
  gorse: { bark: 'brown', tint: '#7a7068', barkM: 0.6, H: 1.6, grow: (rng) => growMound(rng, 2.2, 1.5, 2.0, 'needle', 0.6, 12) },
  sage: { bark: 'willow', tint: '#9a9080', barkM: 0.6, H: 1.4, grow: (rng) => growMound(rng, 1.8, 1.2, 1.7, 'lance', 0.45, 9) },
  juniper: { bark: 'pine', tint: '#9a8a7a', barkM: 0.8, H: 3, grow: (rng, H) => growConifer(rng, H, 0.1, 0.05, 1.3, 'cone', 'scale', 0.9) },
  boulder: { bark: 'rock', tint: '#ffffff', barkM: 1, H: 1.6, grow: (rng) => growRocks(rng) },
  // Rock by region (rocks.ts) and the litter of the woods, the marsh, the shore and the desert.
  sandstone: { bark: 'rock', tint: '#ffffff', barkM: 1, H: 1.6, grow: rockOf('sandstone') },
  hoodoo: { bark: 'rock', tint: '#ffffff', barkM: 1, H: 1.6, grow: rockOf('hoodoo') },
  granite: { bark: 'rock', tint: '#ffffff', barkM: 1, H: 1.6, grow: rockOf('granite') },
  basalt: { bark: 'rock', tint: '#ffffff', barkM: 1, H: 1.6, grow: rockOf('basalt') },
  limestone: { bark: 'rock', tint: '#ffffff', barkM: 1, H: 1.6, grow: rockOf('limestone') },
  slate: { bark: 'rock', tint: '#ffffff', barkM: 1, H: 1.6, grow: rockOf('slate') },
  lantern: { bark: 'rock', tint: '#ffffff', barkM: 1, H: 1.6, grow: rockOf('lantern') },
  snag: { bark: 'willow', tint: '#a8a29a', barkM: 1.4, H: 12, grow: growSnag },
  ocotillo: { bark: 'willow', tint: '#9a8c74', barkM: 0.6, H: 3.5, grow: growOcotillo },
  log: { bark: 'brown', tint: '#9a9084', barkM: 1.2, H: 1, grow: (rng, H) => growLog(rng, H) },
  birchlog: { bark: 'birch', tint: '#f2f0ea', barkM: 1.2, H: 1, grow: (rng, H) => growLog(rng, H) },
  stump: { bark: 'brown', tint: '#9a9084', barkM: 0.8, H: 1, grow: (rng) => growStump(rng) },
  tumbleweed: { bark: 'willow', tint: '#fff0c8', barkM: 0.5, H: 1, grow: (rng) => growTumbleweed(rng) },
  driftwood: { bark: 'willow', tint: '#fffaf0', barkM: 1.2, H: 1, grow: (rng, H) => growLog(rng, H, true) },
  apple: { bark: 'brown', tint: '#9c9488', barkM: 1.0, H: 6, grow: broad((H) => ({ trunk: H * 0.28, r0: 0.2, len: [H * 0.5, H * 0.35, H * 0.2], kids: [4, 3, 3], angle: [1.0, 0.8, 0.7], start: [0.6, 0.3, 0.3], gnarl: 0.24, up: 0.05, droop: 0.1, leafFrom: 2, clusterStep: 1.6, cards: 5, card: 0.85, clusterR: 0.45, leaf: 'broad' })) },
  cherry: { bark: 'cherry', tint: '#c4b8b0', barkM: 1.0, H: 8, grow: broad((H) => ({ trunk: H * 0.3, r0: 0.24, len: [H * 0.5, H * 0.32, H * 0.18], kids: [4, 3, 3], angle: [0.95, 0.8, 0.7], start: [0.6, 0.3, 0.3], gnarl: 0.2, up: 0.08, droop: 0.06, leafFrom: 2, clusterStep: 1.4, cards: 6, card: 1.0, clusterR: 0.5, leaf: 'broad', stems: 2 })) },
};

// ---- Meshing --------------------------------------------------------------------------------

/** Bark tubes: parallel-transported rings, uv in metres (u round, v up). */
function barkGeometry(limbs: Limb[], barkM: number, lo = false): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const l0 of limbs) {
    // The far version: no twigs, half the rings, fewer sides.
    if (lo && l0.r[0] < 0.04) continue;
    const l = lo && l0.p.length > 3 ? { ...l0, p: l0.p.filter((_, i) => i % 2 === 0 || i === l0.p.length - 1), r: l0.r.filter((_, i) => i % 2 === 0 || i === l0.r.length - 1) } : l0;
    const rMax = l.r[0];
    const sides = lo ? (rMax > 0.2 ? 6 : rMax > 0.08 ? 4 : 3) : rMax > 0.2 ? 9 : rMax > 0.08 ? 6 : rMax > 0.03 ? 4 : 3;
    // A frame at the first point, carried along (no twisting).
    const t0 = l.p[1].clone().sub(l.p[0]).normalize();
    let nx = Math.abs(t0.y) < 0.9 ? V3().crossVectors(t0, UP).normalize() : V3(1, 0, 0);
    let vAcc = 0;
    const base = pos.length / 3;
    let prevT = t0;
    for (let i = 0; i < l.p.length; i++) {
      const t = i < l.p.length - 1 ? l.p[i + 1].clone().sub(l.p[i]).normalize() : prevT;
      const tm = prevT.clone().add(t).normalize();
      // Parallel transport: remove the component of the old normal along the new tangent.
      nx = nx.addScaledVector(tm, -nx.dot(tm)).normalize();
      const bx = V3().crossVectors(tm, nx).normalize();
      if (i > 0) vAcc += l.p[i].distanceTo(l.p[i - 1]);
      prevT = t;
      const r = l.r[i];
      for (let k = 0; k <= sides; k++) {
        const th = (k / sides) * Math.PI * 2;
        let rr = r;
        if (l.trunk) {
          // Root flare, lobed into buttresses.
          const h = l.p[i].y;
          rr *= 1 + Math.exp(-h * 2.2) * (0.55 + 0.45 * Math.sin(5 * th)) * 0.9;
        }
        const d = nx.clone().multiplyScalar(Math.cos(th)).addScaledVector(bx, Math.sin(th));
        const p = l.p[i].clone().addScaledVector(d, rr);
        pos.push(p.x, p.y, p.z);
        nrm.push(d.x, d.y, d.z);
        uv.push((k / sides) * Math.max(1, Math.round((2 * Math.PI * Math.max(r, 0.05)) / barkM)), vAcc / barkM);
      }
    }
    const ring = sides + 1;
    for (let i = 0; i < l.p.length - 1; i++)
      for (let k = 0; k < sides; k++) {
        const a = base + i * ring + k;
        const b = a + ring;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Leaf cards: normals from the crown's shape, darker toward its heart (aLeaf.x), a random per card (aLeaf.y). */
function leafGeometry(cards: Card[], rng: Rnd): THREE.BufferGeometry | null {
  if (!cards.length) return null;
  // The crown as an ellipsoid round the cards' centres.
  const C = V3();
  for (const c of cards) C.add(c.c);
  C.multiplyScalar(1 / cards.length);
  const ext = V3(0.01, 0.01, 0.01);
  for (const c of cards) ext.max(V3(Math.abs(c.c.x - C.x), Math.abs(c.c.y - C.y), Math.abs(c.c.z - C.z)));
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const ctr: number[] = [];
  const lf: number[] = [];
  const idx: number[] = [];
  const crownN = (p: V) => V3((p.x - C.x) / ext.x, (p.y - C.y) / ext.y + 0.25, (p.z - C.z) / ext.z);
  for (const c of cards) {
    const segs = c.segs ?? 1;
    const up = c.up.clone().normalize();
    // The card's plane: `up` along it, `side` across it, facing roughly n.
    let side = V3().crossVectors(up, c.n);
    if (side.lengthSq() < 1e-4) side = V3().crossVectors(up, Math.abs(up.y) < 0.9 ? UP : V3(1, 0, 0));
    side.normalize();
    const face = V3().crossVectors(side, up).normalize();
    const r = rng.next();
    const tone = rng.next();
    const base = pos.length / 3;
    const cn = crownN(c.c);
    const dist = Math.min(1.3, cn.length());
    const ao = Math.max(0.3, Math.min(1, 0.35 + 0.65 * dist));
    for (let s = 0; s <= segs; s++) {
      const v = s / segs;
      // Along the card: from the stem (v = 0) to the tip; hanging cards run downward from their top.
      let along: V;
      let at: V;
      if (c.hang) {
        at = c.c.clone().addScaledVector(UP, -c.h * v);
        along = UP;
      } else if (segs > 1) {
        // A frond arching over: the direction tips down as it goes.
        const dir = up.clone().addScaledVector(UP, -(c.arch ?? 0) * v * 1.6).normalize();
        at = c.c.clone();
        const step = c.h / segs;
        const d0 = up.clone();
        for (let j = 0; j < s; j++) at.addScaledVector(d0.clone().addScaledVector(UP, -(c.arch ?? 0) * (j / segs) * 1.6).normalize(), step);
        along = dir;
      } else {
        at = c.c.clone().addScaledVector(up, (v - 0.5) * c.h);
        along = up;
      }
      void along;
      const vn = segs > 1 ? face.clone().addScaledVector(UP, 0.6).normalize() : V3();
      for (const u of [0, 1]) {
        const w = c.w * (segs > 1 ? 1 - v * 0.55 : 1);
        const p = at.clone().addScaledVector(side, (u - 0.5) * w);
        pos.push(p.x, p.y, p.z);
        const n = segs > 1 ? vn : face.clone().multiplyScalar(0.3).addScaledVector(crownN(p).normalize(), 0.7).normalize();
        nrm.push(n.x, n.y, n.z);
        const [tu, tv] = leafUV(c.cell, u, c.hang ? 1 - v : v);
        uv.push(tu, tv);
        ctr.push(c.c.x, c.c.y, c.c.z);
        lf.push(segs > 1 ? 0.55 + 0.45 * v : ao, r, tone);
      }
      if (s < segs) {
        const a = base + s * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aCtr', new THREE.Float32BufferAttribute(ctr, 3));
  g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(lf, 3));
  g.setIndex(idx);
  return g;
}

/** Discs closing the ends of limbs (cut logs, stumps), in the bark material. */
function capGeometry(caps: { c: V; n: V; r: number }[], barkM: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const S = 10;
  for (const cp of caps) {
    const a = Math.abs(cp.n.y) < 0.9 ? UP : V3(1, 0, 0);
    const s1 = V3().crossVectors(cp.n, a).normalize();
    const s2 = V3().crossVectors(cp.n, s1).normalize();
    const base = pos.length / 3;
    pos.push(cp.c.x, cp.c.y, cp.c.z);
    nrm.push(cp.n.x, cp.n.y, cp.n.z);
    uv.push(0.5, 0.5);
    for (let k = 0; k <= S; k++) {
      const th = (k / S) * Math.PI * 2;
      const p = cp.c.clone().addScaledVector(s1, Math.cos(th) * cp.r).addScaledVector(s2, Math.sin(th) * cp.r);
      pos.push(p.x, p.y, p.z);
      nrm.push(cp.n.x, cp.n.y, cp.n.z);
      uv.push(0.5 + (Math.cos(th) * cp.r) / barkM, 0.5 + (Math.sin(th) * cp.r) / barkM);
    }
    for (let k = 0; k < S; k++) idx.push(base, base + 1 + k, base + 2 + k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export interface TreeProto {
  bark: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry | null;
  /** The far version (no twigs, fewer and bigger leaf cards), the same size. */
  barkLo: THREE.BufferGeometry;
  leavesLo: THREE.BufferGeometry | null;
}

/**
 * A prototype of a species: bark and leaves, scaled so the tree's top is at `top`
 * (instance scale = the tree's height h, its top at h * top) and its foot at 0.
 */
export function buildTree(name: string, variant: number, top: number): TreeProto {
  const sp = TREE_SPECS[name];
  const rng = new Rnd(9973 * (variant + 1) + name.length * 131 + name.charCodeAt(0) * 7);
  const b = sp.grow(rng, sp.H);
  const withCaps = (g: THREE.BufferGeometry) => (b.caps?.length ? mergeGeometries([g, capGeometry(b.caps, sp.barkM)]) : g);
  const bark = b.solid ?? withCaps(barkGeometry(b.limbs, sp.barkM));
  const leaves = leafGeometry(b.cards, rng);
  let barkLo = b.solid ? (b.solidLo ?? b.solid.clone()) : withCaps(barkGeometry(b.limbs, sp.barkM, true));
  const loCards = b.cards.filter((c) => c.segs || rng.next() < 0.36).map((c) => (c.segs || c.hang ? c : { ...c, w: c.w * 1.6, h: c.h * 1.6 }));
  const leavesLo = leafGeometry(loCards, rng);
  // (A tumbleweed is all fine twigs, which the far version leaves out: with nothing left it keeps the near one.)
  if (!leavesLo && !barkLo.attributes.position?.count) barkLo = bark.clone();
  // Scale to put the top where the billboard's is.
  // (A card's painted leaves stop short of its corners: count it to 60% of the way out.)
  let maxY = 0;
  {
    const p = bark.attributes.position.array as Float32Array;
    for (let i = 1; i < p.length; i += 3) maxY = Math.max(maxY, p[i]);
  }
  if (leaves) {
    const p = leaves.attributes.position.array as Float32Array;
    const c = leaves.attributes.aCtr.array as Float32Array;
    for (let i = 1; i < p.length; i += 3) maxY = Math.max(maxY, c[i] + (p[i] - c[i]) * 0.6);
  }
  const k = top / maxY;
  for (const g of [bark, leaves, barkLo, leavesLo]) {
    if (!g) continue;
    g.scale(k, k, k);
    if (g.attributes.aCtr) {
      const a = g.attributes.aCtr.array as Float32Array;
      for (let i = 0; i < a.length; i++) a[i] *= k;
    }
    g.computeBoundingSphere();
    g.userData.shared = true;
  }
  // Bark uv is in metres of the nominal tree: keep it (scaling the tree scales the texture with it).
  return { bark, leaves, barkLo, leavesLo };
}

export { Rnd };
