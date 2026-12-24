// Feeling the lines: what happens when the fingertips ride something. Every kind
// answers differently, in the world and at once, in ride and play alike:
// - a power line is plucked: a wave runs out along the strand (strips.ts) and a
//   glint runs along the wire into the fingers; birds on it go up (wildlife-wire.ts
//   watches the fingertips itself; we only notice they went);
// - a fence: a soft tick and a puff of dust and sparkle at each post going by;
// - a bridge: a rumble as the hand takes the rail, a light streak sliding into the
//   fingers, a knock at each joint;
// - tree tops: leaves shaken loose; clouds: a wisp pulled off.
// A streak that keeps going gets a name and a count (the combo card in ui-popups),
// and small bonuses go to the score (score.ts `bonus`).
//
// Every point shows on the thing that earned it: a glint where the fingers meet
// it (the real line, never the hand's stand-in for it) and a "+N" rising from
// there with a word for what it was ("wire", "fence posts", "fox"). Points from
// the scoring (score.ts) come in through `point`; small moments out there (birds
// off the wire, a hawk off its post, cows looking up: moments.ts) are taken here
// each frame, shown the same way, and the best of them ease the car for a few
// seconds (drive.ts `limitSpeed`). Seed fluff and butterflies lift from the verge
// grass under the hand in summer; snow puffs off the fence posts in winter.
// Drawn on a light layer over the picture, projected from the world every frame.
// No permanent interface: nothing shows unless something is being touched.
import * as THREE from 'three';
import { clamp } from '../../engine/rng';
import type { Sfx } from '../../engine/world';
import type { Route } from './route';
import type { Track, Hit } from './track';
import type { Play } from './score';
import { pluckWire, wireClock } from './strips';
import { progress } from './progress';
import { env } from './env';
import { REF_W, REF_H } from './paint';
import { LAYOUT } from './interior';
import { rideName, rideWord, takeMoments } from './moments';
import { limitSpeed, CRUISE } from './drive';
import { canSee, inWindow } from './sight';
import { seasonW, dayParts, fair } from './wildlife-lib';
import { prefs } from './ui-prefs';

export interface FeelIn {
  dt: number;
  t: number;
  mode: 'title' | 'ride' | 'play';
  /** The window is up: nothing to touch. */
  shut: boolean;
  hits: Hit[];
  tracks: Track[];
  /** The fingertips, reference pixels (1344×756), and their column (normalised x). */
  tip: [number, number];
  handX: number;
  camera: THREE.Camera;
  /** The eye as it is now (the head moved, head.ts): what's drawn over the picture is placed through it. */
  view?: THREE.Camera;
  /** The hand's gesture now ('flat' when none): a gesture makes the touch bigger. */
  pose?: string;
  /** 0 day .. 1 night. */
  night: number;
  /** Seen from outside the car (O): no points over the picture (they'd sit on the car's glass). */
  outside?: boolean;
}

type Kind = Hit['kind'];
const NAMES: Record<Kind, string> = { wire: 'Wire rider', fence: 'Post counter', bridge: 'Bridge glider', trees: 'Treetop skimmer', clouds: 'Cloud surfer', train: 'Train surfer', lamps: 'Lamplighter' };
/** How far ahead of the fingers (metres along the line) the light runs. */
const STREAK: Record<Kind, number> = { wire: 16, fence: 8, bridge: 12, trees: 0, clouds: 0, train: 10, lamps: 14 };
/** Within this many reference pixels of the line the fingers are on it (and stay on it, a little further). */
const ON = 26;
const STAY = 40;

/** Labels for what the streak bonus was for. */
const WORD: Record<Kind, string> = { wire: 'wire', fence: 'fence', bridge: 'bridge rail', trees: 'treetops', clouds: 'clouds', train: 'train roof', lamps: 'tunnel lamps' };
/** (A special trip has its own words for its ropes and rails: there are no tunnel lamps under the sea.) */
const wordOf = (k: Kind): string => (k === 'lamps' || k === 'bridge' || k === 'wire' ? rideWord[k] : WORD[k] ?? 'streak');
/** Open, grassy landscapes where the verge has tall grass and flowers. */
const VERGE = ['meadow', 'pasture', 'farm', 'prairie', 'vineyard'] as const;

interface Mote {
  kind: 'dust' | 'spark' | 'leaf' | 'wisp' | 'snow' | 'fluff' | 'fly';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  /** Size in metres. */
  r: number;
  spin: number;
  col: string;
}

const V = new THREE.Vector3();
const E = new THREE.Vector3();
const A = new THREE.Vector3();
const Q = new THREE.Vector3();
const TV = new THREE.Vector3();
const TQ = new THREE.Vector3();

export class Feedback {
  private cv = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private motes: Mote[] = [];
  /** The line being touched: its id, kind, and since when. */
  private on: { id: string; kind: Kind; since: number; mark: number; tNext: number; u: number } | null = null;
  private lastOff = -99;
  private combo = { kind: '' as Kind | '', n: 0, sent: 0, sentT: -9, acc: 0, last: -99 };
  /** Glints on the things touched (world points). */
  private glints: { x: number; y: number; z: number; age: number; life: number; big: number; at?: [number, number] }[] = [];
  /** Small bonuses gathered on one thing, shown together: what, how many points, where last (world). */
  private gather: { label: string; pts: number; n: number; at: THREE.Vector3; t: number } | null = null;
  /** Points just earned, held a moment so several of the same kind at once ("+12 horse" three times) show as one. */
  private held: { label: string; pts: number; n: number; at: [number, number]; t: number }[] = [];
  private outside = false;
  /** Next look for fluff or butterflies in the verge (seconds). */
  private vergeT = 4;
  private drawn = false;
  private measureT = 0;
  private sc = 1;
  /** The streak along the line (screen points, reference px) and the fingers' glow, for this frame. */
  private streak: [number, number][] = [];
  /** Bright marks along the line: x, y, and how far ahead (0 at the fingers .. 1). */
  private dashes: [number, number, number][] = [];
  private glow = 0;
  private glowAt: [number, number] = [0, 0];
  private kindNow: Kind | null = null;

