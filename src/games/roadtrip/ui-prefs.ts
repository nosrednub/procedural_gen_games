// What the player has asked to see: how many words and numbers pop up, and whether touches
// draw glints over things. Saved in localStorage; read by ui.ts (pop-ups), feedback.ts
// (the glints) and the tablet and title card (the switches). No imports, so anything may use it.

export type Words = 'all' | 'milestones' | 'off';
const K_WORDS = 'rt.words';
const K_FX = 'rt.touchfx';
export const WORDS_LABEL: [Words, string][] = [
  ['all', 'All'],
  ['milestones', 'Just milestones'],
  ['off', 'Off'],
];

function read(): { words: Words; touchFx: boolean } {
  let words: Words = 'all';
  let touchFx = true;
  try {
    const w = localStorage.getItem(K_WORDS);
    if (w === 'all' || w === 'milestones' || w === 'off') words = w;
    if (localStorage.getItem(K_FX) === '0') touchFx = false;
  } catch {}
  return { words, touchFx };
}

const subs = new Set<() => void>();
const v = read();

export const prefs = {
  /** "+N" toasts, combo cards, objectives, key prompts, the HUD: all, only milestones (badges, new places, finished goals), or none. */
  get words(): Words {
    return v.words;
  },
  /** Glints, sparks, glows and lit lines drawn over the things touched. (The physical reactions stay.) */
  get touchFx(): boolean {
    return v.touchFx;
  },
  setWords(w: Words): void {
    v.words = w;
    try {
      localStorage.setItem(K_WORDS, w);
    } catch {}
    apply();
  },
  setTouchFx(on: boolean): void {
    v.touchFx = on;
    try {
      localStorage.setItem(K_FX, on ? '1' : '0');
    } catch {}
    apply();
  },
  on(f: () => void): void {
    subs.add(f);
  },
};

function apply(): void {
  if (typeof document !== 'undefined') {
    document.body?.classList.toggle('rt-nowords', v.words === 'off');
    document.body?.classList.toggle('rt-fewwords', v.words !== 'all');
  }
  for (const f of subs) f();
}
if (typeof document !== 'undefined') {
  if (document.body) apply();
  else addEventListener('DOMContentLoaded', apply);
}

/** Build a small "Words and scores" + "Touch effects" pair of chip rows inside `host` (title card and tablet). Keeps itself in step. */
export function mountPrefs(host: HTMLElement, cls = 'rt-prefs'): void {
  const root = document.createElement('div');
  root.className = cls;
  host.appendChild(root);
  const mk = (title: string, opts: [string, string][], cur: () => string, set: (k: string) => void) => {
    const row = document.createElement('div');
    row.className = `${cls}-row`;
    const h = document.createElement('span');
    h.textContent = title;
    row.appendChild(h);
    const chips = document.createElement('div');
    chips.className = `${cls}-chips`;
    const bs = opts.map(([k, label]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => set(k));
      chips.appendChild(b);
      return [k, b] as const;
    });
    row.appendChild(chips);
    root.appendChild(row);
    return () => bs.forEach(([k, b]) => (b.classList.toggle('on', k === cur()), b.setAttribute('aria-pressed', String(k === cur()))));
  };
  const a = mk('Words and scores', WORDS_LABEL, () => v.words, (k) => prefs.setWords(k as Words));
  const b = mk('Touch effects', [['1', 'On'], ['0', 'Off']], () => (v.touchFx ? '1' : '0'), (k) => prefs.setTouchFx(k === '1'));
  const draw = () => {
    a();
    b();
  };
  prefs.on(draw);
  draw();
}
