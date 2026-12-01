// The director keeps a scene alive and calm. It decides how many people are
// on screen (the viewer's "people" slider), gives every activity a life cycle,
// and makes every change gradual and visible:
//   arrive: new people walk in from the edge of the view, then start;
//   live:   the activity runs for its lifetime;
//   wrap:   it is asked to finish (`ending`) and stops at a natural moment;
//   leave:  its people walk off screen; anything they made stays behind.
// So the scene keeps evolving: what happens next is always something new.
import * as THREE from 'three';
import { RNG } from './rng';
import { PixelCamera } from './kit';
import { Walker, Figure, bend, arms } from './actors';
import { Activity, ActivityDef, Shared, Sfx, World, pickDef, spawnAt } from './world';

type Leave = { fig?: Figure; sfx?: Sfx; fly?: boolean; yaw?: number; speed?: number };
const leaveOf = (o: THREE.Object3D) => o.userData.leave as Leave | undefined;

/** Where loaded activities live; the chunk streamer provides this. */
export interface Stage {
  acts(): Iterable<Activity>;
  /** The groups moving things live in (to count who is on screen). */
  groups(): THREE.Object3D[];
  /** The world (chunk) at a point, with a list to register new activities in. */
  worldAt(x: number, z: number): { world: World; acts: Activity[] } | undefined;
}

interface Mover {
  obj: THREE.Object3D;
  walker?: Walker;
  /** Flying: from, to, progress. */
  /**
   * Swimming/flying: keep moving the way it faces, at its own height, turning
   * gently toward the goal, with a little body sway so it never looks paused.
   */
  fly?: { vel: THREE.Vector3; goal: THREE.Vector3; speed: number; yaw: number; ph: number; y: number };
  act?: Activity;
  away: boolean;
}

export class Director {
  private movers: Mover[] = [];
  /**
   * Things are never conjured: an arriving activity's props start hidden and
   * are put together piece by piece once its people get there (`build`), and
   * a `packUp` activity takes its props apart piece by piece before leaving.
   */
  private jobs: { act: Activity; pieces: THREE.Object3D[]; i: number; clock: number; show: boolean; then?: () => void }[] = [];
  private pops: { obj: THREE.Object3D; s: THREE.Vector3; u: number }[] = [];
  private clock = 0;
  private lastChange = -99;
  private started = false;

  constructor(
    private cam: PixelCamera,
    private shared: Shared,
    private rng: RNG,
    private stage: Stage,
    private pool: ActivityDef[] | null,
  ) {}

  /** How many activities a fresh chunk of edge `size` should get. */
  perChunk(size: number, rng: RNG): number {
    // People per activity is about 2; scale to the share of the screen a chunk covers.
    const view = 4 * Math.max(this.cam.hx, 20) * Math.max(this.cam.hz, 14);
    const expected = (this.shared.population / 2) * ((size * size) / view);
    return Math.max(0, Math.round(expected * rng.range(0.6, 1.4)));
  }

  /** People of an activity that are visible on screen (riders included). */
  private people(a: Activity): number {
    let n = 0;
    const p = new THREE.Vector3();
    for (const o of a.owned ?? [])
      if (o.visible)
        o.traverseVisible((q) => {
          if (!leaveOf(q) || q.userData.leaving) return;
          q.getWorldPosition(p);
          if (this.cam.sees(p.x, p.z, 0)) n++;
        });
    return n;
  }

  /** Everyone visible on screen right now, except those already walking out. */
  private onScreen(): number {
    let n = 0;
    const p = new THREE.Vector3();
    for (const g of this.stage.groups())
      g.traverseVisible((o) => {
        if (!leaveOf(o) || o.userData.leaving) return;
        o.getWorldPosition(p);
        if (this.cam.sees(p.x, p.z, 0)) n++;
      });
    return n;
  }

