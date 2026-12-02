// Activities of the gallery's own (the rest come from the scenes' pools).
import * as THREE from 'three';
import { box } from '../engine/kit';
import { makeFigure, makeElf, Walker, arms, bend } from '../engine/actors';
import { Stock, Hop } from '../engine/stock';
import type { Chunk } from '../engine/chunks';
import type { Activity, ActivityDef, World } from '../engine/world';
import { stageFree } from './diorama';

const LETTERS = [0xffffff, 0xf8ecd0, 0xe8f0ff, 0xf6dce0];
const V = new THREE.Vector3();
const A = new THREE.Vector3();

/**
 * The mailbox's contents: a counted stock. Letters posted peek out of the slot
 * (and a little flag goes up); the postie empties it a letter at a time.
 * `mx, mz` is the pillar box's position (see parts.ts mailbox()).
 */
export function mailStock(c: Chunk, mx: number, mz: number, stand: { x: number; z: number }, n = 1): Stock {
  const CAP = 6;
  const peeks = Array.from({ length: CAP }, (_, i) => {
    const m = box(0.3, 0.03, 0.12, LETTERS[i % LETTERS.length], mx + ((i % 3) - 1) * 0.05, 1.04 + i * 0.045, mz + 0.42, c.world.scene);
    m.rotation.z = ((i % 3) - 1) * 0.08;
    m.castShadow = false;
    return m;
  });
  // The flag on the side: down when empty, up once there is mail to collect.
  const flag = new THREE.Group();
  box(0.05, 0.5, 0.05, 0x6a3a1e, 0, 0, 0, flag);
  box(0.3, 0.16, 0.04, 0xf0d040, 0.16, 0.34, 0, flag);
  flag.position.set(mx + 0.4, 0.95, mz + 0.1);
  c.world.scene.add(flag);
  const stock = new Stock({
    name: 'mail',
    x: mx,
    z: mz,
    y: 1.1,
    stand,
    n,
    cap: CAP,
    low: 0,
    high: 3,
    show(k) {
      peeks.forEach((m, i) => (m.visible = i < k));
      flag.rotation.z = k > 0 ? 0 : -1.45;
      flag.position.y = k > 0 ? 0.95 : 1.05;
    },
    slot: (_i, out) => out.set(mx, 1.1, mz + 0.5),
  });
  return c.world.addStock(stock);
}

/**
 * Posting a letter: someone walks up to the mailbox with their letters in hand
 * (they come from home, so they arrive already holding them), slips each one
 * into the slot (a tiny bell, it hops across), looks pleased, and goes. If the
 * box is full they wait a little, then take the rest home.
 */
export function letterDrop(stand: { x: number; z: number }): ActivityDef {
  const box0 = (w: World) => w.stocksOf('mail')[0];
  return {
    id: 'letter-drop',
    radius: 0.7,
    weight: 3,
    max: 1,
    life: [25, 40],
    at: (w) => {
      const s = box0(w);
      return s && s.room > 0 && stageFree(w, stand.x, stand.z, 0.5) ? stand : null;
    },
    spawn(w, x, z, rng, home) {
      const S = box0(w);
      const who = rng.next();
      const fig = who < 0.25 ? makeElf(rng) : makeFigure(rng, { scale: who < 0.6 ? rng.range(0.62, 0.72) : 1 });
      // Sometimes a little stack: a whole family's letters to the North Pole.
      let left = rng.chance(0.3) ? rng.int(2, 3) : 1;
      const col = rng.pick(LETTERS);
      const hand = Array.from({ length: left }, (_, i) => {
        const e = box(0.24, 0.03, 0.17, col, 0, -0.8 + i * 0.035, 0.1, fig.armR);
        e.castShadow = false;
        return e;
      });
      const token = box(0.24, 0.03, 0.17, col, 0, 0, 0);
      token.castShadow = false;
      token.visible = false;
      w.scene.add(token);
      const hop = new Hop(token, 0.55, 0.35);
      const wk = new Walker(w, fig, x, z, { speed: 1.6, sfx: 'snow', home });
      wk.face(S.x, S.z);
      let clock = -rng.range(0.5, 1.5);
      let wait = 0;
      let posting = false;
      const self: Activity = {
        update(dt) {
          if (self.done) return;
          if (hop.busy) {
            // The envelope crosses from the hand to the slot, then lies in the box.
            if (!hop.update(dt)) return;
            token.visible = false;
            S.put(1);
            w.sound('chime', x, z);
            posting = false;
            clock = 1.6;
            return;
          }
          clock += dt;
          if (clock < 0) return void arms(fig, 0, -0.4); // a look at the address
          if (clock < 1.2) return void arms(fig, 0, -0.4 - (clock / 1.2) * 1.4); // up to the slot
          if (clock < 1.6 && !posting && left > 0) {
            if (S.full) {
              // No room: wait a little with the letter at the slot; someone will empty it.
              if ((wait += dt) < 10) return void (clock = 1.2);
              left = -1; // takes the rest home
            } else {
              posting = true;
              const e = hand[left - 1];
              e.getWorldPosition(A);
              e.visible = false;
              left--;
              hop.start(A, S.slot(S.n, V));
              return;
            }
          }
          if (clock < 2.4) return void arms(fig, 0, -1.8 + (Math.max(0, clock - 1.6) / 0.8) * 1.8);
          if (left > 0) {
            clock = -0.6; // the next one from the stack
            return;
          }
          if (clock > 4.2 || left < 0) {
            arms(fig, 0);
            w.cue('finish', x, z);
            self.done = true;
          }
        },
      };
      return self;
    },
  };
}

