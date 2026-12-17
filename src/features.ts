// Exact JS port of round2/listener_v7/export/listener_v4_features.py (+ the condition features in scorer.py).
const SR = 16000, NFFT = 512, WIN = 400, HOP = 160, NMEL = 64, FMIN = 50, FMAX = 8000, W = 16000;

function fftInPlace(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
/** power spectrum |rfft(x, n)|^2 for any n (Bluestein when n is not a power of two) */
export function powerSpectrum(x: ArrayLike<number>, n = x.length): Float64Array {
  const half = (n >> 1) + 1, out = new Float64Array(half);
  if ((n & (n - 1)) === 0) {
    const re = new Float64Array(n), im = new Float64Array(n); for (let i = 0; i < Math.min(n, x.length); i++) re[i] = x[i];
    fftInPlace(re, im); for (let k = 0; k < half; k++) out[k] = re[k] * re[k] + im[k] * im[k]; return out;
  }
  let m = 1; while (m < 2 * n - 1) m <<= 1;
  const cr = new Float64Array(n), ci = new Float64Array(n);
  for (let k = 0; k < n; k++) { const a = (Math.PI * ((k * k) % (2 * n))) / n; cr[k] = Math.cos(a); ci[k] = Math.sin(a); }
  const ar = new Float64Array(m), ai = new Float64Array(m), br = new Float64Array(m), bi = new Float64Array(m);
  for (let k = 0; k < n; k++) { ar[k] = x[k] * cr[k]; ai[k] = -x[k] * ci[k]; }
  br[0] = cr[0]; bi[0] = ci[0];
  for (let k = 1; k < n; k++) { br[k] = br[m - k] = cr[k]; bi[k] = bi[m - k] = ci[k]; }
  fftInPlace(ar, ai); fftInPlace(br, bi);
  for (let k = 0; k < m; k++) { const r = ar[k] * br[k] - ai[k] * bi[k], i = ar[k] * bi[k] + ai[k] * br[k]; ar[k] = r; ai[k] = -i; } // conj for inverse
  fftInPlace(ar, ai);
  for (let k = 0; k < half; k++) { const r = ar[k] / m, i = -ai[k] / m; const yr = r * cr[k] + i * ci[k], yi = -r * ci[k] + i * cr[k]; out[k] = yr * yr + yi * yi; }
  return out;
}

const MEL = (() => {
  const h2m = (f: number) => 2595 * Math.log10(1 + f / 700), m2h = (m: number) => 700 * (10 ** (m / 2595) - 1);
  const pts = Array.from({ length: NMEL + 2 }, (_, i) => m2h(h2m(FMIN) + ((h2m(FMAX) - h2m(FMIN)) * i) / (NMEL + 1)));
  const nb = NFFT / 2 + 1, M = new Float32Array(NMEL * nb);
  for (let i = 0; i < NMEL; i++) { const [l, c, r] = [pts[i], pts[i + 1], pts[i + 2]];
    for (let k = 0; k < nb; k++) { const f = (k * SR) / NFFT; M[i * nb + k] = Math.fround(Math.max(0, Math.min((f - l) / (c - l), (r - f) / (r - c)))); } }
  return M;
})();
const HANN = Float32Array.from({ length: WIN }, (_, i) => Math.fround(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN)));

