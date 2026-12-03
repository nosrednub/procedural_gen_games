// Screensaver mode (`?saver`, optionally `?saver=<minutes>`): how the app
// behaves when a screensaver host shows it (see saver/ and scripts/saver.mjs).
//
// Nobody is at the keyboard, so: no controls, start screen or cursor (CSS on
// body.saver), no sound (audio only ever starts from a click), the view drifts
// from the first frame, and every few minutes it fades to another scene with a
// new seed. Any scene in the registry is in the rotation; nothing here names one.

export interface Saver {
  on: boolean;
  /** The small thumbnail in System Settings. */
  preview: boolean;
  /** Minutes on each scene before moving on. */
  minutes: number;
}

/** Reads `?saver` and, on a fresh start, picks the opening scene at random. */
export function saverMode(params: URLSearchParams, sceneIds: string[], carriedScene?: string): Saver {
  const on = params.has('saver');
  const minutes = Math.max(0.25, parseFloat(params.get('saver') || '') || 10);
  if (on) {
    document.body.classList.add('saver');
    if (!carriedScene && !params.has('scene')) params.set('scene', pick(sceneIds));
  }
  return { on, preview: params.has('preview'), minutes };
}

/**
 * Fades the picture in, and after `minutes` fades it out and asks for the next
 * scene (a different one when there's a choice) with a fresh seed.
 */
export function rotate(s: Saver, el: HTMLElement, sceneIds: string[], current: string, go: (scene: string, seed: number) => void) {
  if (!s.on) return;
  // Web Animations rather than a CSS transition: it fades in even while the page
  // is still loading, and a host page (all screens) can read the opacity as it goes.
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 2500, easing: 'ease' });
  if (s.preview) return; // the thumbnail stays put
  setTimeout(() => {
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 2500, easing: 'ease', fill: 'forwards' });
    const others = sceneIds.filter((id) => id !== current);
    setTimeout(() => go(pick(others.length ? others : sceneIds), Math.floor(Math.random() * 1e6)), 2600);
  }, s.minutes * 60_000);
}

const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

/**
 * A page hosting this app in a frame (screens.html: one view across every
 * monitor) registers `__pixelHost` and copies each frame out of the canvas as
 * soon as it's drawn: a WebGL canvas is blank again by the next frame.
 */
type Host = { present(c: HTMLCanvasElement): void };
let host: Host | null | undefined;
export function present(c: HTMLCanvasElement): void {
  if (host === undefined) {
    try {
      host = window.parent !== window ? ((window.parent as unknown as { __pixelHost?: Host }).__pixelHost ?? null) : null;
    } catch {
      host = null; // a parent on another origin
    }
  }
  host?.present(c);
}
