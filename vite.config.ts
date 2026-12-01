// Every .html file at the project root is a page that shares one engine: the
// scenes (index.html), plus pages such as the gallery and the Powder Run game.
// The dev server serves them on its own; the build finds them here, so a new
// page needs no change to this file (list it in src/scenes/index.ts for the menu).
import { defineConfig } from 'vite';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const input = Object.fromEntries(
  readdirSync(root).filter((f) => f.endsWith('.html')).map((f) => [f === 'index.html' ? 'main' : f.slice(0, -5), root + f]),
);

export default defineConfig({
  build: {
    target: 'esnext', // the app uses top-level await
    rollupOptions: { input },
  },
});
