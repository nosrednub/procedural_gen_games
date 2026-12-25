// The car radio: old public-domain audio stories (LibriVox readings, streamed from archive.org) as an
// alternative to the ambient music. Three choices: Music, Stories, Quiet. Persisted; R toggles in game.
//
// The story plays through an <audio> element routed into the game's audio graph (Ambience.radioRig(), a bus
// straight into the master fader), so it follows the master volume. While a story plays the music fades out and the
// road and ambience duck a little, like turning up a car radio. With `?silent` (or on a dev server without
// `?sound`) the graph is never built, so nothing plays. If the network fails, the radio says so quietly and
// goes back to the music.
import { Ambience } from '../../engine/audio';

export type SoundChoice = 'music' | 'stories' | 'quiet';
export interface Story {
  title: string;
  by: string;
  url: string;
  /** Archive.org item page (for credits). */
  page: string;
  mins: number;
}

const dl = (id: string, file: string) => `https://archive.org/download/${id}/${file}`;
const pg = (id: string) => `https://archive.org/details/${id}`;
const AES = 'aesopforchildren_1308_librivox';
const POT = 'collectionofbeatrixpotterstories_1409_librivox';
const ENG = 'english_fairy_tales_joy_librivox';
const GRI = 'grimms_english_librivox';
const AND = 'andersens_fairytales_librivox';
const MWW = 'motherwestwind_why_0907_librivox';
const VEL = 'velveteen_rabbit_librivox';

/** Gentle, short stories for a car ride. All LibriVox recordings (public domain), CC-friendly CORS from archive.org. */
export const STORIES: Story[] = [
  { title: 'The Tale of Peter Rabbit', by: 'Beatrix Potter', url: dl(POT, 'collectionofbeatrixpotterstories_01_potter_64kb.mp3'), page: pg(POT), mins: 7 },
  { title: 'The Lion and the Mouse, and other fables', by: 'Aesop', url: dl(AES, 'theaesopforchildren_05_aesop_64kb.mp3'), page: pg(AES), mins: 6 },
  { title: 'The Story of the Three Little Pigs', by: 'Joseph Jacobs', url: dl(ENG, 'english_fairy_tales_14_64kb.mp3'), page: pg(ENG), mins: 6 },
  { title: 'The Tale of Mr. Jeremy Fisher', by: 'Beatrix Potter', url: dl(POT, 'collectionofbeatrixpotterstories_04_potter_64kb.mp3'), page: pg(POT), mins: 5 },
  { title: 'The Ants and the Grasshopper, and other fables', by: 'Aesop', url: dl(AES, 'theaesopforchildren_08_aesop_64kb.mp3'), page: pg(AES), mins: 4 },
  { title: 'The Story of the Three Bears', by: 'Joseph Jacobs', url: dl(ENG, 'english_fairy_tales_18_64kb.mp3'), page: pg(ENG), mins: 8 },
  { title: 'The Tale of Jemima Puddle-Duck', by: 'Beatrix Potter', url: dl(POT, 'collectionofbeatrixpotterstories_05_potter_64kb.mp3'), page: pg(POT), mins: 7 },
  { title: 'The Travelling Musicians', by: 'Brothers Grimm', url: dl(GRI, 'grimm_04_travellingmusicians_64kb.mp3'), page: pg(GRI), mins: 9 },
  { title: 'Henny Penny', by: 'Joseph Jacobs', url: dl(ENG, 'english_fairy_tales_20_64kb.mp3'), page: pg(ENG), mins: 5 },
  { title: 'Why Reddy Fox Wears Red', by: 'Thornton W. Burgess', url: dl(MWW, 'motherwestwind_why_04_burgess_64kb.mp3'), page: pg(MWW), mins: 11 },
  { title: 'The Elves and the Shoemaker', by: 'Brothers Grimm', url: dl(GRI, 'grimm_39_theelves_64kb.mp3'), page: pg(GRI), mins: 5 },
  { title: 'The Hare and the Tortoise, and other fables', by: 'Aesop', url: dl(AES, 'theaesopforchildren_32_aesop_64kb.mp3'), page: pg(AES), mins: 7 },
  { title: 'Johnny-Cake', by: 'Joseph Jacobs', url: dl(ENG, 'english_fairy_tales_28_64kb.mp3'), page: pg(ENG), mins: 6 },
  { title: 'The Tale of Two Bad Mice', by: 'Beatrix Potter', url: dl(POT, 'collectionofbeatrixpotterstories_07_potter_64kb.mp3'), page: pg(POT), mins: 6 },
  { title: 'The Real Princess', by: 'Hans Christian Andersen', url: dl(AND, 'fairytales_03_andersen_64kb.mp3'), page: pg(AND), mins: 3 },
  { title: 'The Velveteen Rabbit', by: 'Margery Williams', url: dl(VEL, 'the_velveteen_rabbit_williams_64kb.mp3'), page: pg(VEL), mins: 29 },
];

