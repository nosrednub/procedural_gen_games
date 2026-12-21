// Where the Road Trip texture scans live, and which size to fetch.
// The 1k scans are WebP; phones and small screens get 512 px copies (a quarter of
// the bytes). roadtrip.html preloads the same files with the same media query, so
// keep PHONE_QUERY in step with the <link rel="preload" media="..."> lines there.

export const PHONE_QUERY = '(pointer: coarse), (max-width: 820px)';

/** True on a phone or other small / touch screen: use the 512 px scans. */
export const smallTextures: boolean = typeof matchMedia !== 'undefined' && matchMedia(PHONE_QUERY).matches;

const BASE = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';

/** URL of a scan: `name` like `leafy_grass_diff`; `size1k` scans are halved on small screens. */
export function texUrl(name: string, size1k: boolean): string {
  return `${BASE}roadtrip/tex/${name}_${size1k && !smallTextures ? '1k' : '512'}.webp`;
}
