// Public build -> dist-public/ (published on the Orenda Tinkering site under phonics-lab/). Full app: live speaker ONNX, live mic, listener X1 3 MB, Compare tab.
// Models are public by Kamal's decision of 2026-12-18 (research previews, partly non-commercial data). AUDIO is still filtered:
//   dropped: Rumi library clips (licence of the audio not confirmed), every YouTube/harvest clip, any clip whose licence is not clearly open. Kept: VCTK (CC BY 4.0).
//   configs and manifests are scrubbed of server paths and dataset fields.
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { homedir } from 'node:os';
const P = 'public/models', S = '.tmp/public-public', M = `${S}/models`;
const PM = process.env.PM || `${homedir()}/Documents/free_work/phonics-model`;
const SPK = process.env.SPEAKER_DIR || `${PM}/hf_upload/speaker_yg9_250`;
const ONNX = process.env.SPEAKER_ONNX || `${SPK}/exports/Yg9_250_fixnoise.onnx`;
const TAKES = process.env.TAKES_DIR || `${SPK}/best_takes_p228`;
if (!existsSync(`${P}/compare/manifest.json`)) throw new Error('run scripts/fetch-models.sh and scripts/fetch-compare.sh first (listener + compare sources)');
for (const f of [ONNX, `${TAKES}/best.json`]) if (!existsSync(f)) throw new Error(`missing ${f}`);
rmSync(S, { recursive: true, force: true }); rmSync('dist-public', { recursive: true, force: true });
for (const d of ['speaker/takes', 'listener', 'compare/picked']) mkdirSync(`${M}/${d}`, { recursive: true }); mkdirSync(`${S}/ort`, { recursive: true });
cpSync(ONNX, `${M}/speaker/speaker.onnx`); cpSync(`${TAKES}/best.json`, `${M}/speaker/best.json`);
for (const f of readdirSync(TAKES)) if (f.endsWith('.wav')) cpSync(`${TAKES}/${f}`, `${M}/speaker/takes/${f}`);
const man = JSON.parse(readFileSync(`${P}/manifest.json`, 'utf8'));
man.listener.files = { '3mb': man.listener.files['3mb'] }; man.listener.default = '3mb';
cpSync(`${P}/${man.listener.files['3mb']}`, `${M}/${man.listener.files['3mb']}`);
for (const f of [man.listener.thresholds, man.listener.sids]) cpSync(`${P}/${f}`, `${M}/${f}`);
writeFileSync(`${M}/manifest.json`, JSON.stringify(man));
for (const f of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) cpSync(`public/ort/${f}`, `${S}/ort/${f}`);
// compare: open-licence dataset clips only (existing share filter), and never harvest (YouTube) clips. No Rumi library clips.
const OPEN = /\b(CC0|CC BY(-SA)? ?(\d\.\d)?)\b/;
const NOT_OPEN = /standard licen[cs]e|internal|non-?commercial|\bNC\b|unknown/i;
const c = JSON.parse(readFileSync(`${P}/compare/manifest.json`, 'utf8')); let kept = 0, dropped = 0;
for (const s of c.sounds) {
  s.rumi = [];
  s.dataset = s.dataset.filter((d) => { const ok = d.kind !== 'harvest' && OPEN.test(d.licence) && !NOT_OPEN.test(d.licence); ok ? kept++ : dropped++; if (ok) cpSync(`${P}/compare/${d.file}`, `${M}/compare/${d.file}`); return ok; });
  for (const d of s.dataset) for (const k of Object.keys(d)) if (/path|src|source|video|url|speaker|spk/i.test(k)) delete d[k];
}
c.speaker = 'Yg9 (research preview)';
writeFileSync(`${M}/compare/manifest.json`, JSON.stringify(c));
writeFileSync(`${M}/compare/ATTRIBUTION.md`, `# Attribution and licences\n\nDataset clips are cut from the VCTK corpus (CC BY 4.0, University of Edinburgh, https://datashare.ed.ac.uk/handle/10283/3443). Trimming and levelling only.\n\nThe speaker and listener models are research previews, trained partly on non-commercial data. Not for commercial use.\n`);
console.log(`dataset clips kept ${kept}, dropped ${dropped}; sounds with none: ${c.sounds.filter((s) => !s.dataset.length).length}`);
execSync('node scripts/setup-ort.mjs && npx tsc && npx vite build', { stdio: 'inherit', env: { ...process.env, PUBLIC_BUILD: '1' } });
import { readdirSync as rd, rmSync as rm } from 'node:fs';
// ort.env.wasm.wasmPaths points at ort/, so Vite's bundled copy of the wasm is dead weight (15 MB)
for (const f of rd('dist-public/assets')) if (f.endsWith('.wasm')) rm('dist-public/assets/' + f);
