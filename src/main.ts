import sounds from './sounds.json';
import { Listener, Speaker, getManifest, type Manifest, type SoundDef, type Take, type Verdict } from './models';
import { prepare, condFeatures, trim } from './features';
import { decodeTo, parseWav, playSamples, record, stopPlayback } from './audio';

const $ = <T extends HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as T;
const base = import.meta.env.BASE_URL;
const defs = sounds as SoundDef[];
const status = $('#status');
const setStatus = (t: string) => (status.textContent = t);

const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
  stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  gen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h2.5l1.5-5 3 10 3-14 3 12 1.5-3H21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  correct: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  not_sure: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 9.5a3 3 0 1 1 4.2 2.7c-.8.4-1.2 1-1.2 1.8M12 18v.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
  wrong: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11m0-11l-11 11" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
};
const LABEL: Record<Verdict['verdict'], string> = { correct: 'Correct', not_sure: 'Not sure', wrong: 'Wrong' };
const nice = (sid: string) => sid.replace(/-/g, ' ');

function drawWave(c: HTMLCanvasElement, x: Float32Array, color: string) {
  const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, w, h); g.fillStyle = color;
  const bars = Math.floor(w / 3), per = x.length / bars;
  for (let i = 0; i < bars; i++) { let m = 0; for (let j = Math.floor(i * per); j < Math.floor((i + 1) * per); j++) m = Math.max(m, Math.abs(x[j])); const bh = Math.max(2, m * h * 0.95); g.fillRect(i * 3, (h - bh) / 2, 2, bh); }
}

// Listener X1, accept / wrong-accept % on the T1c clean test set (round2/listener_v9/BEST_LISTENER.txt, 2026-12-18)
const T1C: Record<string, string> = { '3mb': '57/9', '5mb': '50/6' };
if (__SHARE__) { const l = document.querySelector('.lede'); if (l) l.textContent = 'Hear the 47 sounds, then say one and see what the listener thinks. The listener runs in this browser; no audio leaves it.'; document.title = 'Phonics lab: review build (internal)'; }
if (__PUBLIC__) document.title = 'Phonics lab (research preview)';
async function main() {
  let man: Manifest, best: Record<string, Take>;
  try { man = await getManifest(); best = await (await fetch(`${base}models/${man.speaker.best}`)).json(); }
  catch (e) { setStatus((e as Error).message); $('#app').innerHTML = '<p class="empty">The models are not in this copy of the app yet. Run <code>scripts/fetch-models.sh</code>, then reload.</p>'; return; }
  const speaker = new Speaker(man, best), listener = new Listener(man);
  (window as any).__lab = { speaker, listener, defs, parseWav, prepare, condFeatures, trim };

  const size = $<HTMLSelectElement>('#size'), target = $<HTMLSelectElement>('#target');
  size.innerHTML = listener.sizes.map((s) => `<option value="${s}" ${s === listener.size ? 'selected' : ''}>${s.replace('mb', ' MB')}${T1C[s] ? ` (T1c ${T1C[s]})` : ''}</option>`).join('');
  size.onchange = () => { void listener.setSize(size.value); };
  target.onchange = () => { listener.target = target.value; };
  setStatus(__SHARE__ ? 'Ready. Live generation runs in the full internal app. Here the Sounds tab plays the stored take.' : 'Ready. The models load the first time you use them.');

  const app = $('#app'); const groups = [...new Set(defs.map((d) => d.group))];
  const takeCache = new Map<string, Float32Array>();
  const takeOf = async (sid: string) => { if (!takeCache.has(sid)) takeCache.set(sid, parseWav(await (await fetch(`${base}models/${man.speaker.takes}${sid}.wav`)).arrayBuffer()).samples); return takeCache.get(sid)!; };

  for (const g of groups) {
    const sec = document.createElement('section'); sec.innerHTML = `<h2>${g}</h2><ul class="list"></ul>`; const ul = $('ul', sec);
    for (const d of defs.filter((x) => x.group === g)) {
      const li = document.createElement('li'); li.className = 'row'; li.dataset.sid = d.sid;
      li.innerHTML = `
        <div class="ipa" aria-hidden="true">${d.ipa}</div>
        <div class="who"><h3>${nice(d.sid)}</h3><p>as in <b>${d.example}</b></p></div>
        <div class="wave"><canvas aria-hidden="true"></canvas><i class="sweep"></i></div>
        <div class="acts">
          <button class="btn play" data-act="play">${ICON.play}<span>Play</span></button>
          ${__SHARE__ ? '' : `<button class="btn" data-act="gen">${ICON.gen}<span>Generate</span></button>`}
          <button class="btn mic" data-act="say">${ICON.mic}<span>Say it</span></button>
        </div>
        <div class="out" role="status"></div>`;
      ul.append(li);
      const canvas = $<HTMLCanvasElement>('canvas', li), sweep = $<HTMLElement>('.sweep', li), out = $<HTMLElement>('.out', li);
      const btn = (a: string) => $<HTMLButtonElement>(`[data-act=${a}]`, li);
      let shown: { x: Float32Array; rate: number } | null = null, genWave: Float32Array | null = null;
      const show = (x: Float32Array, rate: number, color: string) => { shown = { x, rate }; drawWave(canvas, x, color); };
      const progress = (f: number) => (sweep.style.transform = `scaleX(${f})`);
      const play = async (x: Float32Array, rate: number) => { document.querySelectorAll<HTMLElement>('.sweep').forEach((s) => (s.style.transform = 'scaleX(0)')); await playSamples(x, rate, progress); };
      const busy = (b: HTMLButtonElement, on: boolean, label?: string) => { b.disabled = on; if (label) $('span', b).textContent = label; };

      void takeOf(d.sid).then((x) => show(x, 22050, getComputedStyle(li).getPropertyValue('--wave') || '#0b6b78')).catch(() => {});

      btn('play').onclick = async () => { const x = genWave ?? (await takeOf(d.sid)); await play(x, genWave ? speaker.rate : 22050); };
      if (!__SHARE__) btn('gen').onclick = async () => {
        const b = btn('gen'); busy(b, true, 'Generating'); out.className = 'out'; out.textContent = 'Running the speaker model in this browser';
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
        try {
          const t0 = performance.now(), y = await speaker.generate(d), ms = Math.round(performance.now() - t0), ref = await takeOf(d.sid);
          genWave = y; show(y, speaker.rate, '#0b6b78');
          const n = Math.min(y.length, ref.length); let md = 0; for (let i = 0; i < n; i++) md = Math.max(md, Math.abs(y[i] - ref[i]));
          const same = y.length === ref.length && md < 0.01;
          out.className = 'out note'; out.textContent = `Generated in ${(ms / 1000).toFixed(1)} s from seed ${best[d.sid].seed}. ${same ? `Matches the stored take (largest sample difference ${md.toFixed(4)}).` : `Differs from the stored take (${y.length} vs ${ref.length} samples, largest difference ${md.toFixed(3)}).`}`;
          (li as any).__gen = { len: y.length, md };
          await play(y, speaker.rate);
        } catch (e) { out.className = 'out err'; out.textContent = `The speaker could not run: ${(e as Error).message}`; }
        busy(b, false, 'Generate');
      };
      let rec: Awaited<ReturnType<typeof record>> | null = null;
      btn('say').onclick = async () => {
        const b = btn('say');
        if (rec) { rec.stop(); return; }
        stopPlayback(); out.className = 'out'; out.textContent = '';
        try { rec = await record(2500); } catch (e) {
          if (__SHARE__) { out.className = 'out'; out.innerHTML = '<label class="filepick">The microphone is not available in this page. Choose a short recording of the sound instead: <input type="file" accept="audio/*" class="file"></label>'; $<HTMLInputElement>('.file', out).onchange = async (ev) => { const f = (ev.target as HTMLInputElement).files?.[0]; if (!f) return; out.textContent = 'Checking the recording'; try { const v = await listener.judge(await decodeTo(f, 16000), d.sid); renderVerdict(out, v, d); (li as any).__verdict = v; } catch (er) { out.className = 'out err'; out.textContent = `The listener could not run: ${(er as Error).message}`; } }; return; }
          out.className = 'out err'; out.textContent = 'The microphone is blocked. Allow it for this site, then try again.'; return; }
        b.classList.add('live'); $('span', b).textContent = 'Stop'; b.innerHTML = `${ICON.stop}<span>Stop</span>`; out.textContent = 'Listening. Say the sound once, then tap Stop.';
        const blob = await rec.blob; rec = null; b.classList.remove('live'); b.innerHTML = `${ICON.mic}<span>Say it</span>`; busy(b, true);
        out.textContent = 'Checking what you said';
        try { const wave = await decodeTo(blob, 16000), v = await listener.judge(wave, d.sid); renderVerdict(out, v, d); (li as any).__verdict = v; }
        catch (e) { out.className = 'out err'; out.textContent = `The listener could not run: ${(e as Error).message}`; }
        busy(b, false);
      };
    }
    app.append(sec);
  }
}

