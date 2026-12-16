import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: false,
    // Bundled JS/CSS go to dist/static, so public/assets (hash-verified GLB
    // files served at assets/…) is never overwritten by hashed bundle names.
    assetsDir: 'static',
    assetsInlineLimit: 0
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    reporters: ['default']
  }
});