const KEY = 'rt.sound';
const KEY_N = 'rt.story';
const LABEL: Record<SoundChoice, string> = { music: 'Music', stories: 'Stories', quiet: 'Quiet' };
const ORDER: SoundChoice[] = ['music', 'stories', 'quiet'];
/** What the car radio does to the rest of the mix while a story plays. */
const DUCK: Record<SoundChoice, [number, number]> = { music: [1, 1], stories: [0, 0.5], quiet: [0, 1] };

class Radio {
  choice: SoundChoice = 'music';
  index = 0;
  /** Set when a story could not be loaded: the radio shows it instead of the title until the next change. */
  failed = false;
  /** Paused by hand (the story holds its place; for Music, the music is muted). Cleared by picking or skipping. */
  paused = false;
  private audio: Ambience | null = null;
  private tip: (text: string, secs: number) => void = () => {};
  private el: HTMLAudioElement | null = null;
  private gain: GainNode | null = null;
  private wired = false;
  private fails = 0;
  private subs = new Set<() => void>();
  private readonly silent = new URLSearchParams(location.search).has('silent');

  constructor() {
    try {
      const c = localStorage.getItem(KEY) as SoundChoice | null;
      if (c && ORDER.includes(c)) this.choice = c;
      const n = +(localStorage.getItem(KEY_N) ?? 0);
      if (Number.isFinite(n) && n >= 0) this.index = Math.floor(n) % STORIES.length;
    } catch {}
  }

  get story(): Story {
    return STORIES[this.index];
  }
  /** True while a story is audibly on. */
  get playing(): boolean {
    return !!this.el && !this.el.paused && this.choice === 'stories' && !this.paused;
  }
  /** The audio element (for tests). */
  get element(): HTMLAudioElement | null {
    return this.el;
  }

  /** Hook up to the game's audio, and a place to show tips. Call once. */
  attach(audio: Ambience, tip: (text: string, secs: number) => void): void {
    this.audio = audio;
    this.tip = tip;
    this.applyDuck();
    // The audio graph only exists after the first click, so look for it now and then.
    setInterval(() => this.sync(), 700);
  }

  on(fn: () => void): void {
    this.subs.add(fn);
  }
  private changed(): void {
    for (const f of this.subs) f();
  }

  set(c: SoundChoice, say = true, save = true): void {
    this.failed = false;
    this.fails = 0;
    this.paused = false;
    this.choice = c;
    if (save)
      try {
        localStorage.setItem(KEY, c);
      } catch {}
    this.applyDuck();
    this.sync();
    this.changed();
    if (say) this.tip(c === 'stories' ? `radio: ${this.story.title}` : c === 'music' ? 'radio: music' : 'radio off: just the road', 4);
  }

  /** R: back and forth between Music and Stories (from Quiet, to Music). */
  toggle(): void {
    this.pick(this.choice === 'music' ? 'stories' : 'music');
  }

