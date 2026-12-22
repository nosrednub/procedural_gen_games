// Same seed, place and time, before and after: `node scripts/perf-shots.mjs <base-url> <out-dir> [--q=extra&query]`
// Screenshots of Road Trip at a desktop and a phone size, driven a fixed number of frames (?manual) with
// the car held still once there and the land left to finish building, so two builds can be compared
// picture for picture. Also prints a checksum of the land's geometry (it must not change when only the
// way it is built changes). Headless Chromium on the real GPU; nothing opens a window.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const [base = 'http://localhost:5188', out = 'shots'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const extra = process.argv.find((a) => a.startsWith('--q='))?.slice(4) ?? '';
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
mkdirSync(out, { recursive: true });

const SCENES = [
  { name: 'farm-day', q: 'biome=farm&weather=clear&time=0.15' },
  { name: 'forest-day', q: 'biome=forest&weather=clear&time=0.15' },
  { name: 'desert-eve', q: 'biome=desert&weather=clear&time=0.35' },
  { name: 'lake-night', q: 'biome=lake&weather=clear&time=0.65' },
  { name: 'farm-rain-up', q: 'biome=farm&weather=rain&time=0.15', window: 1 },
  { name: 'mountain-tunnel', q: 'biome=mountain&weather=clear&time=0.15&tunnel', tunnel: true },
  // (From outside the car; looking down at the legs; the window up with the head turned.)
  { name: 'outside', q: 'biome=farm&weather=clear&time=0.15', key: 'o' },
  { name: 'look-down', q: 'biome=forest&weather=clear&time=0.15', key: 'l' },
  { name: 'window-up-head', q: 'biome=farm&weather=clear&time=0.35', window: 1, key: 'l', keyAt: 0.4 },
];
/** --hideui: only the picture (no toasts, notes or buttons, which run on the wall clock and differ run to run). */
const HIDE = process.argv.includes('--hideui');
const DEVICES = {
  desktop: { viewport: { width: 1336, height: 1027 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};

const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const [dn, dev] of Object.entries(DEVICES))
  for (const sc of SCENES) {
    if (only && !only.includes(sc.name)) continue;
    const ctx = await browser.newContext(dev);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log(`${dn}/${sc.name} pageerror: ${e.message}`));
    await page.goto(`${base}/roadtrip.html?silent&seed=744106&manual&${sc.q}${extra ? '&' + extra : ''}`);
    await page.waitForFunction(() => !!window.__rt && !!window.__hand?.state(), null, { timeout: 180_000, polling: 100 });
    await page.click('#ride', { force: true });
    await page.waitForFunction(() => window.__rt.hand.mode === 'ride', null, { timeout: 60_000, polling: 100 });
    if (sc.tunnel)
      await page.evaluate(() => {
        const rt = window.__rt;
        rt.route.ensure(rt.drive.s + 40000);
        const t = rt.route.tunnels[0];
        if (t) rt.jump(t.s0 + 30);
      });
    if (sc.window !== undefined) await page.evaluate((w) => (window.__rt.env.windowUser = w), sc.window);
    // Drive a while, then hold still and let everything around finish building.
    await page.evaluate(() => {
      for (let i = 0; i < 90; i++) window.__rt.step(1, 1 / 30);
      window.__rt.stop();
      for (let i = 0; i < 90; i++) window.__rt.step(1, 1 / 30);
      // (No time passes while the rest is built, so every build ends on the same moment.)
      for (let i = 0; i < 3000 && window.__rt.land.counts.queued > 0; i++) window.__rt.step(1, 0);
      for (let i = 0; i < 10; i++) window.__rt.step(1, 1 / 30);
    });
    if (sc.key) {
      // (A key, then the head or the view settles: a little over a second.)
      await page.keyboard.press(sc.key);
      await page.evaluate((n) => { for (let i = 0; i < n; i++) window.__rt.step(1, 1 / 30); }, Math.round((sc.keyAt ?? 1.2) * 30));
    }
    // A fingerprint of each tile's ground (by where it lies), to compare the tiles two builds both have.
    const sum = await page.evaluate(() => {
      const tiles = {};
      let n = 0;
      for (const grp of window.__rt.land.root.children) {
        if (!grp.isGroup) continue;
        const ground = grp.children[0];
        const g = ground?.geometry;
        if (!g?.attributes?.position) continue;
        const P = g.attributes.position.array;
        const C = g.attributes.color?.array ?? [];
        let h = 0;
        for (let i = 0; i < P.length; i++) h = (h * 31 + Math.round(P[i] * 1000)) | 0;
        for (let i = 0; i < C.length; i++) h = (h * 31 + Math.round(C[i] * 1e5)) | 0;
        tiles[`${Math.round(P[0])},${Math.round(P[2])},${P.length}`] = { h, children: grp.children.length };
        n++;
      }
      return { tiles, n, s: Math.round(window.__rt.drive.s) };
    });
    writeFileSync(`${out}/${dn}-${sc.name}.tiles.json`, JSON.stringify(sum.tiles));
    // (The title card fades out on the clock.)
    await page.waitForTimeout(1200);
    if (HIDE) await page.addStyleTag({ content: 'body > *:not(#view) { visibility: hidden !important; }' });
    await page.evaluate(() => window.__rt.step(1, 0));
    await page.screenshot({ path: `${out}/${dn}-${sc.name}.png` });
    console.log(`${dn}/${sc.name}: ${sum.n} tiles at s ${sum.s}`);
    await ctx.close();
  }
await browser.close();
