// Road Trip's frame budget, measured:
//   node scripts/perf.mjs [base-url] [--only=name,...] [--device=desktop,phone] [--secs=12] [--steady] [--uncapped]
//                         [--long] [--alloc] [--profile] [--q=extra&query] [--out=file.json] [--shots=dir]
//
// Drives the game in headless Chromium on the real GPU (ANGLE on Metal on a Mac; nothing opens a window or
// takes the keyboard), at a desktop size and at a phone size (390 × 844, DPR 3, the CPU slowed 4×), through
// several landscapes, times of day, weather, with the window down and up, and in a tunnel. For each it
// reports: the frame times, the CPU ms per frame by part (perf.ts), draw calls and triangles, render
// targets and texture memory, the long tasks while driving, allocations per frame and GC pauses, the
// land's building, and the start-up times. Prints a table and writes JSON (--out).
//   --steady    a second window once the start-up's backlog of land is built (driving as usual)
//   --uncapped  no vsync: the frame time is then the real cost (a desktop is otherwise pinned at 60)
//   --long      60 s windows, with a trace of the GC pauses
//   --alloc     where the allocations come from (sampled)     --profile  where the main thread's time goes
//   --gpu       GPU timer queries per pass too (unreliable on ANGLE/Metal; can stall a frame)
//   --pre=js    run in the page before measuring (an experiment: switch a part off, see what it cost)
// (Serve the site first, e.g. `npx vite --port 5188 --strictPort`.)
import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';

const args = process.argv.slice(2);
const base = args.find((a) => !a.startsWith('--')) ?? 'http://localhost:5188';
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=') ?? d;
const only = opt('only', '') ? opt('only', '').split(',') : null;
const devices = opt('device', 'desktop,phone').split(',');
const SECS = +opt('secs', 12);
const LONG = args.includes('--long');
const STEADY = args.includes('--steady');
const UNCAPPED = args.includes('--uncapped');
const ALLOC = args.includes('--alloc');
const PROFILE = args.includes('--profile');
/** GPU timer queries per pass (EXT_disjoint_timer_query_webgl2). Off by default: on ANGLE/Metal they don't add up, and reading them back can stall a frame. */
const GPU = args.includes('--gpu');
const shots = opt('shots', '');
const out = opt('out', '');
const extra = opt('q', '');
/** Script run in the page just before measuring (an experiment: turn something off and see what it cost). */
const pre = opt('pre', '');

/** The places: a query, and what to do once riding. (time: 0.15 is mid-morning, 0.65 the dead of night.) */
const SCENES = [
  { name: 'farm-day', q: 'biome=farm&weather=clear&time=0.15' },
  { name: 'forest-day', q: 'biome=forest&weather=clear&time=0.15' },
  { name: 'desert-day', q: 'biome=desert&weather=clear&time=0.15' },
  { name: 'lake-night', q: 'biome=lake&weather=clear&time=0.65' },
  { name: 'farm-rain', q: 'biome=farm&weather=rain&time=0.15', window: 1 },
  { name: 'forest-snow', q: 'biome=forest&weather=snow&time=0.15', window: 1 },
  { name: 'farm-window-up', q: 'biome=farm&weather=clear&time=0.15', window: 1 },
  { name: 'mountain-tunnel', q: 'biome=mountain&weather=clear&time=0.15&tunnel', tunnel: true },
];

const DEVICES = {
  desktop: { viewport: { width: 1336, height: 1027 }, deviceScaleFactor: 1, cpu: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, cpu: 4 },
};

const browser = await chromium.launch({
  headless: true,
  // (The real GPU, through ANGLE on Metal; without these headless Chromium draws in software.)
  args: [
    '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    ...(UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []),
  ],
});

const pct = (a, p) => (a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : 0);