  update(dt: number, t: number): void {
    this.step(dt);
    this.clock += dt;
    if (this.clock < 0.5 && this.started) return;
    this.clock = 0;
    const cam = this.cam;
    const loaded = [...this.stage.acts()];
    this.tidy(loaded, t);
    const all = loaded.filter((a) => a.x !== undefined && !a.retired);
    // An activity is "in view" if its spot or any of its people are on screen.
    const seen = new Map<Activity, number>();
    const shown = (a: Activity) => (seen.has(a) ? seen.get(a)! : (seen.set(a, this.people(a)), seen.get(a)!));
    const inView = (a: Activity) => cam.sees(a.x!, a.z!, 2) || shown(a) > 0;

    // Life cycles: lifetimes run out, activities wrap up, finished ones leave.
    for (const a of all) {
      if (a.arriving) continue;
      if (!a.ending && t - (a.born ?? t) > (a.life ?? 1e9)) this.end(a, t);
      const grace = a.ending ? t - (a.endAt ?? t) : 0;
      if (a.done || grace > 25 || (a.ending && !inView(a))) this.retire(a, shown(a) > 0 && this.started);
    }

    // Population: compare people on screen with what the viewer asked for.
    const busy = all.filter((a) => !a.retired && !a.ending && inView(a));
    const count = this.onScreen();
    const target = this.shared.population;
    // Departures go one at a time (wait while someone is still wrapping up or
    // walking out); arrivals may overlap, since walkers-in already count.
    const settling = this.movers.some((m) => m.away) || this.jobs.some((j) => !j.show) || all.some((a) => a.ending && !a.retired && inView(a));
    if (!this.started) {
      // First look: trim silently so the opening shot is already right.
      busy.sort((a, b) => this.dist(b) - this.dist(a));
      let c = count;
      for (const a of busy) if (c > target + 1) (c -= this.people(a)), this.retire(a, false);
      this.started = true;
      return;
    }
    // Areas about to scroll into view are trimmed quietly beforehand, so
    // panning into a busy place doesn't overshoot what the viewer asked for.
    const room = Math.max(0, target - count);
    const coming = all
      .filter((a) => !a.retired && !a.ending && !a.arriving && shown(a) === 0 && !cam.sees(a.x!, a.z!, 2) && cam.sees(a.x!, a.z!, 16))
      .sort((a, b) => this.dist(a) - this.dist(b));
    let kept = 0;
    for (const a of coming) {
      const n = Math.max(1, (a.owned ?? []).filter((o) => leaveOf(o)).length);
      if (kept + n <= room + 1) kept += n;
      else this.retire(a, false);
    }
    // Being a little over is fine; numbers drift back toward the setting
    // calmly, one group at a time.
    if (count > target + 2 && t - this.lastChange > 6 && !settling) {
      // Too many: an activity with people on screen finishes up and leaves.
      // Prefer the oldest whose group fits the surplus, so we don't undershoot.
      const over = count - target;
      const withPeople = busy.filter((a) => shown(a) > 0).sort((a, b) => (a.born ?? 0) - (b.born ?? 0));
      const pick = withPeople.find((a) => shown(a) <= over) ?? withPeople.sort((a, b) => shown(a) - shown(b))[0];
      if (pick) this.end(pick, t);
      this.lastChange = t;
    } else if (count < target - 1 && t - this.lastChange > 2.5 && this.pool) {
      if (this.arrive(t)) this.lastChange = t;
    }
  }

  /**
   * Leftovers of finished activities (a snowman, a workbench) stay while you
   * can see them, then quietly go once they have been off screen for a while,
   * freeing the space for something new. The world keeps evolving.
   */
  private tidy(loaded: Activity[], t: number): void {
    const p = new THREE.Vector3();
    for (const a of loaded) {
      if (!a.retired || a.cleared || this.movers.some((m) => m.act === a)) continue;
      const visible = (a.owned ?? []).some((o) => o.visible && (o.getWorldPosition(p), this.cam.sees(p.x, p.z, 4)));
      if (visible) {
        a.retiredAt = t;
        continue;
      }
      a.retiredAt ??= t;
      if (t - a.retiredAt < 40) continue;
      for (const o of a.owned ?? []) o.visible = false;
      const obs = a.w?.obstacles;
      const i = obs && a.home ? obs.indexOf(a.home) : -1;
      if (i >= 0) obs!.splice(i, 1);
      a.cleared = true;
    }
  }

