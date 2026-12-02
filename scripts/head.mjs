// Shared by the packaging scripts: a clean copy of the last COMMIT (never the
// working folder), so half-finished edits can't leak into what gets built.
import { execSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Hooks run from GUI git clients may not have the shell's PATH: find npx next to this node.
process.env.PATH = `${dirname(process.execPath)}:${process.env.PATH ?? '/usr/bin:/bin'}`;

export const repo = new URL('..', import.meta.url).pathname;

/** Extracts HEAD into `dir` (emptied first) with node_modules linked in. Returns the short hash. */
export function checkoutHead(dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  execSync(`git archive HEAD | tar -x -C "${dir}"`, { cwd: repo });
  symlinkSync(join(repo, 'node_modules'), join(dir, 'node_modules'));
  return execSync('git rev-parse --short HEAD', { cwd: repo }).toString().trim();
}

/** Builds every page of the checkout with relative asset paths into `outDir`. */
export function buildSite(dir, outDir, quiet = false) {
  execSync(`npx vite build --base ./ --outDir "${outDir}" --emptyOutDir`, { cwd: dir, stdio: quiet ? 'pipe' : 'inherit' });
}