async function run(devName, sc) {
  const { cpu, ...ctxOpts } = DEVICES[devName];
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  // Long tasks, from the very start.
  await page.addInitScript(() => {
    const w = window;
    w.__lt = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__lt.push({ at: Math.round(e.startTime), ms: Math.round(e.duration) });
    }).observe({ type: 'longtask', buffered: true });
    w.__ft = null;
    w.__heap = null;
  });
  const t0 = Date.now();
  await page.goto(`${base}/roadtrip.html?silent&seed=744106&${sc.q}${extra ? '&' + extra : ''}`);
  await page.waitForSelector('#ride', { state: 'visible', timeout: 120_000 });
  const card = Date.now() - t0;
  await page.waitForFunction(() => !!window.__rt?.perf?.first, null, { timeout: 180_000, polling: 50 });
  const ready = Date.now() - t0;
  const first = await page.evaluate(() => window.__rt.perf.first);
  const startLong = await page.evaluate(() => window.__lt.slice());
  await page.click('#ride', { force: true });
  await page.waitForFunction(() => window.__rt.hand.mode === 'ride', null, { timeout: 60_000, polling: 100 });
  if (sc.tunnel) {
    const s = await page.evaluate(() => {
      const r = window.__rt.route;
      r.ensure(window.__rt.drive.s + 40000);
      const t = r.tunnels[0];
      return t ? t.s0 + 10 : null;
    });
    if (s === null) errors.push('no tunnel on this route');
    // (Held still inside: a tunnel is short, and this is about drawing it.)
    else await page.evaluate((s) => (window.__rt.goTo(s), window.__rt.stop()), s);
  }
  if (sc.window !== undefined) await page.evaluate((w) => (window.__rt.env.windowUser = w), sc.window);
  // Settle: the window winds, the land around is built.
  await page.waitForTimeout(4000);
  if (pre) await page.evaluate(pre);
  const windows = [await measure(page, cdp, 'start')];
  // Then, once everything around has been built (the start-up's backlog done), driving as usual.
  if (STEADY) {
    const t1 = Date.now();
    await page.waitForFunction(() => window.__rt.land.counts.queued === 0, null, { timeout: 180_000, polling: 250 }).catch(() => errors.push('land never caught up'));
    const m = await measure(page, cdp, 'steady');
    m.caughtUpAfter = Date.now() - t1;
    windows.push(m);
  }
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/${devName}-${sc.name}.png` });
  }
  await ctx.close();
  return windows.map((w) => ({ device: devName, scene: sc.name, card, ready, first, startLong: startLong.length ? Math.max(...startLong.map((x) => x.ms)) : 0, errors, ...w }));
}

/** One window of driving: frame times, the parts' costs, long tasks, allocations. */
async function measure(page, cdp, label) {
  await page.evaluate((gpu) => {
    const w = window;
    w.__rt.perf.reset();
    w.__rt.perf.gpu?.(gpu);
    w.__lt.length = 0;
    w.__ft = [];
    w.__heap = [];
    // (A window of its own: a loop left from the last window stops at once.)
    const gen = (w.__gen = (w.__gen ?? 0) + 1);
    let last = performance.now();
    const loop = (t) => {
      if (!w.__ft || w.__gen !== gen) return;
      w.__ft.push(t - last);
      last = t;
      const m = performance.memory;
      if (m) w.__heap.push(m.usedJSHeapSize);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }, GPU);
  const secs = LONG ? 60 : SECS;
  const tracing = LONG && label === 'start';
  if (tracing) await browser.startTracing(page, { categories: ['v8', 'disabled-by-default-v8.gc', 'devtools.timeline'] });
  const s0 = await page.evaluate(() => window.__rt.drive.s);
  if (ALLOC) {
    await cdp.send('HeapProfiler.enable');
    await cdp.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  }
  if (PROFILE) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
    await cdp.send('Profiler.start');
  }
  await page.waitForTimeout(secs * 1000);
  let prof = null;
  if (PROFILE) {
    const { profile } = await cdp.send('Profiler.stop');
    const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
    const parent = new Map();
    for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    const hits = new Map();
    for (const id of profile.samples) hits.set(id, (hits.get(id) ?? 0) + 1);
    const total = profile.samples.length;
    const self = new Map();
    const incl = new Map();
    const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
    for (const [id, c] of hits) {
      const n = nodes.get(id);
      self.set(name(n), (self.get(name(n)) ?? 0) + c);
      const seen = new Set();
      for (let p = id; p !== undefined; p = parent.get(p)) {
        const k = name(nodes.get(p));
        if (seen.has(k)) continue;
        seen.add(k);
        incl.set(k, (incl.get(k) ?? 0) + c);
      }
    }
    const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => `${((v / total) * 100).toFixed(1)}% ${k}`);
    prof = { self: top(self), total: top(incl) };
    await cdp.send('Profiler.disable');
  }
  let alloc = null;
  if (ALLOC) {
    const { profile } = await cdp.send('HeapProfiler.stopSampling');
    const by = new Map();
    const walk = (n) => {
      const f = n.callFrame;
      const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`;
      by.set(k, (by.get(k) ?? 0) + n.selfSize);
      for (const c of n.children) walk(c);
    };
    walk(profile.head);
    const total = [...by.values()].reduce((a, b) => a + b, 0);
    alloc = { total, top: [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => `${(v / 1024).toFixed(0)}KB ${((v / total) * 100).toFixed(1)}% ${k}`) };
    await cdp.send('HeapProfiler.disable');
  }
  let gc = null;
  if (tracing) {
    const buf = await browser.stopTracing();
    const ev = JSON.parse(buf.toString()).traceEvents ?? [];
    const major = ev.filter((e) => e.name === 'MajorGC' && e.dur).map((e) => e.dur / 1000);
    const minor = ev.filter((e) => e.name === 'MinorGC' && e.dur).map((e) => e.dur / 1000);
    gc = { major: major.length, majorMax: +Math.max(0, ...major).toFixed(1), majorSum: +major.reduce((a, b) => a + b, 0).toFixed(1), minor: minor.length, minorMax: +Math.max(0, ...minor).toFixed(1), minorSum: +minor.reduce((a, b) => a + b, 0).toFixed(1) };
  }
  const r = await page.evaluate(() => {
    const w = window;
    const ft = w.__ft;
    w.__ft = null;
    const rt = w.__rt;
    const heap = w.__heap;
    let grow = 0;
    for (let i = 1; i < heap.length; i++) grow += Math.max(0, heap[i] - heap[i - 1]);
    return {
      ft,
      rep: rt.perf.report(),
      long: w.__lt.slice(),
      heapPerFrame: heap.length > 1 ? grow / (heap.length - 1) : 0,
      s: rt.drive.s,
      night: rt.sky.night,
      win: rt.env.window,
      biome: rt.route.stretchAt(rt.drive.s).biome,
      tunnel: !!rt.route.tunnelAt(rt.drive.s),
      quality: rt.quality?.state ?? null,
      queued: rt.land.counts.queued,
      mem: rt.pass.rendererInfo?.() ?? null,
    };
  });
  const ft = r.ft.slice(2);
  return {
    window: label,
    biome: r.biome,
    night: +r.night.toFixed(2),
    win: +r.win.toFixed(2),
    tunnel: r.tunnel,
    frames: ft.length,
    fps: +(ft.length / secs).toFixed(1),
    p50: +pct(ft, 0.5).toFixed(1),
    p95: +pct(ft, 0.95).toFixed(1),
    p99: +pct(ft, 0.99).toFixed(1),
    worst: +Math.max(0, ...ft).toFixed(0),
    long: r.long.length,
    longMax: r.long.length ? Math.max(...r.long.map((x) => x.ms)) : 0,
    heapKBperFrame: +(r.heapPerFrame / 1024).toFixed(1),
    allocKBperFrame: alloc ? +(alloc.total / 1024 / Math.max(1, ft.length)).toFixed(1) : null,
    metres: Math.round(r.s - s0),
    cpu: r.rep.avg,
    cpuMax: r.rep.max,
    gpuTimerQueries: r.rep.gpu,
    draws: r.rep.draws,
    tiles: r.rep.tiles,
    queued: r.queued,
    mem: r.mem,
    gc,
    alloc: alloc?.top ?? null,
    prof,
    quality: r.quality,
  };
}

