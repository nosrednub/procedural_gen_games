// The pop-ups: objective (top right), combo (bottom left), key prompt (beside the hand),
// toasts ("+12" floating up), achievement banners (top centre), the place card (top left,
// on coming into a new landscape: "Southwest · Desert"). Each appears for a
// moment and fades; at most three cards show at once, the oldest giving way.

import { iconEl, type Icon } from './ui-icons';
import { side } from './side';
import { CROSS_BRIDGES } from './moments';

type Card = 'obj' | 'combo' | 'prompt' | 'ach' | 'place';

const OBJ_HOLD = 3.6;
const OBJ_DONE_HOLD = 2.8;
const COMBO_HOLD = 3.2;
const PROMPT_HOLD = 9;
const ACH_HOLD = 4.8;
const PLACE_HOLD = 4.2;
const MAX_CARDS = 3;
const MAX_TOASTS = 3;

function div(cls: string, parent?: HTMLElement, text?: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  if (text !== undefined) d.textContent = text;
  parent?.appendChild(d);
  return d;
}

/** Map a reference-frame point (1344×756) to layer pixels. */
export type Frame = { w: number; h: number; u: number };

export class Popups {
  private shown = new Map<Card, number>();
  private timers = new Map<Card, number>();
  // Objective
  private obj: HTMLDivElement;
  private objT: HTMLDivElement;
  private objV: HTMLDivElement;
  private objBar: HTMLElement;
  private objId = '';
  private objIcon: HTMLImageElement;
  private objShownFor = '';
  private objQuarter = 0;
  // Combo
  private combo: HTMLDivElement;
  private comboName: HTMLElement;
  private comboN: HTMLElement;
  private comboShown = 0;
  private comboTarget = 0;
  private comboTick = 0;
  // Prompt
  private prompt: HTMLDivElement;
  private promptKey: HTMLSpanElement;
  private promptLab: HTMLSpanElement;
  private promptMeter: SVGSVGElement;
  private promptFill: SVGPathElement;
  promptId = '';
  private promptXY: [number, number] | null = null;
  // Achievements
  private ach: HTMLDivElement;
  // The place card
  private place: HTMLDivElement;
  private placeK: HTMLDivElement;
  private placeT: HTMLDivElement;
  private achQueue: { title: string; text?: string; icon: Icon }[] = [];
  private toasts: HTMLDivElement[] = [];
  private notes: { text: string; sub?: string; icon: Icon }[] = [];
  private noteEls: HTMLDivElement[] = [];
  private noteT = 0;
  private clock = 0;

  constructor(private root: HTMLElement, private chime: () => void) {
    // Objective: target dot, title, (value / goal), a growing fill, a painted pole, and a check when done.
    this.obj = div('rtui-card rtui-obj rtui-pop', root);
    this.obj.setAttribute('role', 'status');
    this.obj.appendChild(iconEl('target'));
    const col = div('', this.obj);
    this.objT = div('t', col);
    this.objV = div('v', col);
    const bar = div('rtui-bar', col);
    this.objBar = document.createElement('i');
    bar.appendChild(this.objBar);
    this.objIcon = iconEl('pole', 'rtui-ico big', 32);
    this.obj.appendChild(this.objIcon);
    this.obj.appendChild(iconEl('check', 'chk', 24));

    // Combo: the notebook-and-compass, and a speech-bubble card beside it.
    this.combo = div('rtui-combo rtui-pop', root);
    this.combo.appendChild(iconEl('notebook', 'book', 36));
    const card = div('rtui-card', this.combo);
    card.appendChild(iconEl('leaf'));
    const lines = div('lines', card);
    this.comboName = div('t', lines);
    const v = div('v', lines);
    v.append('• Combo x');
    this.comboN = document.createElement('span');
    this.comboN.className = 'n';
    v.appendChild(this.comboN);
    card.appendChild(iconEl('plane', 'plane', 24));

    // Prompt: the curved glass meter (only with a value), the key, the label.
    this.prompt = div('rtui-prompt rtui-pop', root);
    const NS = 'http://www.w3.org/2000/svg';
    this.promptMeter = document.createElementNS(NS, 'svg');
    this.promptMeter.setAttribute('viewBox', '0 0 58 92');
    const arc = 'M 46 6 Q 54 52 12 80';
    const back = document.createElementNS(NS, 'path');
    back.setAttribute('d', arc);
    back.setAttribute('fill', 'none');
    back.setAttribute('stroke', 'rgba(255,255,255,.55)');
    back.setAttribute('stroke-width', '11');
    back.setAttribute('stroke-linecap', 'round');
    const edge = back.cloneNode() as SVGPathElement;
    edge.setAttribute('stroke', 'rgba(90,67,48,.28)');
    edge.setAttribute('stroke-width', '13');
    this.promptFill = back.cloneNode() as SVGPathElement;
    this.promptFill.setAttribute('stroke', 'rgba(255,236,180,.95)');
    this.promptFill.setAttribute('stroke-width', '6');
    this.promptFill.setAttribute('pathLength', '100');
    this.promptFill.setAttribute('stroke-dasharray', '0 100');
    this.promptMeter.append(edge, back, this.promptFill);
    this.promptMeter.style.display = 'none';
    this.prompt.appendChild(this.promptMeter);
    this.promptKey = document.createElement('span');
    this.promptKey.className = 'rtui-key';
    this.promptLab = document.createElement('span');
    this.promptLab.className = 'lab';
    this.prompt.append(this.promptKey, this.promptLab);

    // Achievement banner.
    this.ach = div('rtui-card rtui-ach rtui-pop', root);
    this.ach.setAttribute('role', 'status');

    // The place card: the part of the world, small, over the landscape's name.
    this.place = div('rtui-card rtui-place rtui-pop', root);
    this.place.setAttribute('role', 'status');
    this.place.appendChild(iconEl('map', 'rtui-ico', 32));
    const pc = div('', this.place);
    this.placeK = div('k', pc);
    this.placeT = div('t', pc);
  }