  constructor(private o: { route: Route; world: THREE.Group; play: Play; sound: (k: Sfx, pan: number) => void }) {
    this.cv.id = 'rtfx';
    Object.assign(this.cv.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', zIndex: '5' });
    const view = document.getElementById('view');
    if (view?.parentNode) view.parentNode.insertBefore(this.cv, view.nextSibling);
    else document.body.appendChild(this.cv);
    this.g = this.cv.getContext('2d')!;
  }

  update(i: FeelIn): void {
    wireClock(i.t);
    this.now = i.t;
    this.cam = i.camera;
    this.lastIn = i;
    this.outside = !!i.outside;
    if (this.outside) this.held.length = 0;
    if ((this.measureT -= i.dt) <= 0) (this.measureT = 0.5), this.measure();
    this.streak = [];
    this.dashes = [];
    this.glow = Math.max(0, this.glow - i.dt * 4);
    this.kindNow = null;
    const hit = i.mode === 'title' || i.shut ? null : this.touching(i);
    if (hit) this.touch(i, hit);
    else if (this.on) (this.on = null), (this.lastOff = i.t);
    this.tickCombo(i);
    this.takeMoments(i);
    if (i.mode !== 'title' && !i.shut) this.verge(i);
    this.flushGather(i, false);
    this.flushHeld(false);
    this.moveMotes(i.dt);
    this.draw(i);
  }

  // ---- Points, where they were earned ----

  /**
   * Points earned (score.ts): show them on the thing. `id` is the line's, if it was a line (the
   * glint goes on the line where the fingers cross it); otherwise (x, y) is where it is on
   * screen (reference px), as worked out by the scoring.
   */
  point(pts: number, label: string, x: number, y: number, id?: string): void {
    if (pts < 0.5) return;
    let at: [number, number] = [x, y];
    let p: THREE.Vector3 | null = id && this.contact.id === id && this.contact.t > this.now - 0.5 ? this.contact.p : null;
    // Not the line being felt right now: find where that line crosses the hand's column.
    const li = this.lastIn;
    if (!p && id && li) {
      const tr = li.tracks.find((x) => x.id === id);
      const u = tr ? this.crossU(tr, li.camera, li.handX) : null;
      if (tr && u !== null && tr.at(u, Q)) p = Q.sub(this.o.world.position).clone();
    }
    // Along a fence everything (riding it, the posts plucked, the posts ticking by) is one tally.
    if (p && (label === 'fence' || label === 'fence post')) {
      this.add(env.snowCover > 0.3 ? 'snowy posts' : 'fence posts', pts, p, this.now, label === 'fence post' ? 1 : 0);
      return;
    }
    if (p) {
      this.glint(p, 1);
      const sp = this.screenOfWorld(p);
      if (sp) at = sp;
    } else if (id) return;
    // (An animal, the water: the scoring worked out where it is on screen.)
    else if (this.glints.length < 24) this.glints.push({ x: 0, y: 0, z: 0, age: 0, life: 0.75, big: 1, at: [x, y] });
    this.toast(pts, label, at);
  }

  /** Toasts shown lately (reference px), so a new one close by stacks above instead of on top. */
  private recent: { x: number; y: number; t: number }[] = [];
  /**
   * "+N" with its word, rising from `at` (reference px). Held a quarter second first: more of the
   * same word in that time (three horses waved at, a flock lifting) join it as one "+N horse ×3".
   */
  private toast(pts: number, label: string, at: [number, number], n = 1): void {
    if (this.outside || !inWindow(at[0], at[1])) return;
    const same = this.held.find((h) => h.label === label);
    if (same) {
      same.pts += pts;
      same.n += n;
      return;
    }
    this.held.push({ label, pts, n, at: [at[0], at[1]], t: this.now });
  }
  private flushHeld(all: boolean): void {
    for (let k = this.held.length - 1; k >= 0; k--) {
      const h = this.held[k];
      if (!all && this.now - h.t < 0.25) continue;
      this.held.splice(k, 1);
      this.show(h.pts, h.n > 1 ? `${h.label} ×${h.n}` : h.label, h.at);
    }
  }
  private show(pts: number, label: string, rest: [number, number]): void {
    const at = this.toView(rest);
    const x = at[0];
    let y = at[1];
    if (!inWindow(x, y)) return;
    // (A toast rises about 50 px over its 2.3 s.)
    const yNow = (r: { y: number; t: number }) => r.y - 50 * Math.min(1, (this.now - r.t) / 2.3);
    this.recent = this.recent.filter((r) => this.now - r.t < 2.3);
    for (let pass = 0; pass < 4; pass++) {
      const hit = this.recent.find((r) => Math.abs(r.x - x) < 90 && Math.abs(yNow(r) - y) < 40);
      if (!hit) break;
      y = yNow(hit) - 44;
    }
    this.recent.push({ x, y, t: this.now });
    progress.emit({ kind: 'toast', text: `+${Math.max(1, Math.round(pts))}`, sub: label, at: [x / REF_W, y / REF_H] });
  }

  /** The last real contact with a line: its id, the world point, when. */
  private contact = { id: '', p: new THREE.Vector3(), t: -9 };
  private now = 0;
  private lastIn: FeelIn | null = null;
  private cam: THREE.Camera | null = null;

  /**
   * A spot on the picture as the rest eye sees it (reference px) to where it is seen now, the head
   * moved: taken as far off (the things that score are out there), so a turn of the head is exact.
   */
  private toView(at: readonly number[]): [number, number] {
    const li = this.lastIn;
    if (!li?.view || li.view === li.camera) return [at[0], at[1]];
    li.camera.getWorldPosition(TV);
    TQ.set((at[0] / REF_W) * 2 - 1, 1 - (at[1] / REF_H) * 2, 0.5).unproject(li.camera).sub(TV).normalize().multiplyScalar(30).add(TV);
    const p = this.screen(li.view, TQ);
    return p ?? [at[0], at[1]];
  }

  private glint(p: THREE.Vector3, big: number): void {
    if (this.glints.length < 24) this.glints.push({ x: p.x, y: p.y, z: p.z, age: 0, life: 0.75, big });
  }

  /** A world point to reference pixels, or null. */
  private screenOfWorld(p: THREE.Vector3): [number, number] | null {
    if (!this.cam) return null;
    const wp = this.o.world.position;
    A.set(p.x + wp.x, p.y + wp.y, p.z + wp.z);
    return this.screen(this.cam, A);
  }

  /** Small bonuses on one thing (posts going by, a rail's joints): gathered and shown every second or so. */
  private add(label: string, pts: number, at: THREE.Vector3, t: number, count = 0): void {
    if (pts <= 0) return;
    if (this.gather && this.gather.label !== label) this.flushGather(null, true);
    if (!this.gather) this.gather = { label, pts: 0, n: 0, at: new THREE.Vector3(), t };
    this.gather.pts += pts;
    this.gather.n += count;
    this.gather.at.copy(at);
  }
  private flushGather(i: FeelIn | null, now: boolean): void {
    const g = this.gather;
    if (!g) return;
    if (!now && (!i || i.t - g.t < 1.6)) return;
    this.gather = null;
    if (g.pts < 0.5) return;
    // (Gone past since? Show them where the fingers are on the line now, else just keep them.)
    let at = g.at;
    let sp = this.screenOfWorld(at);
    if ((!sp || !inWindow(sp[0], sp[1])) && this.contact.t > this.now - 0.3) sp = this.screenOfWorld((at = this.contact.p));
    if (!sp || !inWindow(sp[0], sp[1])) return;
    this.glint(at, 0.8);
    // (How many posts went by, rather than a big sum: "+4" and "9 fence posts".)
    const word = g.n < 2 ? g.label : g.label === 'bridge rail' ? `bridge rail · ${g.n} joints` : `${g.n} ${g.label}`;
    this.show(g.pts, word, sp);
  }

  // ---- Moments out there (moments.ts) ----

  private takeMoments(i: FeelIn): void {
    for (const m of takeMoments()) {
      if (i.mode === 'title') continue;
      A.set(m.x, m.y, m.z);
      const p = m.pts ? this.o.play.bonus(m.pts) : 0;
      this.glint(A, 1.3);
      this.burst(A, 'spark', 4, 0.3);
      // What it threw up: leaves off a hedge, snow, a curl of smoke, a splash.
      if (m.fx === 'leaves') this.burst(A, 'leaf', 9, 0.9);
      else if (m.fx === 'snow') this.burst(A, 'snow', 10, 0.6);
      else if (m.fx === 'smoke') this.burst(A, 'wisp', 4, 1.2);
      else if (m.fx === 'splash') this.burst(A, 'spark', 6, 0.5);
      const sp = this.screenOfWorld(A);
      if (sp && p > 0) this.toast(p, m.label, sp);
      this.o.sound('swish', clamp(i.handX, -1, 1) * 0.6);
      this.combo.acc += 2;
      // The best of them: the car eases off a while, so there's time to watch.
      if (m.ease) limitSpeed('moment', CRUISE * 0.6, m.ease);
    }
  }

  // ---- The verge: seed fluff and butterflies lifting from the grass under the hand ----

  private verge(i: FeelIn): void {
    if ((this.vergeT -= i.dt) > 0) return;
    this.vergeT = 5 + Math.random() * 7;
    const r = this.o.route;
    const dp = dayParts();
    const warm = Math.max(seasonW(0) * 0.8, seasonW(1), seasonW(2) * 0.4);
    if (dp.night > 0.4 || !fair() || warm < 0.3 || env.snowCover > 0.2) return;
    // Only with the hand down low, skimming over the grass.
    if (i.tip[1] < 290) {
      this.vergeT = 1;
      return;
    }
    // Down the hand's column from the fingers: the first bit of verge grass in sight.
    const g = this.groundUnder(i);
    if (!g) return;
    const q = r.near(g.x, g.z);
    // Grass, not the road or its gravel; and an open grassy landscape there.
    if (q.dist < 5.5 || q.dist > 30) return;
    let grassy = 0;
    for (const b of VERGE) grassy += r.amount(q.s, b);
    if (grassy < 0.4) return;
    const butterflies = seasonW(1) > 0.5 && Math.random() < 0.45;
    A.set(g.x, g.y + 0.3, g.z);
    if (butterflies) this.burst(A, 'fly', 2 + Math.floor(Math.random() * 3), 1.2);
    else this.burst(A, 'fluff', 10 + Math.floor(Math.random() * 8), 1.6);
    const pts = this.o.play.bonus(1.5);
    this.glint(A, 0.7);
    const sp = this.screenOfWorld(A);
    if (sp && pts > 0) this.toast(pts, butterflies ? 'butterflies' : 'seed fluff', sp);
  }

  /**
   * The ground seen just below and ahead of the fingertips (world): the grass the hand is about
   * to pass over (ahead is to the left in the picture; the arm itself covers what's below and
   * right of the fingers).
   */
  private groundUnder(i: FeelIn): THREE.Vector3 | null {
    const cam = i.camera;
    const r = this.o.route;
    const wp = this.o.world.position;
    cam.getWorldPosition(E);
    const x = i.tip[0] - 40 - Math.random() * 60;
    for (let y = i.tip[1] + 20; y < REF_H; y += 30) {
      V.set((x / REF_W) * 2 - 1, 1 - (y / REF_H) * 2, 0.5).unproject(cam).sub(E).normalize();
      for (let d = 4; d < 40; d *= 1.15) {
        Q.copy(E).addScaledVector(V, d);
        const gx = Q.x - wp.x;
        const gz = Q.z - wp.z;
        const gy = r.ground(gx, gz);
        if (Q.y - wp.y <= gy) {
          if (!canSee(gx, gy + 0.3, gz)) break;
          return new THREE.Vector3(gx, gy, gz);
        }
      }
    }
    return null;
  }

  // ---- What the fingers are on ----

  /** The line nearest the fingertips, if they're on it. */
  private touching(i: FeelIn): Hit | null {
    let best: Hit | null = null;
    let be = Infinity;
    for (const h of i.hits) {
      const e = Math.abs(((1 - h.y) / 2) * REF_H - i.tip[1]);
      const lim = this.on && this.on.id === h.id ? STAY : ON;
      if (e < lim && e < be) (be = e), (best = h);
    }
    return best;
  }

  /** Where the fingers touch it, in world coordinates (along the view ray through the fingertips). */
  private worldAt(i: FeelIn, h: Hit, out: THREE.Vector3): THREE.Vector3 {
    i.camera.getWorldPosition(E);
    V.set(i.handX, h.y, 0.5).unproject(i.camera).sub(E).normalize();
    return out.copy(E).addScaledVector(V, h.dist).sub(this.o.world.position);
  }

  /** The line's parameter where it crosses the fingers' column (as track.ts finds it). */
  private crossU(tr: Track, cam: THREE.Camera, hx: number): number | null {
    let prev = false;
    let pu = 0;
    let best: number | null = null;
    let bd = Infinity;
    cam.getWorldPosition(E);
    for (let u = tr.from; u <= tr.to; u += tr.step) {
      if (!tr.at(u, A)) {
        prev = false;
        continue;
      }
      const d = A.distanceTo(E);
      Q.copy(A).project(cam);
      const front = Q.z < 1 && Q.z > -1;
      if (prev && front && (V.x - hx) * (Q.x - hx) <= 0 && V.x !== Q.x && d < bd) {
        bd = d;
        best = pu + ((hx - V.x) / (Q.x - V.x)) * (u - pu);
      }
      prev = front;
      V.copy(Q);
      pu = u;
    }
    return best;
  }

  private touch(i: FeelIn, h: Hit): void {
    const { t } = i;
    const pan = clamp(i.handX, -1, 1) * 0.6;
    const fresh = !this.on || this.on.id !== h.id;
    const tr = i.tracks.find((x) => x.id === h.id);
    const u = tr ? this.crossU(tr, i.camera, i.handX) : null;
    if (fresh) this.on = { id: h.id, kind: h.kind, since: t, mark: NaN, tNext: 0, u: u ?? 0 };
    const on = this.on!;
    const big = i.pose && i.pose !== 'flat' ? 1.5 : 1;
    // Where the fingers meet the line: the line itself where it crosses their column (riding
    // along, the treetops are traced lower down, but the leaves come off the real trees).
    const P = new THREE.Vector3();
    if (tr && u !== null && tr.at(u, P)) P.sub(this.o.world.position);
    else this.worldAt(i, h, P);
    this.contact.id = h.id;
    this.contact.p.copy(P);
    this.contact.t = t;
    this.kindNow = h.kind;
    this.glow = Math.min(1, this.glow + i.dt * 8);
    this.glowAt = [i.tip[0], ((1 - h.y) / 2) * REF_H];
    if (tr && u !== null) this.lightLine(i, tr, u, h.kind);
    const r = this.o.route;
    switch (h.kind) {
      case 'wire': {
        if (fresh) {
          pluckWire(P.x, P.y, P.z, t, 1.6 * big);
          this.o.sound('tap', pan);
          this.burst(P, 'spark', 5, 0.25);
          on.tNext = t + 0.3;
        } else if (t >= on.tNext) {
          // Sliding along: the strand keeps singing under the fingers.
          pluckWire(P.x, P.y, P.z, t, 0.9 * big);
          on.tNext = t + 0.32;
          if (Math.random() < 0.5) this.burst(P, 'spark', 1, 0.2);
        }
        this.count('wire', i.dt);
        break;
      }
      case 'fence': {
        const f = r.fences.find((q) => `fence:${Math.round(q.s0)}:${q.d.toFixed(1)}` === h.id);
        if (!f || u === null) break;
        const k = Math.floor((u - f.s0) / f.post);
        if (Number.isNaN(on.mark)) on.mark = k;
        else if (k !== on.mark && t >= on.tNext) {
          // A post went by under the fingers: tick, a puff off its top.
          const ps = f.s0 + Math.max(k, on.mark) * f.post;
          on.mark = k;
          on.tNext = t + (f.kind === 'stone' ? 0.3 : 0.12);
          const w = r.worldOf(ps, f.d, { x: 0, z: 0 });
          A.set(w.x, r.groundAt(ps, f.d) + f.top, w.z);
          // Snow lying on the posts in winter: it puffs off the top.
          const snowy = env.snowCover > 0.3;
          if (snowy) this.burst(A, 'snow', 6, 0.5 * big);
          else this.burst(A, 'dust', f.kind === 'stone' ? 5 : 4, 0.45 * big);
          this.burst(A, 'spark', 2, 0.25);
          this.o.sound(snowy ? 'snow' : f.kind === 'stone' ? 'stone' : 'wood', pan);
          this.combo.acc += 1;
          this.add(snowy ? 'snowy posts' : 'fence posts', this.o.play.bonus(0.5), A, t, 1);
        }
        break;
      }
      case 'bridge': {
        if (fresh) {
          this.o.sound('stone', pan);
          this.burst(P, 'spark', 6, 0.3);
        }
        const c = r.crossings[parseInt(h.id.split(':')[1], 10)];
        if (c && u !== null) {
          const k = Math.floor((u + (c.s1 - c.s0) / 2) / (c.span / 5));
          if (Number.isNaN(on.mark)) on.mark = k;
          else if (k !== on.mark) {
            // A joint in the rail: a knock, and the light skips.
            on.mark = k;
            this.o.sound('wood', pan);
            this.burst(P, 'spark', 3, 0.3 * big);
            this.combo.acc += 1;
            this.add('bridge rail', this.o.play.bonus(1), P, t, 1);
          }
        }
        this.count('bridge', i.dt * 0.5);
        break;
      }
      case 'train': {
        // The roofs going by under the palm: a hollow knock on the steel, sparks off the edge
        // (train.ts says which car it is: "boxcars", "the engine", and gives the points for them).
        if (fresh) {
          this.o.sound('tap', pan);
          this.burst(P, 'spark', 6, 0.35);
          on.tNext = t + 0.25;
        } else if (t >= on.tNext) {
          on.tNext = t + 0.25 + Math.random() * 0.2;
          this.burst(P, 'dust', 1, 0.3);
        }
        this.count('train', i.dt);
        break;
      }
      case 'lamps': {
        // The row of lamps along the tunnel wall: a soft tick and a glint as each one passes.
        if (fresh) {
          this.o.sound('tap', pan);
          this.burst(P, 'spark', 4, 0.25);
          on.tNext = t + 0.3;
        } else if (t >= on.tNext) {
          on.tNext = t + 0.4;
          this.burst(P, 'spark', 1, 0.2);
        }
        this.count('lamps', i.dt);
        break;
      }
      case 'trees': {
        if (t >= on.tNext) {
          on.tNext = t + 0.09;
          // (The leaves come off where the fingers are: on the eye's ray through the fingertips, as deep
          // as the treetop. Riding along the line is traced lower than the real tops, and leaves thrown
          // from up there swirled far above a hand down at the bottom of the window.)
          i.camera.getWorldPosition(E);
          const dist = A.copy(P).add(this.o.world.position).distanceTo(E);
          V.set(i.handX, 1 - (2 * i.tip[1]) / REF_H, 0.5).unproject(i.camera).sub(E).normalize();
          P.copy(E).addScaledVector(V, dist).sub(this.o.world.position);
          this.burst(P, 'leaf', 2 + (Math.random() < 0.5 ? 1 : 0), 1.4 * big);
          if (Math.random() < 0.12) this.o.sound('leaf', pan);
        }
        this.count('trees', i.dt * 2);
        break;
      }
      case 'clouds': {
        if (t >= on.tNext) {
          on.tNext = t + 0.18;
          this.burst(P, 'wisp', 1, 6);
          if (Math.random() < 0.1) this.o.sound('puff', pan);
        }
        this.count('clouds', i.dt);
        break;
      }
    }
    if (this.combo.kind !== h.kind) {
      this.combo.kind = h.kind;
      this.combo.n = 0;
      this.combo.sent = 0;
    }
    this.combo.last = t;
  }

  /** Seconds (or touches) on a kind count toward its streak. */
  private count(_k: Kind, amount: number): void {
    this.combo.acc += amount;
  }

  private tickCombo(i: FeelIn): void {
    const c = this.combo;
    if (!c.kind) return;
    // Off the line more than a moment: the streak ends.
    if (i.t - c.last > 1.4) {
      c.kind = '';
      c.n = c.acc = c.sent = 0;
      return;
    }
    while (c.acc >= 1) {
      c.acc -= 1;
      c.n++;
      if (c.n % 10 === 0) {
        // (A small bonus each ten, growing a little with the streak: never a big sum.)
        const p = this.o.play.bonus(Math.min(4, 1 + c.n / 20));
        this.o.sound('chime', clamp(i.handX, -1, 1) * 0.6);
        // (On the line still being ridden: the streak's points show there.)
        const word = c.kind === 'fence' ? (env.snowCover > 0.3 ? 'snowy posts' : 'fence posts') : wordOf(c.kind as Kind);
        if (p > 0 && this.contact.t > i.t - 0.5) this.add(word, p, this.contact.p, i.t);
      }
    }
    // The card comes up at milestones only (5, 10, 20, 40...), not all the time the hand is on a line.
    const milestone = c.n === 5 || c.n === 10 || (c.n >= 20 && c.n % 20 === 0);
    if (milestone && c.n !== c.sent) {
      c.sent = c.n;
      c.sentT = i.t;
      progress.emit({ kind: 'combo', name: c.kind === 'lamps' || c.kind === 'bridge' ? rideName[c.kind] : NAMES[c.kind], n: c.n });
    }
  }

  // ---- Light along the line ----

  /** The line just ahead of the fingers lights up, fading away from them; on a bridge, bright marks fixed to the rail slide in. */
  private lightLine(i: FeelIn, tr: Track, u0: number, kind: Kind): void {
    const L = STREAK[kind];
    if (!L) return;
    const n = 18;
    for (let k = 0; k <= n; k++) {
      const u = u0 + (L * k) / n;
      if (u > tr.to + 2 || !tr.at(u, A)) break;
      const p = this.screen(i.view ?? i.camera, A);
      if (!p) break;
      this.streak.push(p);
    }
    if (kind === 'bridge' || kind === 'wire') {
      const gap = kind === 'bridge' ? 1.6 : 3;
      for (let u = Math.ceil(u0 / gap) * gap; u < u0 + L * 1.4; u += gap) {
        if (!tr.at(u, A)) continue;
        const p = this.screen(i.view ?? i.camera, A);
        if (p) this.dashes.push([p[0], p[1], (u - u0) / (L * 1.4)]);
      }
    }
  }

  /** A scene point to reference pixels, or null behind the eye. */
  private screen(cam: THREE.Camera, scenePt: THREE.Vector3): [number, number] | null {
    Q.copy(scenePt).project(cam);
    if (Q.z >= 1 || Q.z <= -1) return null;
    return [((Q.x + 1) / 2) * REF_W, ((1 - Q.y) / 2) * REF_H];
  }

  // ---- Motes: dust, sparks, leaves, wisps (world coordinates) ----

  private burst(at: THREE.Vector3, kind: Mote['kind'], n: number, spread: number): void {
    const autumn = clamp(1 - Math.abs((((env.season % 4) + 4) % 4) - 2.2) / 0.8, 0, 1);
    const leafCols = autumn > 0.4 ? ['#c8742a', '#d89a32', '#a8481e', '#b8862c'] : env.season % 4 > 2.9 ? ['#8a7a5a', '#6e6248'] : ['#a8cc52', '#c4dc6a', '#86b03e', '#d8e48a'];
    for (let k = 0; k < n && this.motes.length < 160; k++) {
      const a = Math.random() * Math.PI * 2;
      const m: Mote = { kind, x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, age: 0, life: 1, r: 0.1, spin: Math.random() * 6, col: '#fff' };
      if (kind === 'spark') {
        Object.assign(m, { vx: Math.cos(a) * 1.2 * spread * 4, vy: 0.8 + Math.random() * 1.4, vz: Math.sin(a) * 1.2 * spread * 4, life: 0.45 + Math.random() * 0.3, r: 0.05 + Math.random() * 0.04 });
      } else if (kind === 'dust') {
        Object.assign(m, { vx: Math.cos(a) * 0.6, vy: 0.5 + Math.random() * 0.6, vz: Math.sin(a) * 0.6, life: 0.9 + Math.random() * 0.5, r: spread * (0.5 + Math.random() * 0.5), col: env.wet > 0.4 ? '#9aa0a0' : '#d8c8a0' });
      } else if (kind === 'leaf') {
        Object.assign(m, { x: at.x + (Math.random() - 0.5) * spread * 2, y: at.y + (Math.random() - 0.3) * spread, z: at.z + (Math.random() - 0.5) * spread * 2, vx: (Math.random() - 0.5) * 1.5, vy: 0.6 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 1.5, life: 2.2 + Math.random(), r: 0.3 + Math.random() * 0.18, col: leafCols[Math.floor(Math.random() * leafCols.length)] });
      } else if (kind === 'snow') {
        Object.assign(m, { vx: Math.cos(a) * 0.9, vy: 0.3 + Math.random() * 0.7, vz: Math.sin(a) * 0.9, life: 1.1 + Math.random() * 0.7, r: spread * (0.4 + Math.random() * 0.5), col: '#f6f9ff' });
      } else if (kind === 'fluff') {
        // Seed fluff (dandelion clocks, thistledown) out of the grass, rising on the air.
        Object.assign(m, { x: at.x + (Math.random() - 0.5) * spread * 2, y: at.y + Math.random() * 0.5, z: at.z + (Math.random() - 0.5) * spread * 2, vx: (Math.random() - 0.5) * 0.6, vy: 0.5 + Math.random() * 0.7, vz: (Math.random() - 0.5) * 0.6, life: 4 + Math.random() * 2.5, r: 0.08 + Math.random() * 0.05, col: '#fffdf2' });
      } else if (kind === 'fly') {
        const cols = ['#f2c94c', '#fbfaf2', '#e8833a', '#a8c8f0', '#f0b8d0'];
        Object.assign(m, { x: at.x + (Math.random() - 0.5) * spread, y: at.y + Math.random() * 0.4, z: at.z + (Math.random() - 0.5) * spread, vx: Math.cos(a) * 1.2, vy: 0.9 + Math.random() * 0.5, vz: Math.sin(a) * 1.2, life: 5 + Math.random() * 2, r: 0.13, col: cols[Math.floor(Math.random() * cols.length)] });
      } else {
        Object.assign(m, { x: at.x + (Math.random() - 0.5) * spread, y: at.y, z: at.z + (Math.random() - 0.5) * spread, vx: (Math.random() - 0.5) * 2, vy: 0.5, vz: (Math.random() - 0.5) * 2, life: 1.6, r: spread * 0.4, col: '#ffffff' });
      }
      this.motes.push(m);
    }
  }

  private moveMotes(dt: number): void {
    for (const gl of this.glints) gl.age += dt;
    this.glints = this.glints.filter((gl) => gl.age < gl.life);
    const wind = env.wind;
    for (const m of this.motes) {
      m.age += dt;
      if (m.kind === 'leaf') {
        // Flutter down, drifting with the wind.
        m.vy += (-1.1 - m.vy) * Math.min(1, dt * 2);
        m.vx += Math.sin(m.age * 5 + m.spin) * dt * 3 + wind * dt;
        m.spin += dt * 4;
      } else if (m.kind === 'spark') m.vy -= dt * 5;
      else if (m.kind === 'dust') (m.vx *= 1 - dt * 2), (m.vz *= 1 - dt * 2), (m.vy *= 1 - dt * 1.5);
      else if (m.kind === 'snow') (m.vx *= 1 - dt * 1.5), (m.vz *= 1 - dt * 1.5), (m.vy += (-0.6 - m.vy) * Math.min(1, dt * 1.2));
      else if (m.kind === 'fluff') {
        // Rising slowly, then hanging and drifting with the breeze.
        m.vy += (0.15 - m.vy) * Math.min(1, dt * 0.4) + Math.sin(m.age * 2 + m.spin) * dt * 0.3;
        m.vx += (wind * 0.8 - m.vx) * Math.min(1, dt * 0.5);
      } else if (m.kind === 'fly') {
        // A butterfly's wandering, up and down in jinks.
        m.vx += (Math.random() - 0.5) * dt * 8;
        m.vz += (Math.random() - 0.5) * dt * 8;
        m.vy = Math.sin(m.age * 6 + m.spin) * 0.9 + 0.25;
        m.vx *= 1 - dt * 0.6;
        m.vz *= 1 - dt * 0.6;
      }
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;
    }
    this.motes = this.motes.filter((m) => m.age < m.life);
  }

  // ---- Drawing ----

  private measure(): void {
    const view = document.getElementById('view');
    if (!view) return;
    const b = view.getBoundingClientRect();
    if (b.width < 10) return;
    const s = this.cv.style;
    s.left = view.style.left;
    s.top = view.style.top;
    s.width = `${b.width}px`;
    s.height = `${b.height}px`;
    const w = Math.round(b.width * Math.min(1.5, devicePixelRatio || 1));
    if (this.cv.width !== w) {
      this.cv.width = w;
      this.cv.height = Math.round((w * REF_H) / REF_W);
    }
    this.sc = this.cv.width / REF_W;
  }

  private draw(i: FeelIn): void {
    const g = this.g;
    const busy = this.motes.length > 0 || this.glow > 0.01 || this.streak.length > 1 || this.glints.length > 0;
    if (!busy) {
      if (this.drawn) g.clearRect(0, 0, this.cv.width, this.cv.height);
      this.drawn = false;
      return;
    }
    this.drawn = true;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.cv.width, this.cv.height);
    g.setTransform(this.sc, 0, 0, this.sc, 0, 0);
    const night = i.night;
    // (Touch effects off: no glow, lit line, sparks or glints; dust, leaves and the like are physical and stay.)
    const fx = prefs.touchFx;
    // The light at the fingertips: warm, a little stronger at night.
    if (fx && this.glow > 0.01) {
      const [x, y] = this.glowAt;
      const pulse = 0.85 + 0.15 * Math.sin(i.t * 9);
      const R = this.kindNow === 'bridge' || this.kindNow === 'train' ? 30 : 22;
      const gr = g.createRadialGradient(x, y, 0, x, y, R);
      gr.addColorStop(0, `rgba(255,246,214,${(0.55 + night * 0.2) * this.glow * pulse})`);
      gr.addColorStop(0.35, `rgba(255,220,150,${0.22 * this.glow * pulse})`);
      gr.addColorStop(1, 'rgba(255,210,140,0)');
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = gr;
      g.fillRect(x - R, y - R, R * 2, R * 2);
    }
    // Everything out in the world is seen only through the windows (not over the pillar or the cabin).
    g.save();
    g.beginPath();
    for (const poly of [LAYOUT.rear, LAYOUT.front]) {
      g.moveTo(poly[0][0], poly[0][1]);
      for (const q of poly.slice(1)) g.lineTo(q[0], q[1]);
      g.closePath();
    }
    g.clip();
    // The line lit ahead of the fingers.
    const S = this.streak;
    if (fx && S.length > 1) {
      g.globalCompositeOperation = 'lighter';
      g.lineCap = 'round';
      for (const [w, a0] of [[8, 0.2], [2.6, 0.95]] as const) {
        g.lineWidth = w;
        for (let k = 0; k + 1 < S.length; k++) {
          const f = 1 - k / (S.length - 1);
          g.strokeStyle = `rgba(255,236,190,${a0 * f ** 1.4 * this.glow})`;
          g.beginPath();
          g.moveTo(S[k][0], S[k][1]);
          g.lineTo(S[k + 1][0], S[k + 1][1]);
          g.stroke();
        }
      }
      // Marks fixed to the rail (or the wire) sliding into the fingers.
      for (const d of this.dashes) {
        const a = (1 - d[2]) * this.glow;
        g.fillStyle = `rgba(255,250,225,${0.9 * a})`;
        g.beginPath();
        g.arc(d[0], d[1], 1.8, 0, Math.PI * 2);
        g.fill();
      }
    }
    // Motes.
    i.camera.getWorldPosition(E);
    const cam = i.camera as THREE.PerspectiveCamera;
    const focal = REF_H / 2 / Math.tan(((cam.fov ?? 50) * Math.PI) / 360);
    const wp = this.o.world.position;
    for (const m of this.motes) {
      if (!fx && m.kind === 'spark') continue;
      A.set(m.x + wp.x, m.y + wp.y, m.z + wp.z);
      const depth = A.distanceTo(E);
      const p = this.screen(i.view ?? i.camera, A);
      if (!p) continue;
      const px = Math.max(0.8, (m.r * focal) / Math.max(depth, 0.5));
      const f = m.age / m.life;
      if (m.kind === 'spark') {
        g.globalCompositeOperation = 'lighter';
        const a = (1 - f) * (0.7 + 0.3 * Math.sin(m.age * 40 + m.spin));
        const s = Math.max(2, px * 3);
        g.fillStyle = `rgba(255,244,200,${a})`;
        g.fillRect(p[0] - s, p[1] - 0.6, s * 2, 1.2);
        g.fillRect(p[0] - 0.6, p[1] - s, 1.2, s * 2);
        g.beginPath();
        g.arc(p[0], p[1], 1.4, 0, Math.PI * 2);
        g.fill();
      } else if (m.kind === 'dust') {
        g.globalCompositeOperation = 'source-over';
        const r = px * (0.6 + f * 1.4);
        g.globalAlpha = 0.45 * (1 - f) * (1 - night * 0.7);
        g.fillStyle = m.col;
        g.beginPath();
        g.arc(p[0], p[1], r, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
      } else if (m.kind === 'leaf') {
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = Math.min(1, (1 - f) * 3) * (1 - night * 0.6);
        g.fillStyle = m.col;
        g.save();
        g.translate(p[0], p[1]);
        g.rotate(m.spin);
        g.scale(1, 0.45 + 0.4 * Math.abs(Math.sin(m.spin * 1.3)));
        g.beginPath();
        g.ellipse(0, 0, Math.max(2.2, px), Math.max(1.3, px * 0.55), 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(40,52,20,.55)';
        g.lineWidth = 0.8;
        g.stroke();
        g.restore();
        g.globalAlpha = 1;
      } else if (m.kind === 'snow') {
        g.globalCompositeOperation = 'source-over';
        const r = px * (0.7 + f * 1.2);
        g.globalAlpha = 0.75 * (1 - f) * (1 - night * 0.5);
        g.fillStyle = m.col;
        g.beginPath();
        g.arc(p[0], p[1], r, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
      } else if (m.kind === 'fluff') {
        g.globalCompositeOperation = 'source-over';
        const a = Math.min(1, m.age * 2, (1 - f) * 3) * (1 - night * 0.6);
        const r = Math.max(1.1, px);
        g.globalAlpha = a * 0.35;
        g.fillStyle = m.col;
        g.beginPath();
        g.arc(p[0], p[1], r * 2.2, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = a * 0.95;
        g.beginPath();
        g.arc(p[0], p[1], r * 0.8, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
      } else if (m.kind === 'fly') {
        g.globalCompositeOperation = 'source-over';
        const a = Math.min(1, m.age * 3, (1 - f) * 3) * (1 - night * 0.6);
        const r = Math.max(1.8, px);
        const flap = 0.25 + 0.75 * Math.abs(Math.sin(m.age * 16 + m.spin));
        g.globalAlpha = a;
        g.fillStyle = m.col;
        for (const sgn of [-1, 1]) {
          g.beginPath();
          g.ellipse(p[0] + sgn * r * 0.55 * flap, p[1] - r * 0.1, r * 0.6 * flap, r * 0.75, 0, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = 'rgba(40,30,20,.8)';
        g.fillRect(p[0] - 0.4, p[1] - r * 0.5, 0.8, r);
        g.globalAlpha = 1;
      } else {
        g.globalCompositeOperation = 'source-over';
        const r = px * (0.5 + f);
        const gr = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], r);
        gr.addColorStop(0, `rgba(255,255,255,${0.5 * (1 - f) * (1 - night * 0.7)})`);
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.fillRect(p[0] - r, p[1] - r, r * 2, r * 2);
      }
    }
    // Glints: a soft star on the thing that earned the points.
    g.globalCompositeOperation = 'lighter';
    for (const gl of fx ? this.glints : []) {
      A.set(gl.x + wp.x, gl.y + wp.y, gl.z + wp.z);
      const p = gl.at ? this.toView(gl.at) : this.screen(i.view ?? i.camera, A);
      if (!p) continue;
      const f = gl.age / gl.life;
      const a = Math.min(1, gl.age * 10) * (1 - f) ** 1.5;
      const R = (10 + 12 * f) * gl.big;
      const gr = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], R);
      gr.addColorStop(0, `rgba(255,248,220,${0.75 * a})`);
      gr.addColorStop(0.3, `rgba(255,226,160,${0.3 * a})`);
      gr.addColorStop(1, 'rgba(255,220,150,0)');
      g.fillStyle = gr;
      g.fillRect(p[0] - R, p[1] - R, R * 2, R * 2);
      // Four thin rays, turning a little.
      g.strokeStyle = `rgba(255,250,232,${0.85 * a})`;
      g.lineWidth = 1.1;
      const L = (7 + 9 * (1 - f)) * gl.big;
      const r0 = gl.age * 0.8;
      g.beginPath();
      for (let k = 0; k < 4; k++) {
        const an = r0 + (k * Math.PI) / 2;
        g.moveTo(p[0] + Math.cos(an) * 2, p[1] + Math.sin(an) * 2);
        g.lineTo(p[0] + Math.cos(an) * L, p[1] + Math.sin(an) * L);
      }
      g.stroke();
    }
    g.restore();
    g.globalCompositeOperation = 'source-over';
  }
}