  private dist(a: Activity): number {
    return (a.x! - this.cam.target.x) ** 2 + (a.z! - this.cam.target.z) ** 2;
  }

  private end(a: Activity, t: number): void {
    a.ending = true;
    a.endAt = t;
  }

  /** Bring a new activity into view: its people walk in from the nearest edge. */
  private arrive(t: number): boolean {
    const { cam, rng } = this;
    for (let i = 0; i < 80; i++) {
      const sx = cam.target.x + rng.range(-1, 1) * (cam.hx - 4);
      const sz = cam.target.z + rng.range(-1, 1) * (cam.hz - 4);
      const slot = this.stage.worldAt(sx, sz);
      if (!slot) continue;
      const w = slot.world;
      // Respect each activity's `max` across everything already running nearby.
      const used = new Map<string, number>();
      for (const a of slot.acts) if (a.def && !a.retired) used.set(a.def.id, (used.get(a.def.id) ?? 0) + 1);
      const def = pickDef(w, this.pool!, rng, used);
      if (!def) continue;
      // Keep the whole activity inside its chunk and the view: clamp the sample.
      const a = w.area;
      const r = def.radius;
      const clampTo = (v: number, lo: number, hi: number) => (lo > hi ? NaN : Math.min(hi, Math.max(lo, v)));
      const x = clampTo(sx, Math.max(a ? a.x0 + r : -1e9, cam.target.x - cam.hx + 3), Math.min(a ? a.x1 - r : 1e9, cam.target.x + cam.hx - 3));
      const z = clampTo(sz, Math.max(a ? a.z0 + r : -1e9, cam.target.z - cam.hz + 3), Math.min(a ? a.z1 - r : 1e9, cam.target.z + cam.hz - 3));
      const p = def.at ? def.at(w, rng) : { x, z };
      // An activity that picks its own spot (`at`, e.g. on the pond) is trusted with it.
      if (!p || Number.isNaN(p.x) || Number.isNaN(p.z) || !cam.sees(p.x, p.z, -2) || (!def.at && !w.isFree(p.x, p.z, r))) continue;
      const act = spawnAt(w, def, p.x, p.z, rng.fork());
      slot.acts.push(act);
      act.update(0.001, t); // let it place everyone where they start
      this.walkIn(act);
      return true;
    }
    return false;
  }

  /** Move people to the edge of the view and walk them to where the activity placed them. */
  private walkIn(act: Activity): void {
    let n = 0;
    // Props wait, hidden, until the people arrive to put them together.
    const pieces: THREE.Object3D[] = [];
    for (const o of act.owned ?? []) {
      const leave = leaveOf(o);
      if (!leave) {
        if (o.visible) pieces.push(...this.piecesOf(o));
        continue;
      }
      if (!o.visible) continue;
      const to = o.position.clone();
      const rot = o.rotation.y;
      const from = this.edgePoint(to);
      if (leave.fly) {
        from.y = to.y;
        o.position.copy(from);
        this.movers.push({ obj: o, act, away: false, fly: this.swim(o, leave, to, to.clone().sub(from)) });
      } else if (leave.fig && act.w) {
        const wk = new Walker(act.w, leave.fig, from.x, from.z, { speed: 2.2, sfx: leave.sfx, home: act.home });
        wk.goTo(to.x, to.z);
        o.userData.arriveRot = rot;
        this.movers.push({ obj: o, act, away: false, walker: wk });
      } else continue;
      n++;
    }
    for (const q of pieces) q.visible = false;
    act.buildPieces = pieces;
    act.arriving = n;
    if (!n) this.release(act);
  }