  // ---- Card bookkeeping: at most three on screen; the oldest objective/combo gives way. ----
  private show(c: Card, el: HTMLElement, hold: number): void {
    if (!this.shown.has(c)) {
      const others = [...this.shown.entries()].filter(([k]) => k !== c);
      if (others.length >= MAX_CARDS) {
        const victim = others.filter(([k]) => k === 'obj' || k === 'combo').sort((a, b) => a[1] - b[1])[0];
        if (victim) this.hideCard(victim[0]);
      }
      this.shown.set(c, this.clock);
    }
    el.classList.add('on');
    this.timers.set(c, hold);
  }
  private hideCard(c: Card): void {
    this.shown.delete(c);
    this.timers.delete(c);
    this.el(c).classList.remove('on');
    if (c === 'prompt') this.promptId = '';
    if (c === 'ach') this.achWait = 0.9;
  }
  private el(c: Card): HTMLElement {
    return c === 'obj' ? this.obj : c === 'combo' ? this.combo : c === 'prompt' ? this.prompt : c === 'place' ? this.place : this.ach;
  }

  objective(e: { id: string; title: string; value: number; goal: number; unit?: string; done?: boolean }): void {
    const unit = e.unit ?? '';
    const fmt = (n: number) => `${Math.round(n)}${unit}`;
    this.objT.textContent = e.title;
    this.objV.textContent = `(${fmt(e.value)} / ${fmt(e.goal)})`;
    const f = Math.max(0, Math.min(1, e.goal > 0 ? e.value / e.goal : 0));
    if (e.id !== this.objId) {
      // A new objective starts its fill from empty.
      this.objBar.style.transition = 'none';
      this.objBar.style.width = '0%';
      void this.objBar.offsetWidth;
      this.objBar.style.transition = '';
      this.objId = e.id;
      // The picture beside it follows the kind of objective: wire, post, animal, bridge, water.
      const kind = /^[a-z]+/.exec(e.id)?.[0] ?? '';
      const ic: Icon = ({ wire: 'pole', post: 'post', fence: 'post', animal: 'wave', bridge: 'bridge', water: 'water' } as Record<string, Icon>)[kind] ?? 'pole';
      // (A special trip has rails and ropes to follow where the road has bridges: moments.ts rideName.)
      this.objIcon.src = iconEl(kind === 'bridge' && e.title !== CROSS_BRIDGES ? 'star' : ic, '', 32).src;
    }
    this.objBar.style.width = `${(f * 100).toFixed(1)}%`;
    this.obj.classList.toggle('done', !!e.done);
    // Not a constant HUD: it shows when a new objective starts, at each quarter, and when done;
    // in between it updates quietly (and only while it happens to be showing).
    const quarter = Math.floor(f * 4);
    const fresh = e.id !== this.objShownFor;
    if (fresh || e.done || quarter > this.objQuarter) {
      this.objShownFor = e.id;
      this.objQuarter = quarter;
      this.show('obj', this.obj, e.done ? OBJ_DONE_HOLD : fresh ? OBJ_HOLD : OBJ_HOLD * 0.7);
    }
  }

