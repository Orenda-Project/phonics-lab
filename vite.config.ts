import { defineConfig } from 'vite';
// SHARE_BUILD=1 builds the reduced review build into dist-share/ (see scripts/build-share.mjs, which stages public-share/ first).
const share = !!process.env.SHARE_BUILD;
// PUBLIC_BUILD=1 builds the public site (live speaker + mic + Compare, open-licence clips only) into dist-public/ (see scripts/build-public.mjs). Needs the page URL to end in a slash.
const pub = !!process.env.PUBLIC_BUILD;
export default defineConfig({
  base: './',
  define: { __SHARE__: JSON.stringify(share), __PUBLIC__: JSON.stringify(pub) },
  plugins: pub ? [{ name: 'public-html', transformIndexHtml: (h: string) => h.replace(/content="Internal review build[^"]*"/, 'content="Phonics lab research preview: hear 47 English sounds from our own tiny speaker model, say one and get a verdict from our tiny listener model, and compare with open-licence recordings. Runs in your browser."').replace(/<p>Internal research models\./, '<p>Research preview. The models were trained partly on non-commercial data and are not for commercial use.') }] : [],
  publicDir: share ? '.tmp/public-share' : pub ? '.tmp/public-public' : 'public',
  build: { outDir: share ? 'dist-share' : pub ? 'dist-public' : 'dist' },
  server: { host: '127.0.0.1', port: 5174 }, preview: { host: '127.0.0.1', port: 5174 },
});
