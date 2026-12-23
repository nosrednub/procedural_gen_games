// End-to-end checks of the built site, run before every deploy (.github/workflows/pages.yml) and with `npm test`.
// The production build is served on port 5190 (only that port), then each page is driven in a real browser:
// Chromium on a desktop-sized window, and WebKit as an iPhone 13 (touch).
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PW_PORT ?? 5190); // (PW_PORT: a port of its own for each copy of the repo running tests at once)
/** GitHub's runners draw WebGL in software, several times slower than a desktop: every time limit is three times as long there. */
const SLOW = process.env.CI ? 3 : 1;

/** On GitHub, Chromium is told outright to allow its software WebGL (SwiftShader), in case a newer version stops falling back to it by itself. */
const GL = process.env.CI
  ? { launchOptions: { args: ['--enable-unsafe-swiftshader'] } }
  : // (On a Mac, headless still, but drawn by its own graphics chip: several times quicker than in software.)
    process.platform === 'darwin'
    ? { launchOptions: { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } }
    : {};

export default defineConfig({
  testDir: 'tests',
  timeout: 120_000 * SLOW,
  expect: { timeout: 20_000 * SLOW },
  // (On GitHub the work is split by test across runners with --shard, so the split is even; locally, one file at a time as before.)
  fullyParallel: !!process.env.CI,
  workers: Number(process.env.PW_WORKERS ?? 2),
  retries: process.env.CI ? 1 : 0,
  // (On GitHub each runner writes a blob report; the report job merges them into one HTML report.)
  reporter: process.env.CI ? [['list'], ['blob']] : [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    // (PW_PREBUILT=1: the site was built once by an earlier GitHub job and unpacked into .test-site; only serve it.)
    command: `${process.env.PW_PREBUILT ? '' : 'npx vite build --outDir .test-site --emptyOutDir && '}npx vite preview --outDir .test-site --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/roadtrip.html`,
    // (PW_REUSE=1 reuses a server already on the port, for quick local re-runs after a manual build.)
    reuseExistingServer: !!process.env.PW_REUSE,
    timeout: 300_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
  // Always headless: nothing may open a window or take the keyboard and mouse focus.
  // Chromium covers desktop and (as an iPhone-sized touch device) mobile everywhere. Real WebKit
  // (Safari's engine) runs in CI only: on a Mac it launches Playwright.app, which steals focus.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], headless: true, ...GL, viewport: { width: 1336, height: 1027 } } },
    { name: 'chromium-mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium', headless: true, hasTouch: true, isMobile: true, ...GL } },
    ...(process.env.CI ? [{ name: 'webkit', use: { ...devices['iPhone 13'], headless: true } }] : []),
  ],
});
