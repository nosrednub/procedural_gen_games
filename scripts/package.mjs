// Packages everything for sharing:
//   artifact/site/            the built app (relative paths), both pages and all scenes
//   artifact/site/pixel-scenes-skill.zip   the reusable skill: SKILL.md + a full working template
//   artifact/page.html        the artifact's page (content only: the host adds the html/head/body skeleton)
// Run: npm run package
// It packages the last COMMIT, never the working folder, so half-finished
// edits in progress can't leak into what gets shared.
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';

const repo = new URL('..', import.meta.url).pathname;
const out = join(repo, 'artifact');
const root = join(repo, '.package-src');
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
execSync(`git archive HEAD | tar -x -C ${root}`, { cwd: repo });
symlinkSync(join(repo, 'node_modules'), join(root, 'node_modules'));
const site = join(out, 'site');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// 1. The app, built with relative asset paths so it runs from any folder.
execSync(`npx vite build --base ./ --outDir ${site} --emptyOutDir`, { cwd: root, stdio: 'inherit' });

// 2. The skill: the guide plus a complete, runnable copy of this project as the template.
const skill = join(out, 'skill', 'pixel-scenes');
const tpl = join(skill, 'template');
mkdirSync(tpl, { recursive: true });
cpSync(join(root, 'skill', 'SKILL.md'), join(skill, 'SKILL.md'));
const pages = readdirSync(root).filter((f) => f.endsWith('.html')); // every page, as vite.config.ts builds them
for (const f of ['package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', 'vite.still.mjs', ...pages, '.gitignore'])
  if (existsSync(join(root, f))) cpSync(join(root, f), join(tpl, f));
cpSync(join(root, 'src'), join(tpl, 'src'), { recursive: true });
// Artifacts serve text, not archives: bundle the files as JSON (path -> text);
// the page zips them in the browser when someone clicks download.
const bundle = {};
const walk = (dir, rel) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, `${rel}/${e.name}`);
    else bundle[`${rel}/${e.name}`] = readFileSync(p, 'utf8');
  }
};
walk(skill, 'pixel-scenes');
writeFileSync(join(site, 'pixel-scenes-skill.json'), JSON.stringify(bundle));

// 3. The artifact page: the built index.html without its own document skeleton.
const html = readFileSync(join(site, 'index.html'), 'utf8');
const head = html.match(/<head>([\s\S]*?)<\/head>/)[1];
const body = html.match(/<body>([\s\S]*?)<\/body>/)[1];
const keep = head
  .replace(/<meta charset[^>]*>\s*/i, '')
  .replace(/<meta name="viewport"[^>]*>\s*/i, '')
  .replace(/<title>[^<]*<\/title>\s*/i, '');
writeFileSync(join(out, 'page.html'), `<title>Seeded Pixel Worlds</title>\n${keep.trim()}\n${body.trim()}\n`);
rmSync(root, { recursive: true, force: true });
console.log('packaged', execSync('git rev-parse --short HEAD', { cwd: repo }).toString().trim(), '->', out);
