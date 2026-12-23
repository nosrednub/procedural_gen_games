// In autumn the leafy trees by the road let their leaves fall; in summer they keep them.
import { test, expect, openRoadTrip, worldReady, watchErrors, isTouchProject, limit } from './helpers';

test('leaves fall in the autumn woods, can be seen from the car, and none fall in summer', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the leaves are the same on every device');
  test.setTimeout(limit(120_000));
  const w = watchErrors(page);
  await openRoadTrip(page, 'seed=744106&weather=clear&manual&biome=forest&season=2&time=0.35');
  await worldReady(page);
  const got = await page.evaluate(() => {
    const rt = (window as any).__rt;
    rt.run(300, 1 / 30);
    rt.step(1, 1 / 60);
    let top = rt.land.root;
    while (top.parent) top = top.parent;
    let m: any;
    top.traverse((o: any) => o.name === 'falling-leaves' && (m = o));
    const cv = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const look = () => {
      rt.step(1, 0);
      const c = document.createElement('canvas');
      c.width = 480;
      c.height = 270;
      const x = c.getContext('2d', { willReadFrequently: true })!;
      x.drawImage(cv, 0, 0, 480, 270);
      return x.getImageData(0, 0, 480, 270).data;
    };
    const differ = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 40) n++;
      return n;
    };
    const autumn = m.geometry.instanceCount;
    const on = look();
    const still = differ(on, look());
    m.visible = false;
    const seen = differ(on, look());
    m.visible = true;
    rt.env.season = 1;
    rt.step(2, 1 / 30);
    return { autumn, still, seen, season: rt.env.season, summer: m.geometry.instanceCount };
  });
  console.log(JSON.stringify(got));
  expect(got.autumn, 'leaves handed out to the trees').toBeGreaterThan(500);
  expect(got.seen, 'pixels with a leaf in them, over what changes anyway').toBeGreaterThan(got.still + 80);
  expect(got.season).toBeLessThan(1.1);
  expect(got.summer, 'leaves falling in summer').toBe(0);
  w.check();
});