export function trim(y0: Float32Array): Float32Array {
  let mx = 0; for (const v of y0) mx = Math.max(mx, Math.abs(v));
  let y = Float32Array.from(y0, (v) => (v / (mx + 1e-9)) * 0.9);
  const n = Math.floor(y.length / 160);
  if (n > 2) {
    const e = new Float64Array(n); let emax = -Infinity;
    for (let f = 0; f < n; f++) { let s = 0; for (let i = 0; i < 160; i++) s += y[f * 160 + i] ** 2; e[f] = 20 * Math.log10(Math.sqrt(s / 160) + 1e-9); emax = Math.max(emax, e[f]); }
    let first = -1, last = -1; for (let f = 0; f < n; f++) if (e[f] > emax - 40) { if (first < 0) first = f; last = f; }
    y = y.slice(Math.max(0, first * 160 - 480), Math.min(y.length, (last + 1) * 160 + 480));
  }
  return y.slice(0, 2 * SR);
}
export function windowClip(x0: Float32Array): Float32Array {
  let mean = 0; for (const v of x0) mean += v; mean /= x0.length;
  let v2 = 0; for (const v of x0) v2 += (v - mean) ** 2; const sd = Math.sqrt(v2 / x0.length);
  let x = Float32Array.from(x0, (v) => (v - mean) / (sd + 1e-7));
  if (x.length > W) {
    const n = Math.floor(x.length / 160), e = new Float64Array(n);
    for (let f = 0; f < n; f++) { let s = 0; for (let i = 0; i < 160; i++) s += x[f * 160 + i] ** 2; e[f] = s / 160; }
    const K = Math.max(1, Math.floor(W / 160 / 2)), half = (K - 1) >> 1; let best = -Infinity, arg = 0;
    for (let i = 0; i < n; i++) { let s = 0; for (let j = -half; j <= K - 1 - half; j++) { const t = i + j; if (t >= 0 && t < n) s += e[t]; } if (s > best) { best = s; arg = i; } }
    const k = arg * 160 + 80, s0 = Math.min(Math.max(k - W / 2, 0), x.length - W); x = x.slice(s0, s0 + W);
  }
  const off = Math.floor((W - x.length) / 2), out = new Float32Array(W); out.set(x, off); return out;
}
export function logmel(w: Float32Array): Float32Array {
  const n = 1 + Math.floor((w.length - WIN) / HOP), nb = NFFT / 2 + 1, out = new Float32Array(NMEL * n), fr = new Float64Array(WIN);
  for (let t = 0; t < n; t++) {
    for (let i = 0; i < WIN; i++) fr[i] = Math.fround(w[t * HOP + i] * HANN[i]);
    const S = powerSpectrum(fr, NFFT);
    for (let b = 0; b < NMEL; b++) { let s = 0; for (let k = 0; k < nb; k++) s += S[k] * MEL[b * nb + k]; out[b * n + t] = Math.log(s + 1e-6); }
  }
  for (let b = 0; b < NMEL; b++) { let m = 0; for (let t = 0; t < n; t++) m += out[b * n + t]; m /= n; for (let t = 0; t < n; t++) out[b * n + t] -= m; }
  return out; // [64, 98]
}
/** model input `logmel` data, shape [1,1,64,98] */
export function prepare(y: Float32Array): Float32Array {
  let t = trim(y); if (t.length < 4800) { const p = new Float32Array(4800); p.set(t); t = p; }
  return logmel(windowClip(t));
}
/** scorer.py _cond_features on the trimmed clip: [noise floor/20, log(rolloff95 + 100) - 7, 1] */
export function condFeatures(trimmed: Float32Array): number[] {
  let mx = 0; for (const v of trimmed) mx = Math.max(mx, Math.abs(v));
  const x = Float32Array.from(trimmed, (v) => v / (mx + 1e-9)), n = Math.floor(x.length / 400); let nf = 0;
  if (n >= 3) {
    const e: number[] = []; for (let f = 0; f < n; f++) { let s = 0; for (let i = 0; i < 400; i++) s += x[f * 400 + i] ** 2; e.push(10 * Math.log10(s / 400 + 1e-12)); }
    const sorted = [...e].sort((a, b) => a - b), pos = 0.1 * (n - 1), lo = Math.floor(pos), p10 = sorted[lo] + (sorted[Math.min(lo + 1, n - 1)] - sorted[lo]) * (pos - lo);
    nf = p10 - Math.max(...e);
  }
  const S = powerSpectrum(x), tot = S.reduce((a, b) => a + b, 0) + 1e-12; let c = 0, idx = S.length;
  for (let k = 0; k < S.length; k++) { c += S[k]; if (c / tot >= 0.95) { idx = k; break; } }
  const ro = (idx * 8000) / (S.length - 1);
  return [nf / 20, Math.log(ro + 100) - 7, 1];
}
