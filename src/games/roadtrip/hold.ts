// What the hand holds (looks.ts `hold`), from the choosing to the hand: the key G, the round button under a thumb, the
// quick menu and the title card all choose here. The things themselves are a chunk of their own (held.ts), fetched the
// first time one is chosen; until then this is all there is of them.
import { HOLDS, looks } from './looks';
import type { Hand3D } from './hand3d';
import type { Held } from './held';
import type { Rig } from './soundscape-synth';

const NEXT = [...HOLDS.map((h) => h[0]), ''];
/** What it is called ('nothing' for the empty hand). */
export const holdName = (id = looks.get('hold')): string => HOLDS.find((h) => h[0] === id)?.[1] ?? 'nothing';
/** The next thing, and after the last an empty hand. */
export const holdNext = (): void => looks.set('hold', NEXT[(NEXT.indexOf(looks.get('hold')) + 1) % NEXT.length]);

const BTN = `
#rt-hold { position: fixed; right: max(18px, env(safe-area-inset-right)); bottom: calc(max(18px, env(safe-area-inset-bottom)) + 62px); z-index: 20; width: 52px; height: 52px; border-radius: 50%; border: 0; padding: 0; display: none;
  background: rgba(22,18,26,.42); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); color: #fff; touch-action: manipulation; box-shadow: 0 2px 8px rgba(0,0,0,.2); align-items: center; justify-content: center; }
body.touch.riding:not(.outside) #rt-hold { display: flex; } #rt-hold svg { width: 28px; height: 28px; }
body.rt-left #rt-hold { right: auto; left: max(18px, env(safe-area-inset-left)); }`;
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M12 9v13M12 9c0-4 1-6 4-7 1 3 0 5-4 7zM12 9c4 0 6 1 7 4-3 1-5 0-7-4zM12 9c0 4-1 6-4 7-1-3 0-5 4-7zM12 9C8 9 6 8 5 5c3-1 5 0 7 4z"/></svg>';

export class Hold {
  /** The things, once fetched. */
  held: Held | null = null;
  private coming: Promise<void> | null = null;

  constructor(
    private arm: Hand3D,
    private seed: number,
    /** Once they are here: their shaders compiled, before the first is drawn. */
    private warm: () => void,
    private rig: () => Rig | null,
  ) {
    const st = document.createElement('style');
    st.textContent = BTN;
    document.head.appendChild(st);
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'rt-hold';
    b.innerHTML = ICON;
    b.setAttribute('aria-label', 'Hold something else out of the window');
    b.addEventListener('click', holdNext);
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(b);
  }
  /** What is chosen, on its way to the hand: at once if the things are here, else once they are. (Not to be had, offline: the hand stays empty.) */
  sync(done?: () => void): Promise<void> {
    if (this.held) return this.take(), done?.(), Promise.resolve();
    if (!looks.get('hold')) return done?.(), Promise.resolve();
    this.coming ??= import('./held').then(
      (m) => {
        this.held = new m.Held(this.arm, this.seed, this.rig);
      },
      () => void (this.coming = null),
    );
    return this.coming.then(() => (this.take(), done?.()));
  }
  private take(): void {
    const had = this.arm.grip;
    this.held?.choose(looks.get('hold'));
    if (!had && this.arm.grip) this.warm();
  }
}