/**
 * The postie: comes when the mailbox has filled up, lifts the letters out one
 * at a time into a sack, and carries them off.
 */
export function postie(stand: { x: number; z: number }): ActivityDef {
  return {
    id: 'postie',
    radius: 0.7,
    weight: 4,
    max: 1,
    urgent: true,
    life: [40, 70],
    at: (w) => {
      const s = w.stocksOf('mail')[0];
      return s && s.n >= s.high && stageFree(w, stand.x, stand.z, 0.5) ? stand : null;
    },
    spawn(w, x, z, rng, home) {
      const S = w.stocksOf('mail')[0];
      const fig = makeFigure(rng, { coat: 0x2a3f78, hat: 0xc2453f, hatStyle: 'cap', scale: rng.range(0.95, 1.05) });
      const wk = new Walker(w, fig, x, z, { speed: 1.7, sfx: 'snow', home });
      wk.face(S.x, S.z);
      // The sack, held in front: letters stand up out of its mouth as it fills.
      const sack = new THREE.Group();
      box(0.55, 0.42, 0.32, 0xb8a070, 0, 0, 0, sack);
      box(0.6, 0.08, 0.36, 0x8a6a40, 0, 0.42, 0, sack);
      const inSack = Array.from({ length: S.cap }, (_, i) => {
        const e = box(0.24, 0.02, 0.15, LETTERS[i % LETTERS.length], ((i % 3) - 1) * 0.08, 0.5 + Math.floor(i / 3) * 0.03, 0, sack);
        e.visible = false;
        return e;
      });
      sack.position.set(0, 0.45, 0.5);
      fig.torso.add(sack);
      const token = box(0.24, 0.03, 0.17, 0xf8ecd0, 0, 0, 0);
      token.castShadow = false;
      token.visible = false;
      w.scene.add(token);
      const hop = new Hop(token, 0.5, 0.4);
      let got = 0;
      let clock = -1;
      let busy = false;
      const self: Activity = {
        update(dt) {
          if (self.done) return;
          if (hop.busy) {
            if (!hop.update(dt)) return;
            token.visible = false;
            got++;
            inSack.forEach((e, i) => (e.visible = i < got));
            w.sound('puff', x, z);
            busy = false;
            clock = 0;
            return;
          }
          clock += dt;
          if (clock < 0) return void arms(fig, 0);
          const k = Math.sin(Math.min(1, clock / 0.6) * Math.PI);
          if (!S.empty && !busy) {
            bend(fig, 0.3 * k, 0.1 * k);
            arms(fig, -1.1 - 0.3 * k);
            if (clock < 0.6) return;
            if (S.take(1)) {
              busy = true;
              sack.getWorldPosition(A);
              hop.start(S.slot(S.n, V), A.setY(A.y + 0.5));
            }
            return;
          }
          // The box is bare: the sack is carried off, the flag is down.
          bend(fig, 0);
          arms(fig, -1.2);
          fig.group.userData.carry = true;
          if (clock > 0.8) {
            w.cue('finish', x, z);
            self.done = true;
          }
        },
      };
      return self;
    },
  };
}
