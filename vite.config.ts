// Every .html file at the project root is a page that shares one engine: the
// scenes (index.html), plus pages such as the gallery and the Powder Run game.
// The dev server serves them on its own; the build finds them here, so a new
// page needs no change to this file (list it in src/scenes/index.ts for the menu).
import { defineConfig, runnerImport, type Plugin } from 'vite';
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const input = Object.fromEntries(
  readdirSync(root).filter((f) => f.endsWith('.html')).map((f) => [f === 'index.html' ? 'main' : f.slice(0, -5), root + f]),
);

// Road Trip's arm mesh, sculpted once here instead of on every visit (src/games/roadtrip/arm-bake.ts).
// The build writes it as roadtrip-arm-<hash>.bin; the dev server bakes it again whenever the
// sculpting code has changed. The page finds the name in import.meta.env.VITE_ARM_BAKE.
// The same arm in a long sleeve is a second file, roadtrip-sleeve-<hash>.bin (VITE_SLEEVE_BAKE), fetched
// only by a visit that wears one.
function armBake(): Plugin {
  const MESH = root + 'src/games/roadtrip/hand3d-mesh.ts';
  const PACK = root + 'src/games/roadtrip/arm-bake.ts';
  const NAMES = ['roadtrip-arm', 'roadtrip-sleeve'];
  let files = [MESH, PACK];
  let last: { key: string; bytes: Buffer[] } | null = null;
  // The source of everything the bake runs (three included, by its version).
  const sourceKey = () => {
    const h = createHash('sha256');
    for (const f of files) h.update(f).update(readFileSync(f));
    h.update(JSON.parse(readFileSync(root + 'node_modules/three/package.json', 'utf8')).version);
    return h.digest('hex');
  };
  const bake = async (): Promise<Buffer[]> => {
    const key = sourceKey();
    if (last?.key === key) return last.bytes;
    const opts = { configFile: false as const, logLevel: 'silent' as const };
    const [mesh, pack] = await Promise.all([
      runnerImport<typeof import('./src/games/roadtrip/hand3d-mesh')>(MESH, opts),
      runnerImport<typeof import('./src/games/roadtrip/arm-bake')>(PACK, opts),
    ]);
    files = [...new Set([MESH, PACK, ...mesh.dependencies, ...pack.dependencies].filter((f) => f.startsWith(root + 'src/')))];
    const bytes = NAMES.map((_, long) => gzipSync(pack.module.packGeometry(mesh.module.buildArmGeometry(!!long).geometry), { level: 9 }));
    last = { key: sourceKey(), bytes };
    return bytes;
  };
  let bytes: Buffer[] = [];
  let names = NAMES.map((n) => `${n}.bin`);
  return {
    name: 'arm-bake',
    async config(_, { command }) {
      if (command === 'build') {
        bytes = await bake();
        names = NAMES.map((n, i) => `${n}-${createHash('sha256').update(bytes[i]).digest('hex').slice(0, 10)}.bin`);
      }
      return { define: { 'import.meta.env.VITE_ARM_BAKE': JSON.stringify(names[0]), 'import.meta.env.VITE_SLEEVE_BAKE': JSON.stringify(names[1]) } };
    },
    generateBundle() {
      bytes.forEach((source, i) => this.emitFile({ type: 'asset', fileName: names[i], source }));
    },
    configureServer(server) {
      // Baked on request (only Road Trip asks), again whenever the sculpting code changed; never cached.
      server.middlewares.use(async (req, res, next) => {
        const i = names.findIndex((n) => req.url?.split('?')[0] === server.config.base + n);
        if (i < 0) return next();
        try {
          const b = (await bake())[i];
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('Cache-Control', 'no-store');
          res.end(b);
        } catch (e) {
          server.config.logger.error(`arm-bake: ${(e as Error).stack ?? e}`);
          res.statusCode = 500;
          res.end();
        }
      });
    },
  };
}

// The shaders are written in the source with their reasons beside them, in templates marked /* glsl */. No
// minifier looks inside a template, so the build takes out the comments and the indents: a visit
// doesn't download them. (Only of the shaders' own text, never of what is put into it with ${}.)
function plainShaders(): Plugin {
  return {
    name: 'plain-shaders',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (!/\.ts$/.test(id) || !code.includes('/* glsl */ `')) return null;
      const MARK = '/* glsl */ `';
      let out = '';
      let i = 0;
      for (;;) {
        const at = code.indexOf(MARK, i);
        if (at < 0) return { code: out + code.slice(i), map: null };
        let p = at + MARK.length;
        out += code.slice(i, p);
        for (;;) {
          let q = p;
          while (code[q] !== '`' && !(code[q] === '$' && code[q + 1] === '{')) q += code[q] === '\\' ? 2 : 1;
          const text = code.slice(p, q);
          const cut = text.lastIndexOf('\n') + 1;
          // (A comment with something put into it stays, or its end would be left standing as code.)
          const open = code[q] === '$' && text.slice(cut).includes('//') ? cut : text.length;
          out += text.slice(0, open).replace(/[ \t]*\/\/[^\n]*/g, '').replace(/\n\s+/g, '\n') + text.slice(open);
          p = q;
          if (code[p] === '`') break;
          // What is put in: copied as it is, up to its own closing brace.
          let depth = 0;
          do {
            if (code[p] === '{') depth++;
            else if (code[p] === '}') depth--;
            out += code[p++];
          } while (depth || code[p - 1] !== '}');
        }
        i = p;
      }
    },
  };
}

export default defineConfig({
  plugins: [armBake(), plainShaders()],
  build: {
    target: 'esnext', // the app uses top-level await
    rollupOptions: { input },
  },
});
