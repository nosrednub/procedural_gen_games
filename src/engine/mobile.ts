// Phones and tablets: what every page needs to behave like an app under a finger.
// Importing this module is enough (each page's entry does, first thing):
//
// - no pinch or double-tap zoom of the page itself, no rubber-band scrolling, no
//   long-press callout, text selection or grey tap flash on the picture;
// - `body.touch` is set once a finger has been used, for styles that only make
//   sense under a finger (bigger buttons, hints that say "tap" instead of a key);
// - after the phone turns, the page hears `resize` again once the new size has
//   settled (iOS reports the old size for a moment);
// - `canFullscreen` says whether the Fullscreen API exists (it doesn't on iPhone,
//   where saving the page to the home screen is the way to lose the browser bars);
// - a still tap always clicks: iOS Safari drops the click of a tap that makes
//   something appear (our panels and corner buttons come back on any touch), taking
//   it as a hover. When a still tap ends and no click follows, the click is sent here.

const CSS = `
html, body { overscroll-behavior: none; -webkit-text-size-adjust: 100%; }
* { -webkit-tap-highlight-color: transparent; }
canvas { touch-action: none; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
button, a, input, select, label { touch-action: manipulation; }
`;

/** True on a device whose main pointer is a finger. */
export const coarse = (): boolean => typeof matchMedia !== 'undefined' && (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);

/** The Fullscreen API is there (not on iPhone). */
export const canFullscreen = typeof document !== 'undefined' && typeof document.documentElement.requestFullscreen === 'function';

/** Toggle fullscreen where it exists; does nothing (and throws nothing) where it doesn't. */
export function toggleFullscreen(): void {
  if (!canFullscreen) return;
  (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
}

function install(): void {
  const w = window as unknown as { __mobile?: boolean };
  if (w.__mobile) return;
  w.__mobile = true;
  const st = document.createElement('style');
  st.id = 'mobile-style';
  st.textContent = CSS;
  document.head.appendChild(st);
  // iOS Safari ignores user-scalable=no; its own pinch gesture events can still be refused.
  for (const k of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(k, (e) => e.preventDefault(), { passive: false });
  // A long press on the picture opens no menu.
  addEventListener('contextmenu', (e) => {
    if ((e.target as Element | null)?.tagName === 'CANVAS' && document.body.classList.contains('touch')) e.preventDefault();
  });
  const mark = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.pointerType === 'pen') document.body.classList.add('touch');
  };
  addEventListener('pointerdown', mark, { capture: true, passive: true });
  if (coarse()) {
    if (document.body) document.body.classList.add('touch');
    else addEventListener('DOMContentLoaded', () => document.body.classList.add('touch'), { once: true });
  }
  // A still tap always clicks (see the top). Safari's own click, when it comes, comes
  // within a few ms of the finger lifting; if none has come in 350 ms it was dropped.
  let down: { id: number; x: number; y: number; target: Element } | null = null;
  let clicked = 0;
  addEventListener('click', () => (clicked = performance.now()), { capture: true, passive: true });
  addEventListener('pointerdown', (e) => {
    down = e.pointerType === 'touch' && e.isPrimary && e.target instanceof Element ? { id: e.pointerId, x: e.clientX, y: e.clientY, target: e.target } : null;
  }, { capture: true, passive: true });
  addEventListener('pointercancel', () => (down = null), { capture: true, passive: true });
  addEventListener('pointerup', (e) => {
    const d = down;
    down = null;
    if (!d || e.pointerId !== d.id || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12) return;
    const at = performance.now();
    setTimeout(() => {
      if (clicked >= at || !d.target.isConnected) return;
      const opts = { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, view: window };
      d.target.dispatchEvent(new MouseEvent('click', opts));
    }, 350);
  }, { capture: true, passive: true });
  // Turning the phone: the size settles a moment after the event.
  const again = () => {
    for (const ms of [60, 300, 700]) setTimeout(() => dispatchEvent(new Event('resize')), ms);
  };
  addEventListener('orientationchange', again);
  screen.orientation?.addEventListener?.('change', again);
  registerOfflineCache();
}

/**
 * The offline cache (public/sw.js): production builds only, over http(s), after the
 * page has loaded so it never competes with startup. Registered relative to the page's
 * base so the packaged copy (relative paths) works from any folder.
 */
function registerOfflineCache(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  const start = () => {
    const url = new URL(`${import.meta.env.BASE_URL}sw.js`, document.baseURI);
    navigator.serviceWorker
      .register(url, { updateViaCache: 'none' })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        // A few seconds on, hand over what this page has fetched so far (textures load late).
        setTimeout(() => {
          const urls = [location.href, ...performance.getEntriesByType('resource').map((r) => r.name)];
          reg.active?.postMessage({ type: 'cache-urls', urls });
        }, 6000);
      })
      .catch(() => {});
  };
  if (document.readyState === 'complete') start();
  else addEventListener('load', start, { once: true });
}

if (typeof window !== 'undefined') install();
