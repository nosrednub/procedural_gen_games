// Two pages share one engine: the screensaver (index.html) and the Powder Run
// game (ski.html). The dev server serves both on its own; the build needs them listed.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  build: {
    target: 'esnext', // the app uses top-level await
    rollupOptions: {
      input: { main: page('./index.html'), ski: page('./ski.html'), gallery: page('./gallery.html') },
    },
  },
});
