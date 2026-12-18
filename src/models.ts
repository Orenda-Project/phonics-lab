import * as ort from 'onnxruntime-web/wasm';
import { condFeatures, prepare, trim } from './features';
import { noiseFor } from './rng';
import { resample } from './audio';

const base = import.meta.env.BASE_URL;
ort.env.wasm.wasmPaths = new URL(`${base}ort/`, document.baseURI).href;
ort.env.wasm.numThreads = 1; // no cross-origin isolation needed, works from any static server

export interface Manifest {
  speaker: { file: string; sampleRate: number; speakerId: number; voice: string; takes: string; best: string };
  listener: { files: Record<string, string>; default: string; thresholds: string; sids: string };
}
export interface Take { seed: number; length_scale: number; noise_scale: number; noise_w: number; v6?: number }
export interface SoundDef { sid: string; ipa: string; example: string; group: string; ids: number[] }

export const getManifest = async (): Promise<Manifest> => {
  const r = await fetch(`${base}models/manifest.json`); if (!r.ok) throw new Error('Models are missing. Run scripts/fetch-models.sh first.'); return r.json();
};
// The share build ships each model as <name>.onnx.json = {"b64": "..."} because the artifact host serves no .onnx files.
const modelBytes = async (r: Response, url: string) => {
  if (!url.endsWith('.json')) return new Uint8Array(await r.arrayBuffer());
  const s = atob((await r.json()).b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u;
};
const loadSession = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`Could not load ${url}`); return ort.InferenceSession.create(await modelBytes(r, url), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }); };

export class Speaker {
  private sess?: ort.InferenceSession; constructor(private m: Manifest, public best: Record<string, Take>) {}
  async load() { this.sess ??= await loadSession(`${base}models/${this.m.speaker.file}`); }
  get rate() { return this.m.speaker.sampleRate; }
  /** One isolated sound, using the stored seed and settings. Output is peak-normalised to 0.9 like the stored takes. */
  async generate(s: SoundDef, t: Take = this.best[s.sid]): Promise<Float32Array> {
    await this.load();
    const ids = [s.ids[0], s.ids[1], 250, 0, ...s.ids.slice(2)], n = noiseFor(t.seed);
    const out = await this.sess!.run({
      input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
      scales: new ort.Tensor('float32', Float32Array.from([t.noise_scale, t.length_scale, t.noise_w]), [3]),
      sid: new ort.Tensor('int64', BigInt64Array.from([BigInt(this.m.speaker.speakerId)]), [1]),
      noise_z: new ort.Tensor('float32', n.z, [1, 192, 2400]),
      noise_dp: new ort.Tensor('float32', n.dp, [1, 2, 400]),
    });
    const y = Float32Array.from(out[this.sess!.outputNames[0]].data as Float32Array); let mx = 0; for (const v of y) mx = Math.max(mx, Math.abs(v));
    return y.map((v) => (v / (mx + 1e-9)) * 0.9);
  }
}

export interface Verdict { verdict: 'correct' | 'not_sure' | 'wrong'; pCorrect: number; top3: string[]; condition: 'clean' | 'phone'; thresholdCorrect: number; thresholdWrong: number }
export class Listener {
  private sess?: ort.InferenceSession; private T: any; sids: string[] = []; size: string; target = '0.1';
  constructor(private m: Manifest) { this.size = m.listener.default; }
  get sizes() { return Object.keys(this.m.listener.files); }
  async setSize(s: string) { if (s !== this.size) { this.size = s; this.sess = undefined; } }
  async load() {
    if (!this.T) { this.T = await (await fetch(`${base}models/${this.m.listener.thresholds}`)).json(); this.sids = await (await fetch(`${base}models/${this.m.listener.sids}`)).json(); }
    this.sess ??= await loadSession(`${base}models/${this.m.listener.files[this.size]}`);
  }
  get targets() { return this.T ? Object.keys(this.T[`tiny_${this.size}`].x) : ['0.1', '0.05']; }
  /** wave must be mono 16 kHz */
  async judge(wave: Float32Array, sound: string): Promise<Verdict> {
    await this.load(); const T = this.T[`tiny_${this.size}`], cfg = T.x[this.target], k = this.sids.indexOf(sound);
    const out = await this.sess!.run({ logmel: new ort.Tensor('float32', prepare(wave), [1, 1, 64, 98]), sid: new ort.Tensor('int64', BigInt64Array.from([BigInt(k)]), [1]) });
    const lp = out[this.sess!.outputNames[0]].data as Float32Array, p = (out[this.sess!.outputNames[1]].data as Float32Array)[0];
    const f = condFeatures(trim(wave)), z = f[0] * T.detector.w[0] + f[1] * T.detector.w[1] + f[2] * T.detector.w[2];
    const cond = 1 / (1 + Math.exp(-z)) > 0.5 ? 'phone' : 'clean';
    const t = cfg.per_sound[cond][sound] ?? cfg.global_by_condition[cond], lo = T.t_lo_10pct_of_correct_below;
    const q = Array.from(lp).slice(0, 47).map((v, i) => [Math.exp(v), i] as const).sort((a, b) => b[0] - a[0]).slice(0, 3).map((a) => this.sids[a[1]]);
    return { verdict: p >= t ? 'correct' : p < lo ? 'wrong' : 'not_sure', pCorrect: p, top3: q, condition: cond, thresholdCorrect: t, thresholdWrong: lo };
  }
  async judgeAt(wave: Float32Array, rate: number, sound: string) { return this.judge(resample(wave, rate, 16000), sound); }
}