function renderVerdict(out: HTMLElement, v: Verdict, d: SoundDef) {
  out.className = `out verdict ${v.verdict}`;
  const heard = v.top3.map((s) => `${nice(s)}`).join(', ');
  out.innerHTML = `<span class="chip">${ICON[v.verdict]}<b>${LABEL[v.verdict]}</b></span><span class="why">Score ${v.pCorrect.toFixed(2)}; it needs ${v.thresholdCorrect.toFixed(2)} for correct and falls under ${v.thresholdWrong.toFixed(2)} for wrong. Closest to: ${heard}. Heard as ${v.condition === 'phone' ? 'a phone-quality' : 'a clean'} recording.</span>`;
}
void main();

// Tabs: Sounds (above) and Compare (src/compare.ts, loaded the first time it opens). #compare in the address opens it directly.
const tabs = [...document.querySelectorAll<HTMLButtonElement>('.tab')], panels: Record<string, HTMLElement> = { sounds: $('#app'), compare: $('#compare') };
let compareMounted = false;
function openTab(name: 'sounds' | 'compare', focus = false) {
  for (const t of tabs) { const on = t.id === `tab-${name}`; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; if (on && focus) t.focus(); }
  panels.sounds.hidden = name !== 'sounds'; panels.compare.hidden = name !== 'compare';
  document.querySelector<HTMLElement>('.controls')!.hidden = name === 'compare';
  if (history.replaceState) history.replaceState(null, '', name === 'compare' ? '#compare' : location.pathname + location.search);
  if (name === 'compare' && !compareMounted) { compareMounted = true; void import('./compare').then((m) => m.mountCompare(panels.compare)); }
}
tabs.forEach((t) => { t.onclick = () => openTab(t.id === 'tab-compare' ? 'compare' : 'sounds'); t.onkeydown = (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') openTab(t.id === 'tab-compare' ? 'sounds' : 'compare', true); }; });
if (location.hash === '#compare') openTab('compare');