  /** Into a new landscape: "Southwest" over "Desert", for a few seconds. */
  placeCard(region: string, landscape: string): void {
    this.placeK.textContent = region;
    this.placeT.textContent = landscape;
    this.place.classList.remove('on');
    void this.place.offsetWidth;
    this.show('place', this.place, PLACE_HOLD);
  }

  comboEvent(name: string, n: number): void {
    if (!this.shown.has('combo') || this.comboName.textContent !== name) this.comboShown = Math.max(1, n - 3);
    this.comboName.textContent = name;
    this.comboTarget = n;
    if (this.comboShown > n) this.comboShown = n;
    this.comboN.textContent = String(this.comboShown);
    this.show('combo', this.combo, COMBO_HOLD);
  }

  promptEvent(e: { id: string; key: string; label: string; off?: boolean; value?: number }): void {
    if (e.off) {
      if (e.id === this.promptId) this.hideCard('prompt');
      return;
    }
    if (!e.label) return;
    // (Under a finger there are no keys: holding the finger on the thing makes the gesture, score.ts autoGesture.)
    const k = document.body.classList.contains('touch') ? 'hold' : e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    this.promptKey.textContent = k;
    this.promptLab.textContent = e.label;
    const v = typeof e.value === 'number' ? Math.max(0, Math.min(1, e.value)) : null;
    this.promptMeter.style.display = v === null ? 'none' : '';
    if (v !== null) this.promptFill.setAttribute('stroke-dasharray', `${(v * 100).toFixed(1)} 100`);
    if (e.id !== this.promptId) this.promptXY = null;
    this.promptId = e.id;
    this.show('prompt', this.prompt, PROMPT_HOLD);
  }

  achievement(title: string, text: string | undefined, ic: Icon): void {
    this.achQueue.push({ title, text, icon: ic });
    if (!this.shown.has('ach') && this.achWait <= 0 && this.achQueue.length === 1) this.nextAch();
  }
  /** Set while nothing should show (title card, tablet up): banners wait for it to clear. */
  quiet = false;
  private achWait = 0;
  private nextAch(): void {
    if (this.shown.has('ach') || this.quiet) return;
    const a = this.achQueue.shift();
    if (!a) return;
    this.ach.replaceChildren();
    this.ach.appendChild(iconEl(a.icon, 'rtui-ico', 40));
    const col = div('', this.ach);
    div('k', col, 'Badge earned');
    div('t', col, a.title);
    if (a.text) div('v', col, a.text);
    void this.ach.offsetWidth;
    this.show('ach', this.ach, ACH_HOLD);
    this.chime();
  }

