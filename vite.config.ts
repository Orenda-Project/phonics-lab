import { defineConfig } from 'vite';
// SHARE_BUILD=1 builds the reduced review build into dist-share/ (see scripts/build-share.mjs, which stages public-share/ first).
const share = !!process.env.SHARE_BUILD;
export default defineConfig({
  base: './',
  define: { __SHARE__: JSON.stringify(share) },
  publicDir: share ? '.tmp/public-share' : 'public',
  build: { outDir: share ? 'dist-share' : 'dist' },
  server: { host: '127.0.0.1', port: 5174 }, preview: { host: '127.0.0.1', port: 5174 },
});
