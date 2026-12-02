// Builds the macOS screensaver from the last commit and installs it:
//   ~/Library/Screen Savers/Pixel Scenes.saver
//
//   npm run saver          build and install (the first install, or any time)
//   node scripts/saver.mjs --hook
//                          what the post-commit hook runs: the same, but only
//                          if the saver is already installed, so commits never
//                          install it somewhere by surprise
//
// The saver is a small Swift shell (saver/) around the built site, which goes
// inside the bundle. The new bundle is assembled and signed beside the old one,
// then swapped in with a rename, so the screensaver never sees half a build.
// Only one build runs at a time: a commit during a build marks it to run again.
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, rmdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { repo, checkoutHead, buildSite } from './head.mjs';

const NAME = 'Pixel Scenes.saver';
const dest = join(homedir(), 'Library', 'Screen Savers');
const installed = join(dest, NAME);
const hook = process.argv.includes('--hook');
const work = join(repo, '.saver-build');
const lock = join(repo, '.saver-build.lock');
const again = join(repo, '.saver-build.again');

if (hook && !existsSync(installed)) {
  console.log('saver not installed; nothing to update (npm run saver installs it)');
  process.exit(0);
}

// One build at a time. If one is running, ask it to go again when it finishes.
try {
  mkdirSync(lock);
} catch {
  writeFileSync(again, '');
  console.log('a saver build is already running; it will rebuild for this commit when done');
  process.exit(0);
}
try {
  do {
    rmSync(again, { force: true });
    build();
  } while (existsSync(again));
} finally {
  rmdirSync(lock);
}

function build() {
  const t0 = Date.now();
  const src = join(work, 'src');
  const hash = checkoutHead(src);
  const date = new Date().toLocaleString('sv-SE').slice(0, 16); // local time, YYYY-MM-DD HH:MM
  const bundle = join(work, NAME);
  rmSync(bundle, { recursive: true, force: true });
  const contents = join(bundle, 'Contents');
  mkdirSync(join(contents, 'MacOS'), { recursive: true });
  mkdirSync(join(contents, 'Resources'), { recursive: true });

  // The site, built from the commit, inside the bundle.
  buildSite(src, join(contents, 'Resources', 'site'), true);

  // The native shell.
  const plist = readFileSync(join(src, 'saver', 'Info.plist'), 'utf8')
    .replace('__VERSION__', `${hash} (${date})`)
    .replace('__BUILD__', String(Math.floor(Date.now() / 1000)));
  writeFileSync(join(contents, 'Info.plist'), plist);
  const obj = join(work, 'view.o');
  const bin = join(contents, 'MacOS', 'PixelScenes');
  const target = `${execSync('uname -m').toString().trim()}-apple-macos13`;
  execSync(`swiftc -O -parse-as-library -module-name PixelScenes -target ${target} -c "${join(src, 'saver', 'PixelScenesView.swift')}" -o "${obj}"`, { stdio: 'pipe' });
  execSync(`swiftc -target ${target} "${obj}" -o "${bin}" -Xlinker -bundle -framework ScreenSaver -framework WebKit`, { stdio: 'pipe' });
  // Keep the shell's source beside it: builds aren't byte-identical, so this is
  // how the next build tells whether the native code really changed.
  const shell = readFileSync(join(src, 'saver', 'PixelScenesView.swift'));
  writeFileSync(join(contents, 'Resources', 'shell.swift'), shell);
  execSync(`codesign --force --sign - "${bundle}"`, { stdio: 'pipe' });

  // Swap it in. If the native code changed, the host process still holds the
  // old code, so end it; it starts fresh the next time the screensaver runs.
  mkdirSync(dest, { recursive: true });
  const oldShell = join(installed, 'Contents', 'Resources', 'shell.swift');
  const codeChanged = !existsSync(oldShell) || !readFileSync(oldShell).equals(shell);
  const old = join(dest, `.${NAME}.old`);
  rmSync(old, { recursive: true, force: true });
  if (existsSync(installed)) renameSync(installed, old);
  renameSync(bundle, installed);
  rmSync(old, { recursive: true, force: true });
  if (codeChanged) execSync('killall legacyScreenSaver 2>/dev/null || true');
  rmSync(src, { recursive: true, force: true });
  console.log(`${date}  saver ${hash} installed in ${((Date.now() - t0) / 1000).toFixed(0)} s${codeChanged ? ' (native code changed)' : ''}`);
}
