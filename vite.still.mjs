// A dev server that never reloads on file changes (port 5190): for testing a
// page steadily while other files are being edited. Restart it to see changes.
export default {
  server: { port: 5190, strictPort: true, hmr: false, watch: { ignored: ['**/*'] } },
};