  /** "+12" floating up from `xy` (layer px), or a small note card if it isn't a number. */
  /** `ok` says whether a layer point is a fit place for it (in a window): stepping clear of others never takes it past one. Returns where it went (layer px). */
  toast(text: string, sub: string | undefined, xy: [number, number], note?: Icon, ok?: (x: number, y: number) => boolean): [number, number] {
    while (this.toasts.length >= MAX_TOASTS) this.toasts.shift()!.remove();
    const isNum = /^[+-]?\d/.test(text) && !note;
    const t = div(`rtui-toast rtui-pop${isNum ? '' : ' note'}`, this.root);
    if (note) t.appendChild(iconEl(note));
    t.append(text);
    if (sub) {
      const s = document.createElement('small');
      s.textContent = isNum ? sub : ` ${sub}`;
      t.appendChild(s);
    }
    t.style.left = `${xy[0]}px`;
    t.style.top = `${xy[1]}px`;
    // Never on top of one still showing: just below it (it rises away; one placed above would be caught up by it).
    // (As they are on screen now, whatever the game's clock did.)
    if (isNum) {
      const box = t.getBoundingClientRect();
      const base = this.root.getBoundingClientRect();
      let top = xy[1];
      for (let pass = 0; pass < 5; pass++) {
        const y0 = base.top + top;
        const hit = this.toasts.find((o) => {
          if (o.classList.contains('note') || !o.isConnected) return false;
          const b = o.getBoundingClientRect();
          // (One not laid out, hidden while outside the car, has no box to step clear of.)
          if (b.width < 1 || b.height < 1) return false;
          return b.right > box.left - 6 && b.left < box.right + 6 && b.bottom > y0 - 4 && b.top < y0 + box.height + 4;
        });
        if (!hit) break;
        top = hit.getBoundingClientRect().bottom - base.top + 4;
      }
      // (Not pushed far from where it was earned, nor out of the window: the oldest gives way instead.)
      if (top > xy[1] + box.height * 3 || (ok && !ok(xy[0], top))) {
        top = xy[1];
        const old = this.toasts.find((o) => !o.classList.contains('note'));
        if (old) old.remove(), (this.toasts = this.toasts.filter((x) => x !== old));
      }
      t.style.top = `${top}px`;
    }
    this.toasts.push(t);
    t.addEventListener('animationend', () => {
      t.remove();
      this.toasts = this.toasts.filter((x) => x !== t);
    });
    return [xy[0], parseFloat(t.style.top)];
  }

  /** A small note card ("New in the journal: Desert"), queued so they never pile up. */
  note(text: string, sub: string | undefined, ic: Icon): void {
    if (this.notes.length < 6) this.notes.push({ text, sub, icon: ic });
  }
  private drainNotes(dt: number, f: Frame): void {
    this.noteEls = this.noteEls.filter((n) => n.isConnected);
    if ((this.noteT -= dt) > 0 || !this.notes.length || this.noteEls.length + this.shown.size >= MAX_CARDS) return;
    const n = this.notes.shift()!;
    this.noteT = 1.6;
    // Over the inside of the car, rising from the notebook at bottom left (bottom right from the left seat; out of the hand's way).
    const y = f.h * 0.72 - this.noteEls.length * 46 * f.u;
    this.toast(n.text, n.sub, [side.x(Math.max(f.w * 0.15, 150 * f.u), f.w), y], n.icon);
    this.noteEls.push(this.toasts[this.toasts.length - 1]);
  }

  /** Each frame: count timers down, count the combo up, keep the prompt beside the hand. */
  update(dt: number, hand: () => [number, number] | null, f: Frame): void {
    this.clock += dt;
    this.achWait -= dt;
    if (!this.quiet && this.achWait <= 0 && this.achQueue.length && !this.shown.has('ach')) this.nextAch();
    if (!this.quiet) this.drainNotes(dt, f);
    for (const [c, left] of [...this.timers]) {
      const l = left - dt;
      if (l <= 0) this.hideCard(c);
      else this.timers.set(c, l);
    }
    if (this.comboShown < this.comboTarget && (this.comboTick -= dt) <= 0) {
      this.comboShown++;
      this.comboTick = 0.09;
      this.comboN.textContent = String(this.comboShown);
      this.comboN.classList.remove('bump');
      void this.comboN.offsetWidth;
      this.comboN.classList.add('bump');
    }
    if (this.shown.has('prompt')) {
      const tip = hand(); // layer px
      // Below and right of the fingertips, over the back of the hand (as in the reference); kept on screen.
      // (Worked out as from the right seat, turned over at the end: from the left it goes the other way from the hand.)
      const want: [number, number] = tip ? [side.x(tip[0], f.w) + 70 * f.u, tip[1] + 150 * f.u] : [f.w * 0.7, f.h * 0.76];
      want[0] = Math.max(80 * f.u, Math.min(f.w - 190 * f.u, want[0]));
      want[1] = Math.max(60 * f.u, Math.min(f.h - 60 * f.u, want[1]));
      const p = this.promptXY ?? want;
      const k = Math.min(1, dt * 4);
      p[0] += (want[0] - p[0]) * k;
      p[1] += (want[1] - p[1]) * k;
      this.promptXY = p;
      this.prompt.style.transform = `translate(${side.x(p[0], f.w).toFixed(1)}px, ${p[1].toFixed(1)}px) translateX(var(--from, 0px))`;
    }
  }

  get busy(): boolean {
    return this.shown.size > 0;
  }
}