  /** The visible meshes, lines and points of a prop, parents before children. */
  private piecesOf(o: THREE.Object3D): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    o.traverseVisible((q) => void ((q as THREE.Mesh).geometry && out.push(q)));
    return out;
  }

  private tmp = new THREE.Vector3();

  /** Steering state for a swimmer/flyer heading to `goal`, starting along `dir`. */
  private swim(o: THREE.Object3D, leave: Leave, goal: THREE.Vector3, dir: THREE.Vector3) {
    const speed = leave.speed ?? 2.4;
    const vel = dir.setY(0).normalize().multiplyScalar(speed);
    return { vel, goal: goal.clone(), speed, yaw: leave.yaw ?? 0, ph: this.rng.range(0, 6), y: goal.y };
  }

  /** A point just outside the view, on the side nearest to `p`. */
  private edgePoint(p: THREE.Vector3): THREE.Vector3 {
    const c = this.cam;
    let dx = p.x - c.target.x;
    let dz = p.z - c.target.z;
    if (Math.abs(dx) < 0.1 && Math.abs(dz) < 0.1) dx = this.rng.range(-1, 1);
    const l = Math.hypot(dx, dz);
    dx /= l;
    dz /= l;
    const k = Math.min(Math.abs((c.hx + 4) / (dx || 1e-6)), Math.abs((c.hz + 4) / (dz || 1e-6)));
    return new THREE.Vector3(c.target.x + dx * k, 0, c.target.z + dz * k);
  }

  /** People arrived: build the props piece by piece, then start the activity. */
  private release(act: Activity): void {
    const pieces = act.buildPieces ?? [];
    act.buildPieces = undefined;
    if (!pieces.length) return void (act.arriving = 0);
    act.arriving = 1; // still setting up
    this.jobs.push({ act, pieces, i: 0, clock: 0, show: true, then: () => void (act.arriving = 0) });
  }

  /** Send an activity's people away. On screen they walk off; off screen they just go. */
  private retire(a: Activity, walkAway: boolean): void {
    a.retired = true;
    // Activities that pack up take their props apart before they go.
    if (walkAway && a.def?.packUp) {
      const pieces: THREE.Object3D[] = [];
      for (const o of a.owned ?? []) if (!leaveOf(o) && o.visible) pieces.push(...this.piecesOf(o));
      if (pieces.length) {
        for (const o of a.owned ?? []) {
          const f = leaveOf(o)?.fig;
          if (f) (f.group.rotation.x = f.group.rotation.z = 0), bend(f, 0.35), arms(f, -0.9);
        }
        this.jobs.push({ act: a, pieces: pieces.reverse(), i: 0, clock: 0, show: false, then: () => this.sendOff(a, true) });
        return;
      }
    }
    this.sendOff(a, walkAway);
  }

  private sendOff(a: Activity, walkAway: boolean): void {
    // Riders climb out: tagged figures nested in a vehicle or prop are moved to
    // the top level so they can walk off, leaving the (now parked) vehicle.
    if (walkAway && a.w) {
      for (const o of [...(a.owned ?? [])]) {
        if (leaveOf(o) || !o.visible) continue;
        const riders: THREE.Object3D[] = [];
        o.traverseVisible((q) => void (q !== o && leaveOf(q) && riders.push(q)));
        for (const r of riders) {
          a.w.scene.attach(r);
          r.position.y = 0;
          a.owned!.push(r);
        }
      }
    }
    for (const o of a.owned ?? []) {
      const leave = leaveOf(o);
      if (!leave) {
        // Small loose things left in mid-air (a thrown snowball) go; anything
        // bigger that was built up high (a fort's top course, a snowman's head) stays.
        if (o.position.y > 0.4) {
          const size = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
          if (Math.max(size.x, size.y, size.z) < 0.5) o.visible = false;
        }
        continue;
      }
      if (!walkAway || !o.visible) {
        o.visible = false;
        continue;
      }
      const to = this.edgePoint(o.position);
      o.userData.leaving = true;
      if (leave.fly) {
        // Carry on the way it was heading first, then curve off toward the edge.
        const yaw = leave.yaw ?? 0;
        const ry = o.rotation.y - yaw;
        to.y = o.position.y;
        this.movers.push({ obj: o, away: true, fly: this.swim(o, leave, to, new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry))) });
      } else if (leave.fig && a.w) {
        const f = leave.fig;
        f.group.rotation.set(0, f.group.rotation.y, 0); // stand up (snow angels, sitters)
        bend(f, 0);
        arms(f, 0);
        const wk = new Walker(a.w, f, o.position.x, o.position.z, { speed: 2, sfx: leave.sfx });
        wk.goTo(to.x, to.z);
        this.movers.push({ obj: o, away: true, walker: wk });
      } else o.visible = false;
    }
  }

  /** Every frame: people walking in or out, props growing in. */
  private step(dt: number): void {
    for (let i = this.movers.length - 1; i >= 0; i--) {
      const m = this.movers[i];
      let there = false;
      if (m.walker) there = !m.walker.update(dt);
      else if (m.fly) {
        const f = m.fly;
        const p = m.obj.position;
        f.ph += dt;
        const want = this.tmp.copy(f.goal).sub(p).setY(0);
        const dist = want.length();
        // Arrivals ease in over the last few units; leavers keep their pace.
        const pace = m.away ? f.speed : Math.min(f.speed, 0.6 + dist * 0.6);
        want.normalize().multiplyScalar(pace);
        f.vel.lerp(want, Math.min(1, dt * 0.9)); // a gentle turn, never a snap
        p.x += f.vel.x * dt;
        p.z += f.vel.z * dt;
        p.y = f.y + Math.sin(f.ph * 1.7) * 0.08;
        if (f.vel.lengthSq() > 1e-4) {
          const target = Math.atan2(f.vel.x, f.vel.z) + f.yaw;
          let d = target - m.obj.rotation.y;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          m.obj.rotation.y += d * Math.min(1, dt * 3);
        }
        m.obj.rotation.z = Math.sin(f.ph * 5) * 0.06; // body sway
        there = dist < 0.3;
      }
      if (m.away && (there || !this.cam.sees(m.obj.position.x, m.obj.position.z, 3))) {
        m.obj.visible = false;
        this.movers.splice(i, 1);
      } else if (!m.away && there) {
        if (m.obj.userData.arriveRot !== undefined) m.obj.rotation.y = m.obj.userData.arriveRot;
        this.movers.splice(i, 1);
        if (m.act && --m.act.arriving! <= 0) this.release(m.act);
      }
    }
    // Building and packing: one piece at a time, a soft tap every few pieces.
    // Bigger props take longer (about 0.25 s a piece, 2-8 s in all).
    for (let i = this.jobs.length - 1; i >= 0; i--) {
      const j = this.jobs[i];
      const every = Math.min(0.25, Math.max(2, Math.min(8, j.pieces.length * 0.25)) / j.pieces.length);
      j.clock += dt;
      while (j.clock >= every && j.i < j.pieces.length) {
        j.clock -= every;
        const q = j.pieces[j.i++];
        if (j.show) {
          q.visible = true;
          this.pops.push({ obj: q, s: q.scale.clone(), u: 0 });
        } else q.visible = false;
        if (j.i % 3 === 0 && j.act.x !== undefined) j.act.w?.sound('tap', j.act.x, j.act.z);
      }
      if (j.i >= j.pieces.length) {
        this.jobs.splice(i, 1);
        j.then?.();
      }
    }
    // Each new piece settles into place with a quick ease-out from 40% size.
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const g = this.pops[i];
      g.u = Math.min(1, g.u + dt / 0.2);
      const e = 0.4 + 0.6 * (1 - (1 - g.u) ** 3);
      g.obj.scale.copy(g.s).multiplyScalar(g.u >= 1 ? 1 : e);
      if (g.u >= 1) this.pops.splice(i, 1);
    }
  }
}
