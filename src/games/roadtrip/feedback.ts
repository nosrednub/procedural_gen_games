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
// and small bonuses go to the score (score.ts `bonus`), whose "+N" floats up from
// the fingertips. Drawn on a light layer over the picture (the touch is at the
// fingertips, so the glow sits over them), projected from the world every frame.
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
import { wildlifeNear } from './wildlife';
import { REF_W, REF_H } from './paint';
import { LAYOUT } from './interior';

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
  /** The hand's gesture now ('flat' when none): a gesture makes the touch bigger. */
  pose?: string;
  /** 0 day .. 1 night. */
  night: number;
}

type Kind = Hit['kind'];
const NAMES: Record<Kind, string> = { wire: 'Wire rider', fence: 'Post counter', bridge: 'Bridge glider', trees: 'Treetop skimmer', clouds: 'Cloud surfer' };
/** How far ahead of the fingers (metres along the line) the light runs. */
const STREAK: Record<Kind, number> = { wire: 16, fence: 8, bridge: 12, trees: 0, clouds: 0 };
/** Within this many reference pixels of the line the fingers are on it (and stay on it, a little further). */
const ON = 26;
const STAY = 40;

interface Mote {
  kind: 'dust' | 'spark' | 'leaf' | 'wisp';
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

export class Feedback {
  private cv = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private motes: Mote[] = [];
  /** The line being touched: its id, kind, and since when. */
  private on: { id: string; kind: Kind; since: number; mark: number; tNext: number; u: number } | null = null;
  private lastOff = -99;
  private combo = { kind: '' as Kind | '', n: 0, sent: 0, sentT: -9, acc: 0, last: -99 };
  private birds = { n: -1, t: 0 };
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
    if ((this.measureT -= i.dt) <= 0) (this.measureT = 0.5), this.measure();
    this.streak = [];
    this.dashes = [];
    this.glow = Math.max(0, this.glow - i.dt * 4);
    this.kindNow = null;
    const hit = i.mode === 'title' || i.shut ? null : this.touching(i);
    if (hit) this.touch(i, hit);
    else if (this.on) (this.on = null), (this.lastOff = i.t);
    this.tickCombo(i);
    this.moveMotes(i.dt);
    this.draw(i);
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
    const P = this.worldAt(i, h, new THREE.Vector3());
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
        this.watchBirds(i, P);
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
          this.burst(A, 'dust', f.kind === 'stone' ? 5 : 4, 0.45 * big);
          this.burst(A, 'spark', 2, 0.25);
          this.o.sound(f.kind === 'stone' ? 'stone' : 'wood', pan);
          this.combo.acc += 1;
          this.o.play.bonus(1);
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
            this.o.play.bonus(2);
          }
        }
        this.count('bridge', i.dt * 0.5);
        break;
      }
      case 'trees': {
        if (t >= on.tNext) {
          on.tNext = t + 0.09;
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

  /** Birds on the wire near the touch: when they go up, that's the hand's doing. */
  private watchBirds(i: FeelIn, P: THREE.Vector3): void {
    if ((this.birds.t -= i.dt) > 0) return;
    this.birds.t = 0.25;
    const perched = wildlifeNear(P.x, P.z, 60).filter((b) => b.state === 'perched').length;
    if (this.birds.n >= 0 && perched <= this.birds.n - 2) {
      this.o.play.bonus(4);
      this.combo.acc += 2;
      this.o.sound('swish', clamp(i.handX, -1, 1) * 0.6);
    }
    this.birds.n = perched;
  }

  private tickCombo(i: FeelIn): void {
    const c = this.combo;
    if (!c.kind) return;
    // Off the line more than a moment: the streak ends.
    if (i.t - c.last > 1.4) {
      c.kind = '';
      c.n = c.acc = c.sent = 0;
      this.birds.n = -1;
      return;
    }
    while (c.acc >= 1) {
      c.acc -= 1;
      c.n++;
      if (c.n % 10 === 0) {
        this.o.play.bonus(c.n / 4);
        this.o.sound('chime', clamp(i.handX, -1, 1) * 0.6);
      }
    }
    // The card comes up at milestones only (5, 10, 20, 40...), not all the time the hand is on a line.
    const milestone = c.n === 5 || c.n === 10 || (c.n >= 20 && c.n % 20 === 0);
    if (milestone && c.n !== c.sent) {
      c.sent = c.n;
      c.sentT = i.t;
      progress.emit({ kind: 'combo', name: NAMES[c.kind], n: c.n });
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
      const p = this.screen(i.camera, A);
      if (!p) break;
      this.streak.push(p);
    }
    if (kind === 'bridge' || kind === 'wire') {
      const gap = kind === 'bridge' ? 1.6 : 3;
      for (let u = Math.ceil(u0 / gap) * gap; u < u0 + L * 1.4; u += gap) {
        if (!tr.at(u, A)) continue;
        const p = this.screen(i.camera, A);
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
      } else {
        Object.assign(m, { x: at.x + (Math.random() - 0.5) * spread, y: at.y, z: at.z + (Math.random() - 0.5) * spread, vx: (Math.random() - 0.5) * 2, vy: 0.5, vz: (Math.random() - 0.5) * 2, life: 1.6, r: spread * 0.4, col: '#ffffff' });
      }
      this.motes.push(m);
    }
  }

  private moveMotes(dt: number): void {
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
    const busy = this.motes.length > 0 || this.glow > 0.01 || this.streak.length > 1;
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
    // The light at the fingertips: warm, a little stronger at night.
    if (this.glow > 0.01) {
      const [x, y] = this.glowAt;
      const pulse = 0.85 + 0.15 * Math.sin(i.t * 9);
      const R = this.kindNow === 'bridge' ? 30 : 22;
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
    if (S.length > 1) {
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
      A.set(m.x + wp.x, m.y + wp.y, m.z + wp.z);
      const depth = A.distanceTo(E);
      const p = this.screen(i.camera, A);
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
    g.restore();
    g.globalCompositeOperation = 'source-over';
  }
}