  /**
   * The player chose by hand (a click or a key, so inside a user gesture): Music or Stories turns the
   * sound on then and there, even on the title card (and on the development server, where pages are
   * otherwise quiet), so a story starts playing as soon as it's picked.
   */
  pick(c: SoundChoice): void {
    if (c !== 'quiet') this.wake();
    this.set(c);
  }

  /** Turn the sound on (inside a user gesture), if it was not. */
  private wake(): void {
    if (this.silent) return;
    Ambience.optIn();
    this.audio?.start().then(() => this.sync()).catch(() => {});
  }

  /** The play/pause button: pauses the story (or mutes the music); pressing again carries on. From Quiet it starts the music. */
  togglePause(): void {
    if (this.choice === 'quiet') return this.pick('music');
    if (this.failed) return this.pick('stories');
    this.paused = !this.paused;
    if (!this.paused) this.wake();
    this.applyDuck();
    this.sync();
    this.changed();
  }

  next(step = 1, keepFails = false): void {
    this.index = (this.index + step + STORIES.length) % STORIES.length;
    try {
      localStorage.setItem(KEY_N, String(this.index));
    } catch {}
    this.failed = false;
    if (!keepFails) this.fails = 0;
    if (this.paused) {
      this.paused = false;
      this.applyDuck();
    }
    if (this.choice === 'stories') this.wake();
    if (this.el) this.el.removeAttribute('src');
    this.sync();
    this.changed();
    if (this.choice === 'stories') this.tip(`radio: ${this.story.title}`, 4);
  }
  prev(): void {
    this.next(-1);
  }

  private applyDuck(): void {
    const [m, a] = this.paused && this.choice === 'music' ? [0, 1] : DUCK[this.choice];
    this.audio?.setDuck(m, a);
  }

  /** Make the audio element agree with the choice: wire it in once the graph exists, play or pause. */
  private sync(): void {
    if (this.silent) return;
    const want = this.choice === 'stories' && !this.paused;
    if (!this.el) {
      if (!want) return;
      const rig = this.audio?.radioRig();
      if (!rig) return; // before the first click, or ?silent
      const el = (this.el = new Audio());
      el.crossOrigin = 'anonymous';
      el.preload = 'none';
      el.addEventListener('ended', () => this.next());
      el.addEventListener('error', () => this.fail());
      el.addEventListener('playing', () => ((this.fails = 0), (this.failed = false), this.changed()));
      el.addEventListener('pause', () => this.changed());
      this.gain = rig.ctx.createGain();
      this.gain.gain.value = 0;
      rig.ctx.createMediaElementSource(el).connect(this.gain).connect(rig.out);
      this.wired = true;
    }
    const el = this.el;
    const g = this.gain;
    const ctx = this.audio?.ctx;
    if (!g || !ctx || !this.wired) return;
    if (want) {
      if (this.failed) return;
      if (!el.src || !el.src.endsWith(this.story.url.split('/').pop()!)) el.src = this.story.url;
      g.gain.cancelScheduledValues(ctx.currentTime);
      g.gain.setTargetAtTime(1, ctx.currentTime, 0.5);
      if (el.paused) el.play().catch((e: unknown) => ((e as Error)?.name === 'NotAllowedError' ? undefined : this.fail()));
    } else if (!el.paused) {
      g.gain.cancelScheduledValues(ctx.currentTime);
      g.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
      setTimeout(() => (this.choice !== 'stories' || this.paused) && el.pause(), 900);
    }
  }

  /** A story would not load: try the next one, and if two in a row fail, say so and go back to the music. */
  private fail(): void {
    if (this.choice !== 'stories') return;
    if (++this.fails < 2) return void this.next(1, true);
    this.failed = true;
    this.choice = 'music'; // (the saved choice stays Stories, so it is tried again next time)
    this.applyDuck();
    this.tip('the radio has lost its signal; the music is back', 6);
    this.changed();
  }

