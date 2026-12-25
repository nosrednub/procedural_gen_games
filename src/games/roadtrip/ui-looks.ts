// "You and the car": the child's skin and top, what the hand holds, the car and its paint. One set of rows, shown in
// two places: on the title card, folded away until asked for (its button sits in the "Sit on" row, so the card is no
// longer for it), and on the tablet's page of that name (ui-pages.ts). Every choice goes on at once: two small
// pictures over the rows show it, copied from the game's own picture (main.ts `show`), since behind the card the ride
// is blurred and dark, and behind the tablet mostly hidden. What is chosen is kept in looks.ts.
import { LOOKS, looks, type Look } from './looks';

/** What "as it comes" gives this trip, as drawn (main.ts tells it, once the seed's child and car are known). */
const comes: Partial<Record<Look, number>> = {};
/** main.ts: draws the picture from the seat, then the car from outside, handing each over to be copied. */
let show: ((take: (view: HTMLCanvasElement, which: 0 | 1) => void) => void) | null = null;
/** The rows somewhere on the page: its two pictures, and how to mark what is chosen. */
interface Mount {
  host: HTMLElement;
  pics: HTMLCanvasElement[];
  mark: (() => void)[];
}
const mounts = new Set<Mount>();

const css = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;
const TICK = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#1a1c2c"/><path d="M4.4 8.3l2.5 2.5 4.8-5.2" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * The middle of what is on the screen, copied into a small picture of the shape its place has; `ax`, `ay` say which way
 * it leans where the shapes differ (0.5 the middle).
 */
export function copyView(view: HTMLCanvasElement, c: HTMLCanvasElement, ax = 0.5, ay = 0.5): void {
  // (Sharp on a fine screen, no more.)
  const w = Math.round(c.clientWidth * Math.min(2, devicePixelRatio));
  if (!w) return;
  const tall = c.clientHeight / c.clientWidth;
  const h = Math.round(w * tall);
  if (c.width !== w || c.height !== h) (c.width = w), (c.height = h);
  const r = view.getBoundingClientRect();
  const k = view.width / r.width;
  const x0 = Math.max(0, -r.left) * k;
  const y0 = Math.max(0, -r.top) * k;
  const vw = Math.min(view.width - 2 * x0, view.width);
  const vh = Math.min(view.height - 2 * y0, view.height);
  const cw = Math.min(vw, vh / tall);
  const ch = cw * tall;
  const g = c.getContext('2d')!;
  // (Sat on the left, the page turns the canvas over (side.ts), and so must a copy of it.)
  if (document.body.classList.contains('rt-left')) g.setTransform(-1, 0, 0, 1, w, 0);
  else g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(view, x0 + (vw - cw) * ax, y0 + (vh - ch) * ay, cw, ch, 0, 0, w, c.height);
}

/** The pictures again, wherever they show (nothing while folded, or before the world is built). */
export function looksDraw(): void {
  for (const m of mounts) if (!m.host.isConnected) mounts.delete(m);
  const on = [...mounts].filter((m) => m.pics.length && m.pics[0].clientWidth);
  if (!on.length || !show) return;
  // (From the seat, the arm and the window's side of it: higher up in an upright picture.)
  show((view, which) => on.forEach((m) => (which ? copyView(view, m.pics[1]) : copyView(view, m.pics[0], 0.6, innerWidth > innerHeight ? 0.74 : 0.45))));
}
const marks = () => mounts.forEach((m) => m.mark.forEach((f) => f()));

/** The world is built: the pictures can be drawn, and "as it comes" has its colours. */
export function looksReady(as: Partial<Record<Look, number>>, draw: NonNullable<typeof show>): void {
  Object.assign(comes, as);
  show = draw;
  marks();
  looksDraw();
}

