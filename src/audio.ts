/** Minimal WAV reader (PCM 16/24/32 or float32, mono mix) -> float32 samples. Used for stored takes and test files. */
export function parseWav(buf: ArrayBuffer): { samples: Float32Array; rate: number } {
  const v = new DataView(buf); let p = 12, fmt = 1, ch = 1, rate = 16000, bits = 16, data: [number, number] = [0, 0];
  while (p + 8 <= v.byteLength) {
    const id = String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3)), size = v.getUint32(p + 4, true);
    if (id === 'fmt ') { fmt = v.getUint16(p + 8, true); ch = v.getUint16(p + 10, true); rate = v.getUint32(p + 12, true); bits = v.getUint16(p + 22, true); }
    if (id === 'data') { data = [p + 8, Math.min(size, v.byteLength - p - 8)]; break; }
    p += 8 + size + (size & 1);
  }
  const bytes = bits / 8, n = Math.floor(data[1] / (bytes * ch)), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0;
    for (let c = 0; c < ch; c++) { const o = data[0] + (i * ch + c) * bytes;
      s += fmt === 3 ? v.getFloat32(o, true) : bits === 16 ? v.getInt16(o, true) / 32768 : bits === 24 ? ((v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getInt8(o + 2) << 16)) / 8388608) : v.getInt32(o, true) / 2147483648; }
    out[i] = s / ch; }
  return { samples: out, rate };
}

/** Decode any browser-decodable audio blob and resample to `rate` Hz mono. */
export async function decodeTo(blob: Blob, rate: number): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, 1, rate);
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  if (buf.numberOfChannels === 1) return buf.getChannelData(0).slice();
  const out = new Float32Array(buf.length); for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += d[i] / buf.numberOfChannels; }
  return out;
}

/** Linear-interpolating resampler for model output (22.05 kHz) to the listener rate when needed. */
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x; const n = Math.round((x.length * to) / from), o = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = (i * from) / to, a = Math.floor(t), f = t - a; o[i] = x[a] * (1 - f) + (x[Math.min(a + 1, x.length - 1)] ?? 0) * f; }
  return o;
}

let actx: AudioContext | null = null;
let current: AudioBufferSourceNode | null = null;
/** Play samples; resolves when finished. Calling again stops the previous playback. */
export function playSamples(x: Float32Array, rate: number, onProgress?: (f: number) => void): Promise<void> {
  actx ??= new AudioContext(); void actx.resume(); current?.stop();
  const b = actx.createBuffer(1, x.length, rate); b.copyToChannel(x as Float32Array<ArrayBuffer>, 0);
  const s = actx.createBufferSource(); s.buffer = b; s.connect(actx.destination); current = s; const t0 = actx.currentTime; let alive = true;
  const tick = () => { if (alive && onProgress) { onProgress(Math.min(1, (actx!.currentTime - t0) / b.duration)); requestAnimationFrame(tick); } };
  return new Promise((res) => { s.onended = () => { alive = false; onProgress?.(1); res(); }; s.start(); tick(); });
}
export function stopPlayback() { current?.stop(); }

/** Record from the microphone for up to `maxMs`; stop early with the returned stop(). AGC/NS/echo cancel are off (the listener expects plain audio). */
export async function record(maxMs: number): Promise<{ stop: () => void; blob: Promise<Blob> }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
  const rec = new MediaRecorder(stream), chunks: Blob[] = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  const blob = new Promise<Blob>((res) => { rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); res(new Blob(chunks, { type: rec.mimeType })); }; });
  rec.start(); const timer = setTimeout(() => rec.state !== 'inactive' && rec.stop(), maxMs);
  return { stop: () => { clearTimeout(timer); rec.state !== 'inactive' && rec.stop(); }, blob };
}