  /** Build the Music / Stories / Quiet choice (with the title and prev/next) inside `host`. Keeps itself up to date. */
  mount(host: HTMLElement): void {
    css();
    const root = document.createElement('div');
    root.className = 'rt-snd';
    host.appendChild(root);
    const row = document.createElement('div');
    row.className = 'rt-snd-row';
    const btns = ORDER.map((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = LABEL[c];
      b.addEventListener('click', () => this.pick(c));
      row.appendChild(b);
      return b;
    });
    const now = document.createElement('div');
    now.className = 'rt-snd-now';
    const pb = document.createElement('button');
    pb.type = 'button';
    pb.textContent = '⏮';
    pb.title = 'previous story';
    pb.addEventListener('click', () => this.prev());
    const nb = document.createElement('button');
    nb.type = 'button';
    nb.textContent = '⏭';
    nb.title = 'next story';
    nb.addEventListener('click', () => this.next());
    const title = document.createElement('span');
    now.append(pb, title, nb);
    // On the development server pages are quiet until asked: say how to turn the sound on.
    const hint = document.createElement('div');
    hint.className = 'rt-snd-hint';
    hint.textContent = 'sound is off on this test server: pick Music or Stories to turn it on';
    root.append(row, now, hint);
    let seenIn = false;
    const draw = () => {
      if (seenIn && !root.isConnected) return void this.subs.delete(draw); // (a page that was re-rendered drops its host)
      seenIn ||= root.isConnected;
      ORDER.forEach((c, i) => btns[i].classList.toggle('on', c === this.choice));
      const s = this.story;
      const stories = this.choice === 'stories';
      now.style.display = stories || this.failed ? '' : 'none';
      title.textContent = this.failed ? 'the radio has lost its signal' : `${s.title} · ${s.by}`;
      pb.disabled = nb.disabled = this.failed;
      hint.style.display = !this.silent && Ambience.quietDev() ? '' : 'none';
      // (While a story plays, a small marker; it's loading until the first sound arrives.)
      if (stories && !this.failed) title.textContent = `${this.playing ? '▶ ' : '… '}${title.textContent}`;
    };
    this.subs.add(draw);
    draw();
  }
}

/**
 * A compact radio strip for the tablet's footer: Music / Stories / Quiet, back, play-pause, next, the title and the
 * master volume. Big tap targets. `host` keeps it for good (it is built once and follows the radio).
 */