export const HEAD: Record<Look, string> = { skin: 'Skin', sleeve: 'Sleeves', cloth: 'Colour', hold: 'In the hand', car: 'The car', paint: 'Paint' };
let ids = 0;
function row(k: Look, m: Mount): HTMLElement {
  const r = document.createElement('div');
  r.className = 'srow';
  const h = document.createElement('span');
  h.textContent = HEAD[k];
  h.id = `look-${k}-${++ids}`;
  const c = document.createElement('div');
  c.className = 'chips';
  c.dataset.opt = k;
  c.setAttribute('role', 'group');
  c.setAttribute('aria-labelledby', h.id);
  const bs = [['', k === 'hold' ? 'Nothing' : 'As it comes', 0] as const, ...LOOKS[k]].map(([id, name, colour]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.look = `${k}:${id}`;
    if (id && colour < 0) b.textContent = name;
    else if (id) {
      b.className = 'swatch';
      b.style.background = css(colour);
      b.title = name;
      b.setAttribute('aria-label', name);
      b.innerHTML = TICK;
    } else b.innerHTML = LOOKS[k][0][2] < 0 ? name : `<i></i>${name}`;
    b.addEventListener('click', () => looks.set(k, id));
    c.appendChild(b);
    return [id, b] as const;
  });
  const mark = () => {
    for (const [id, b] of bs) {
      const on = looks.get(k) === id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    const dot = bs[0][1].querySelector('i');
    if (dot && comes[k] !== undefined) dot.style.background = css(comes[k]!);
  };
  mark();
  m.mark.push(mark);
  r.append(h, c);
  return r;
}

const STYLE = `
#looks { gap: 8px; } #looks:not([hidden]) { display: grid; }
#start .chips #looks-fold { margin-left: 8px; border-style: dashed; } #looks-fold::after { content: ' \\25be'; } #looks-fold[aria-expanded="true"]::after { content: ' \\25b4'; }
/* The pictures stay at the top while the rows go by under them (on ground of their own), never more than a quarter of the screen high. */
.rt-looks .pics { position: sticky; top: 0; z-index: 2; display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
#looks .pics { width: min(100%, 480px, calc((25vh - 12px) * 8 / 3)); padding: 6px 0; }
#looks .pics::before { content: ''; position: absolute; inset: 0 -14px; width: auto; background: #20233a; border-radius: 0 0 10px 10px; z-index: -1; }
/* (A row gone to, by the keyboard or a script, stops below them.) */
#card:has(#looks:not([hidden])) { scroll-padding-top: calc(25vh + 8px); }
.rt-looks canvas { width: 100%; aspect-ratio: 4 / 3; border-radius: 8px; background: rgba(18, 20, 38, 0.5); display: block; }
.rt-looks .chips .swatch { position: relative; width: 40px; height: 40px; min-height: 40px; min-width: 40px; padding: 0; border-radius: 50%; }
#start #looks .swatch { width: 40px; height: 40px; min-height: 40px; padding: 0; border-radius: 50%; border: 2px solid rgba(238, 242, 255, 0.45); }
#start #looks .swatch.on { border-color: #fff; box-shadow: 0 0 0 2px #1a1c2c, 0 0 0 4px #e3a24f; }
.rt-looks .swatch svg { position: absolute; right: -3px; bottom: -3px; width: 17px; height: 17px; display: none; } .rt-looks .swatch.on svg { display: block; }
.rt-looks .chips { gap: 7px; } #start #looks .chips button:not(.swatch) { min-height: 40px; }
.rt-looks .chips button.on:not(.swatch)::before { content: '\\2713\\00a0'; } .rt-looks i { display: inline-block; width: 13px; height: 13px; border-radius: 50%; margin-right: 6px; vertical-align: -3px; border: 1px solid rgba(238, 242, 255, 0.6); }
#start #looks button:focus-visible, #looks-fold:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
`;

/** The rows into `into`, over them a place for the two pictures; the pictures themselves come when `open` is first called. */
export function looksRows(into: HTMLElement, id = ''): { host: HTMLElement; open(): void } {
  if (!document.getElementById('rt-looks-style')) {
    const st = document.createElement('style');
    st.id = 'rt-looks-style';
    st.textContent = STYLE;
    document.head.appendChild(st);
  }
  const host = document.createElement('div');
  host.className = 'rt-looks';
  if (id) host.id = id;
  const p = document.createElement('div');
  p.className = 'pics';
  const m: Mount = { host, pics: [], mark: [] };
  host.append(p, ...(Object.keys(HEAD) as Look[]).map((k) => row(k, m)));
  into.appendChild(host);
  mounts.add(m);
  return {
    host,
    open() {
      if (!m.pics.length)
        m.pics = ['The child\u2019s arm at the window', 'The car from outside'].map((label) => {
          const c = document.createElement('canvas');
          c.setAttribute('role', 'img');
          c.setAttribute('aria-label', label);
          p.appendChild(c);
          return c;
        });
      looksDraw();
    },
  };
}
looks.on(marks);

/** On the title card: the button (into `beside`, a row's chips) and the folded part (into `into`). */
export function mountLooks(beside: HTMLElement, into: HTMLElement): void {
  const b = document.createElement('button');
  b.type = 'button';
  b.id = 'looks-fold';
  b.textContent = 'You and the car';
  b.setAttribute('aria-controls', 'looks');
  b.setAttribute('aria-expanded', 'false');
  beside.appendChild(b);
  const rows = looksRows(into, 'looks');
  rows.host.hidden = true;
  b.addEventListener('click', () => {
    rows.host.hidden = !rows.host.hidden;
    b.setAttribute('aria-expanded', String(!rows.host.hidden));
    if (!rows.host.hidden) rows.open();
  });
}