const GROUPS = {
  land: ['land'],
  tiles: ['tiles'],
  strips: ['strips'],
  scenery: ['scenery', 'crossings'],
  traffic: ['traffic'],
  wild: ['animals', 'wildlife', 'skylife'],
  sky: ['sky', 'soundscape'],
  mtx: ['matrices'],
  hand: ['lines', 'play'],
  rig: ['rig'],
  paint: ['interior'],
  world: ['world'],
  post: ['warp', 'arm', 'glass', 'finish'],
};

const all = [];
for (const d of devices)
  for (const sc of SCENES) {
    if (only && !only.includes(sc.name)) continue;
    process.stderr.write(`${d} ${sc.name}… `);
    try {
      const ms = await run(d, sc);
      all.push(...ms);
      process.stderr.write(`${ms.map((m) => `${m.window} ${m.fps} fps`).join(', ')}\n`);
    } catch (e) {
      process.stderr.write(`failed: ${e.message.split('\n')[0]}\n`);
    }
  }
await browser.close();

const f1 = (x) => (x ?? 0).toFixed(1);
const f2 = (x) => (x ?? 0).toFixed(2);
console.log(`\n(${UNCAPPED ? 'uncapped' : 'vsync'}; CPU ms per frame by part. GPU timer queries are kept out of the table: on ANGLE/Metal they don't add up.)`);
console.log('\n| device | scene | window | fps | p50 | p95 | worst | long>50 (max) | ' + Object.keys(GROUPS).join(' | ') + ' | CPU sum | calls | tris | KB/f | tile ms | step max | queued |');
console.log('|' + ' --- |'.repeat(8 + Object.keys(GROUPS).length + 7));
for (const m of all) {
  const g = Object.values(GROUPS).map((ks) => ks.reduce((a, k) => a + (m.cpu[k] ?? 0), 0));
  // ('land' includes the tiles built: shown apart)
  g[0] -= g[1];
  const sum = Object.values(m.cpu).reduce((a, b) => a + b, 0) - (m.cpu.tiles ?? 0);
  const calls = Object.values(m.draws).reduce((a, b) => a + b.calls, 0);
  const tris = Object.values(m.draws).reduce((a, b) => a + b.tris, 0);
  const win = `${m.window}${m.caughtUpAfter ? ` (+${Math.round(m.caughtUpAfter / 1000)}s)` : ''}`;
  console.log(`| ${m.device} | ${m.scene}${m.tunnel ? ' (in)' : ''} | ${win} | ${m.fps} | ${f1(m.p50)} | ${f1(m.p95)} | ${m.worst} | ${m.long} (${m.longMax}) | ${g.map(f2).join(' | ')} | ${f2(sum)} | ${calls} | ${(tris / 1000).toFixed(0)}k | ${m.allocKBperFrame ?? m.heapKBperFrame} | ${m.tiles.slowest} | ${m.tiles.step ?? '-'} | ${m.queued} |`);
}
const starts = all.filter((m) => m.window === 'start');
console.log('\nstart-up (ms): ' + starts.map((m) => `${m.device}/${m.scene}: card ${m.card}, ready ${m.ready}, first frame ${m.first}, longest start task ${m.startLong}`).join('\n  '));
for (const m of all) if (m.gc) console.log(`GC ${m.device}/${m.scene}: ${JSON.stringify(m.gc)}`);
for (const m of all) if (m.alloc) console.log(`allocations ${m.device}/${m.scene}/${m.window} (sampled, all, collected or not):\n  ${m.alloc.join('\n  ')}`);
for (const m of all) if (m.prof) console.log(`profile ${m.device}/${m.scene}/${m.window}, self:\n  ${m.prof.self.join('\n  ')}\ntotal:\n  ${m.prof.total.join('\n  ')}`);
for (const m of starts) if (m.errors.length) console.log(`errors ${m.device}/${m.scene}: ${m.errors.join('; ')}`);
for (const m of starts) if (m.mem) console.log(`memory ${m.device}/${m.scene}: ${JSON.stringify(m.mem)}`);
if (out) writeFileSync(out, JSON.stringify(all, null, 1));