export function mountStrip(host: HTMLElement): void {
  css();
  const r = radio;
  const root = document.createElement('div');
  root.className = 'rt-strip';
  const mk = (txt: string, title: string, fn: () => void, cls = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = txt;
    b.title = title;
    b.setAttribute('aria-label', title);
    if (cls) b.className = cls;
    b.addEventListener('click', fn);
    return b;
  };
  const modes = document.createElement('div');
  modes.className = 'm';
  const mb = ORDER.map((c) => mk(LABEL[c], LABEL[c], () => r.pick(c)));
  modes.append(...mb);
  const prev = mk('\u23EE\uFE0E', 'previous story', () => r.prev(), 'ic');
  const pp = mk('\u25B6\uFE0E', 'play / pause', () => r.togglePause(), 'ic pp');
  const next = mk('\u23ED\uFE0E', 'next story', () => r.next(), 'ic');
  const tr = document.createElement('div');
  tr.className = 't';
  const now = document.createElement('span');
  now.className = 'now';
  tr.appendChild(now);
  const vol = document.createElement('label');
  vol.className = 'v';
  const vi = document.createElement('span');
  vi.textContent = 'Vol';
  const sl = document.createElement('input');
  sl.type = 'range';
  sl.min = '0';
  sl.max = '1';
  sl.step = '0.01';
  sl.setAttribute('aria-label', 'volume');
  vol.append(vi, sl);
  const src = document.getElementById('v-master') as HTMLInputElement | null;
  if (src) {
    sl.value = src.value;
    sl.addEventListener('input', () => {
      src.value = sl.value;
      src.dispatchEvent(new Event('input', { bubbles: true }));
    });
    src.addEventListener('input', () => (sl.value = src.value));
    setInterval(() => document.activeElement !== sl && (sl.value = src.value), 400);
  } else sl.disabled = true;
  const hint = document.createElement('div');
  hint.className = 'h';
  hint.textContent = 'tap Music or Stories to turn the sound on';
  root.append(modes, prev, pp, next, tr, vol, hint);
  host.appendChild(root);
  const draw = () => {
    ORDER.forEach((c, i) => (mb[i].classList.toggle('on', c === r.choice), mb[i].setAttribute('aria-pressed', String(c === r.choice))));
    root.dataset.c = r.choice;
    const off = r.choice === 'quiet' || r.paused;
    pp.textContent = off ? '\u25B6\uFE0E' : '\u275A\u275A\uFE0E';
    prev.disabled = next.disabled = r.choice !== 'stories';
    now.textContent = r.failed ? 'the radio has lost its signal' : r.choice === 'stories' ? `${r.paused ? '\u275A\u275A ' : r.playing ? '' : '\u2026 '}${r.story.title}` : r.choice === 'music' ? (r.paused ? 'music paused' : 'music') : 'quiet: just the road';
    hint.style.display = !new URLSearchParams(location.search).has('silent') && Ambience.quietDev() ? '' : 'none';
  };
  r.on(draw);
  draw();
}

let styled = false;
function css(): void {
  if (styled) return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = `
.rt-snd { display: grid; gap: 6px; }
.rt-snd-row { display: flex; gap: 6px; }
.rt-snd button { font: inherit; color: inherit; background: rgba(120, 120, 140, 0.22); border: 1px solid rgba(120, 120, 140, 0.45); border-radius: 12px; padding: 3px 11px; cursor: pointer; }
.rt-snd button:hover:not(:disabled) { background: rgba(120, 120, 140, 0.4); }
.rt-snd button.on { background: #e3a24f; color: #2a1c10; border-color: #e3a24f; font-weight: bold; }
.rt-snd-now { display: flex; align-items: center; gap: 8px; font-size: 0.9em; opacity: 0.9; max-width: 360px; }
.rt-snd-now span { flex: 1; text-align: left; line-height: 1.25; }
.rt-snd-now button { padding: 1px 8px; border-radius: 10px; }
.rt-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; font-size: 14px; color: #4b3a2a; }
.rt-strip button { font: inherit; font-weight: 700; color: #4b3a2a; background: #fff7e2; border: 0; border-radius: 12px; min-height: 40px; min-width: 40px; padding: 0 12px; cursor: pointer; box-shadow: 0 2px 0 rgba(90,67,48,.25); touch-action: manipulation; }
.rt-strip button.on { background: #e3a24f; color: #2a1c10; box-shadow: 0 2px 0 #b07a30; }
.rt-strip button:disabled { opacity: .4; cursor: default; }
.rt-strip .m { display: flex; gap: 6px; }
.rt-strip .ic { padding: 0 8px; font-size: 16px; }
.rt-strip .t { flex: 1 1 120px; min-width: 0; }
.rt-strip .now { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: .85; }
.rt-strip .v { display: flex; align-items: center; gap: 6px; flex: 0 1 150px; min-width: 100px; }
.rt-strip .v input { flex: 1; min-width: 0; height: 40px; accent-color: #e3a24f; touch-action: none; }
.rt-strip .h { flex: 1 1 100%; font-size: 12px; font-style: italic; opacity: .7; }
.rt-snd-hint { font-size: 0.85em; opacity: 0.75; font-style: italic; }
`;
  document.head.appendChild(s);
}

export const radio = new Radio();
