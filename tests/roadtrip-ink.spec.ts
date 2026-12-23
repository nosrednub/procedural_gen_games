// The child's arm is drawn like the cabin and the land: a few flat tones inside a dark ink line, as bright as what is
// round it at any time of day. Measured on the picture itself, with the arm told from the rest by redrawing the same
// moment without it (its outline) and with green skin (where the skin is).
import type { Page } from '@playwright/test';
import { test, expect, limit, openRoadTrip, worldReady, start } from './helpers';

interface Look {
  /** Bright (0 to 255) and saturated (0 to 1) as the skin is at its middle. */
  lum: number;
  sat: number;
  /** The middle and bright end (90%) of everything in the picture but the arm. */
  around: number;
  aroundHi: number;
  /** The brightest skin (95%). */
  hi: number;
  /** The share of the skin whose brightness hardly differs from its neighbour's two pixels away. */
  flat: number;
  /** The share of the skin's edge that has an ink line, and how wide that line is (its middle), in pixels of the shot. */
  inked: number;
  width: number;
  skin: number;
}

async function look(page: Page): Promise<Look> {
  const shot = async () => 'data:image/png;base64,' + (await page.screenshot({ scale: 'css' })).toString('base64');
  const redraw = () => page.evaluate(() => (window as any).__rt.step(1, 1e-6));
  await page.addStyleTag({ content: 'body > *:not(canvas):not(:has(canvas)) { visibility: hidden !important }' });
  await redraw();
  const plain = await shot();
  await page.evaluate(() => {
    const u = (window as any).__rt.arm.mat.uniforms.uSkin.value;
    (window as any).__skin = u.clone();
    u.set(0.05, 0.9, 0.05);
  });
  await redraw();
  const green = await shot();
  await page.evaluate(() => {
    const rt = (window as any).__rt;
    rt.arm.mat.uniforms.uSkin.value.copy((window as any).__skin);
    rt.arm.mesh.visible = false;
  });
  await redraw();
  const none = await shot();
  await page.evaluate(() => ((window as any).__rt.arm.mesh.visible = true));
  return page.evaluate(async (urls) => {
    const px = async (url: string) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      (c.width = img.width), (c.height = img.height);
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0);
      return g.getImageData(0, 0, c.width, c.height);
    };
    const [a, b, n] = [await px(urls[0]), await px(urls[1]), await px(urls[2])];
    const W = a.width, H = a.height, N = W * H;
    const lum = new Float32Array(N), skin = new Uint8Array(N), arm = new Uint8Array(N);
    const far = (p: Uint8ClampedArray, q: Uint8ClampedArray, i: number) => Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]);
    for (let k = 0; k < N; k++) {
      const i = k * 4, d = a.data;
      lum[k] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      // (Turning green moves red well below green, whatever the light.)
      skin[k] = +(d[i] - b.data[i] + b.data[i + 1] - d[i + 1] > 0.35 * Math.max(d[i], b.data[i + 1], 8));
      arm[k] = +(far(d, n.data, i) > 10);
    }
    const mid = (v: number[], q = 0.5) => (v.sort((x, y) => x - y), v[Math.floor((v.length - 1) * q)] ?? -1);
    const L: number[] = [], S: number[] = [], A: number[] = [], widths: number[] = [];
    let flat = 0, rows = 0, inked = 0;
    for (let k = 0; k < N; k++) {
      if (!arm[k]) A.push(lum[k]);
      // (The middle of the skin: well off its edge and the creases' lines.)
      const x = k % W;
      if (x < 4 || x >= W - 4 || !(skin[k] && skin[k - 4] && skin[k + 4] && skin[k + 2])) continue;
      const i = k * 4, r = a.data[i], hi = Math.max(r, a.data[i + 1], a.data[i + 2]), lo = Math.min(r, a.data[i + 1], a.data[i + 2]);
      L.push(lum[k]);
      S.push(hi ? (hi - lo) / hi : 0);
      if (Math.abs(lum[k] - lum[k + 2]) < 1) flat++;
    }
    // The skin's left edge, row by row: in from the arm's first pixel, how dark the first few are beside the skin further in.
    for (let y = 0; y < H; y++) {
      let x0 = -1;
      for (let x = 2; x < W - 24; x++) if (arm[y * W + x] && arm[y * W + x + 1] && skin[y * W + x + 7]) { x0 = x; break; }
      if (x0 < 0) continue;
      let all = true;
      for (let x = x0 + 6; x < x0 + 18; x++) all &&= !!skin[y * W + x];
      if (!all) continue;
      const inside = mid(Array.from(lum.subarray(y * W + x0 + 6, y * W + x0 + 18)));
      rows++;
      let w = 0, dark = Infinity;
      for (let x = x0 - 1; x < x0 + 5; x++) (dark = Math.min(dark, lum[y * W + x])), (w += +(lum[y * W + x] < inside * 0.66));
      if (dark < inside * 0.55) inked++, widths.push(w);
    }
    const n0 = L.length;
    return { lum: mid(L), hi: mid(L, 0.95), sat: mid(S), around: mid(A), aroundHi: mid(A, 0.9), flat: flat / n0, inked: inked / rows, width: mid(widths), skin: n0 };
  }, [plain, green, none]);
}

