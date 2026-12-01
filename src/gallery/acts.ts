// Activities of the gallery's own (the rest come from the scenes' pools).
import { box } from '../engine/kit';
import { makeFigure, makeElf, Walker, arms } from '../engine/actors';
import type { Activity, ActivityDef } from '../engine/world';
import { stageFree } from './diorama';

const LETTERS = [0xffffff, 0xf8ecd0, 0xe8f0ff, 0xf6dce0];

/**
 * Posting a letter: someone walks up to the mailbox with an envelope, holds it
 * a moment, slips it into the slot (a tiny bell), looks pleased, and goes.
 */
export function letterDrop(stand: { x: number; z: number }): ActivityDef {
  return {
    id: 'letter-drop',
    radius: 0.7,
    weight: 3,
    max: 1,
    life: [25, 40],
    at: (w) => (stageFree(w, stand.x, stand.z, 0.5) ? stand : null),
    spawn(w, x, z, rng, home) {
      const who = rng.next();
      const fig = who < 0.25 ? makeElf(rng) : makeFigure(rng, { scale: who < 0.6 ? rng.range(0.62, 0.72) : 1 });
      const env = box(0.24, 0.03, 0.17, rng.pick(LETTERS), 0, -0.8, 0.1, fig.armR);
      env.castShadow = false;
      // Sometimes a little stack: a whole family's letters to the North Pole.
      let left = rng.chance(0.3) ? rng.int(2, 3) : 1;
      const wk = new Walker(w, fig, x, z, { speed: 1.6, sfx: 'snow', home });
      wk.face(x, z - 1);
      let clock = -rng.range(0.5, 1.5);
      const self: Activity = {
        update(dt) {
          if (self.done) return;
          clock += dt;
          if (clock < 0) return void arms(fig, 0, -0.4); // a look at the address
          if (clock < 1.2) return void arms(fig, 0, -0.4 - (clock / 1.2) * 1.4); // up to the slot
          if (clock < 1.6) {
            if (env.visible) {
              env.visible = false; // in it goes
              w.sound('chime', x, z);
            }
            return;
          }
          if (clock < 2.4) return void arms(fig, 0, -1.8 + ((clock - 1.6) / 0.8) * 1.8);
          if (--left > 0) {
            env.visible = true; // the next one from the stack
            clock = -0.6;
            return;
          }
          if (clock > 4.2) {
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
