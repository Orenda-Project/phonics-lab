// copies the onnxruntime-web wasm runtime into public/ort so the app runs offline
import { mkdirSync, copyFileSync } from 'node:fs';
mkdirSync('public/ort', { recursive: true });
for (const f of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) copyFileSync(`node_modules/onnxruntime-web/dist/${f}`, `public/ort/${f}`);
console.log('ort runtime copied to public/ort');
