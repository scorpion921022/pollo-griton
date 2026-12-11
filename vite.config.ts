import { defineConfig } from 'vite';

// The game server (server/index.js) serves dist/ in production. In dev, Vite proxies
// the API and WebSocket to it, so run `npm run server` alongside `npm run dev`.
export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5188,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/ws': { target: 'ws://127.0.0.1:3000', ws: true },
    },
  },
  preview: { host: '127.0.0.1', port: 4188, strictPort: true },
  build: { sourcemap: false, chunkSizeWarningLimit: 900 },
});
