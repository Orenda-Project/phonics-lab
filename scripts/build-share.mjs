// Reduced, shareable review build -> dist-share/ (publish it as a private Claude Artifact, never on a public host).
// Keeps: stored speaker takes, listener 1/3 MB + thresholds + sids, Rumi clips, dataset clips with an OPEN licence only.
// The artifact host serves no .onnx, so listener models are written as .onnx.json (base64) and decoded in models.ts.
// Drops: the speaker ONNX (live generation), the 5 MB listener, every dataset clip whose licence is not clearly open.
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
const P = 'public/models', S = '.tmp/public-share', M = `${S}/models`;
if (!existsSync(`${P}/compare/manifest.json`)) throw new Error('run scripts/fetch-models.sh and scripts/fetch-compare.sh first');
rmSync(S, { recursive: true, force: true }); rmSync('dist-share', { recursive: true, force: true });
mkdirSync(`${M}/speaker`, { recursive: true }); mkdirSync(`${M}/listener`, { recursive: true }); mkdirSync(`${S}/ort`, { recursive: true });
cpSync(`${P}/speaker/takes`, `${M}/speaker/takes`, { recursive: true }); cpSync(`${P}/speaker/best.json`, `${M}/speaker/best.json`);
const man = JSON.parse(readFileSync(`${P}/manifest.json`, 'utf8')); const keep = ['1mb', '3mb'];
for (const k of Object.keys(man.listener.files)) if (!keep.includes(k)) delete man.listener.files[k]; else { man.listener.files[k] += '.json'; writeFileSync(`${M}/${man.listener.files[k]}`, JSON.stringify({ b64: readFileSync(`${P}/${man.listener.files[k].slice(0, -5)}`).toString('base64') })); }
for (const f of [man.listener.thresholds, man.listener.sids]) cpSync(`${P}/${f}`, `${M}/${f}`);
writeFileSync(`${M}/manifest.json`, JSON.stringify(man));
for (const f of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) cpSync(`public/ort/${f}`, `${S}/ort/${f}`);
// compare: open-licence dataset clips only (CC0, CC BY, CC BY 4.0 incl. VCTK). Anything else is dropped.
const OPEN = /\b(CC0|CC BY(-SA)? ?(\d\.\d)?)\b/;
const NOT_OPEN = /standard licen[cs]e|internal|non-?commercial|\bNC\b|unknown/i;
const c = JSON.parse(readFileSync(`${P}/compare/manifest.json`, 'utf8')); let kept = 0, dropped = 0;
mkdirSync(`${M}/compare/picked`, { recursive: true }); cpSync(`${P}/compare/rumi`, `${M}/compare/rumi`, { recursive: true }); cpSync(`${P}/compare/ATTRIBUTION.md`, `${M}/compare/ATTRIBUTION.md`);
for (const s of c.sounds) {
  s.dataset = s.dataset.filter((d) => { const ok = OPEN.test(d.licence) && !NOT_OPEN.test(d.licence); ok ? kept++ : dropped++; if (ok) cpSync(`${P}/compare/${d.file}`, `${M}/compare/${d.file}`); return ok; });
  for (const d of s.dataset) d.licence = d.licence.replace(/\s*\(video [^)]*\)/, '').replace(/,\s*video \S+$/, '');
}
writeFileSync(`${M}/compare/manifest.json`, JSON.stringify(c));
console.log(`dataset clips kept ${kept}, dropped ${dropped}; sounds with none: ${c.sounds.filter((s) => !s.dataset.length).length}`);
execSync('node scripts/setup-ort.mjs && npx tsc && npx vite build', { stdio: 'inherit', env: { ...process.env, SHARE_BUILD: '1' } });