/** The arm up in the open window, held still, at a time of day. */
async function hold(page: Page, time: number) {
  await openRoadTrip(page, `seed=744106&weather=clear&manual&biome=farm&time=${time}`);
  await worldReady(page);
  await start(page, 'ride');
  const box = page.viewportSize()!;
  await page.evaluate(([x, y]) => {
    const w = window as any;
    w.__hand.env({ window: 0 });
    w.__hand.force({ pose: 'flat', strength: 1 });
    w.__hand.tip([x, y]);
  }, [box.width * 0.56, box.height * 0.5]);
  // (Run, not drawn: a second or two of the arm settling.)
  await page.evaluate(() => (window as any).__rt.run(60, 1 / 30));
  await page.evaluate(() => (window as any).__rt.step(2, 1 / 30));
}

// Measured (this look; the shaded skin it replaced, which these limits turn away): inked 0.96 to 1; 0.07 to 0.61. Flat
// 0.63 to 0.81; 0.18 to 0.55. Saturation 0.44 to 0.48 by day; 0.52 to 0.69. Brightness beside the picture's middle 1.1 to
// 1.5 times; 0.6 to 1.8 (too dark by day, too bright on a phone at night).
for (const [name, time, satLo, satHi] of [['noon', 0.15, 0.3, 0.51], ['golden hour', 0.3, 0.3, 0.55], ['dusk', 0.38, 0.22, 0.48], ['night', 0.65, 0.08, 0.35]] as const) {
  test(`the child's arm at ${name}: an ink line round flat tones, as bright as the picture it is in`, async ({ page }, info) => {
    test.setTimeout(limit(180_000));
    await hold(page, time);
    const l = await look(page);
    console.log(`${info.project.name} ${name}: ${JSON.stringify(l, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v))}`);
    expect(l.skin, 'enough skin in the picture to judge').toBeGreaterThan(1500);
    expect(l.inked, "share of the arm's edge with a dark line on it").toBeGreaterThan(0.85);
    expect(l.width, 'the line is thin, pixels (with the shadow tone beside it)').toBeLessThanOrEqual(5);
    expect(l.flat, 'share of the skin that is flat, not shaded').toBeGreaterThan(0.58);
    expect(l.sat, 'how saturated the skin is').toBeGreaterThan(satLo);
    expect(l.sat, 'how saturated the skin is').toBeLessThan(satHi);
    expect(l.lum / l.around, "the skin's brightness beside the middle of the picture").toBeGreaterThan(0.85);
    expect(l.lum / l.around, "the skin's brightness beside the middle of the picture").toBeLessThan(1.7);
    expect(l.hi / l.aroundHi, 'the brightest skin beside the brightest of the picture').toBeLessThan(1.15);
  });
}

test("the arm's ink line is drawn from a light shell, not the whole mesh again", async ({ page }) => {
  await openRoadTrip(page, 'seed=744106&weather=clear&manual');
  await worldReady(page);
  const g = await page.evaluate(() => {
    const m = (window as any).__rt.arm.mesh;
    return { groups: m.geometry.groups as { start: number; count: number; materialIndex: number }[], mats: m.material.length, index: m.geometry.index.count };
  });
  expect(g.mats).toBe(2);
  expect(g.groups.map((x) => x.materialIndex)).toEqual([0, 1]);
  expect(g.groups[0].count + g.groups[1].count, 'the two cover the index').toBe(g.index);
  expect(g.groups[1].count, "the shell has under a tenth of the arm's triangles").toBeLessThan(g.groups[0].count / 10);
  expect(g.groups[1].count / 3, '...and enough to follow the fingers').toBeGreaterThan(5000);
});
