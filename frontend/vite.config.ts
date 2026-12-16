import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    // In development the API runs separately; proxying keeps the browser same-origin.
    proxy: { '/graphql': 'http://localhost:4000' },
  },
  // Never inline fonts or images as data: URLs; the Content-Security-Policy forbids them.
  build: { assetsInlineLimit: 0 },
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
