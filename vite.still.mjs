// A dev server that never reloads on file changes (port 5190): for testing a
// page steadily while other files are being edited. Restart it to see changes.
// Unlike the main dev server, it plays sound: it's the copy for listening to.
export default {
  define: { 'import.meta.env.VITE_SOUND': '"1"' },
  server: { port: 5190, strictPort: true, hmr: false, watch: { ignored: ['**/*'] } },
};
