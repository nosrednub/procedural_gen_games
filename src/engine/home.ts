// Getting back to the scenes from a page (a game, the gallery).
//
// The scenes page remembers its exact address when it opens a page, because a
// plain "./" link doesn't always lead back: hosts such as a claude.ai artifact
// don't serve the main page at the folder's address. Pages call `wireBack` on
// their back links.
const KEY = 'pixel-scenes-home';

/** Call on the scenes page just before opening another page. */
export function rememberHome(): void {
  try {
    sessionStorage.setItem(KEY, location.href);
  } catch {
    /* no storage: the back link falls back to history */
  }
}

/** Make every `a[data-home]` link (or the given links) lead back to the scenes. */
export function wireBack(links: Iterable<HTMLAnchorElement> = document.querySelectorAll<HTMLAnchorElement>('a[data-home]')): void {
  let home: string | null = null;
  try {
    home = sessionStorage.getItem(KEY);
  } catch {
    /* ignore */
  }
  for (const a of links) {
    if (home) a.href = home;
    a.addEventListener('click', (e) => {
      if (home) return; // the remembered address
      // No remembered address: step back if we came from the scenes, else try the folder.
      if (document.referrer && new URL(document.referrer).origin === location.origin) {
        e.preventDefault();
        history.back();
      }
    });
  }
}
