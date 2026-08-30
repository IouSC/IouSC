import { defineConfig } from 'vite';

// `base` is overridable so the same build works on GitHub Pages
// (https://<user>.github.io/<repo>/) and on a root domain.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
