import sounds from './sounds.json';
import type { SoundDef } from './models';

type Note = { v6?: number; phones?: string };
type RumiClip = Note & { id: string; file: string; label: string; accent: string; status: string; synthetic: boolean; licence: string; credit: string };
type DataClip = Note & { file: string; kind: string; licence: string; tier: number; dur: number };
type Entry = { sid: string; rumi: RumiClip[]; model: (Note & { file: string }) | null; dataset: DataClip[] };
type CompareManifest = { speaker: string; sounds: Entry[]; attribution: string };
type Review = { model?: string; best?: string; comment?: string };

const KEY = 'phonics_compare_v1';
const base = import.meta.env.BASE_URL;
const defs = sounds as SoundDef[];
const nice = (sid: string) => sid.replace(/-/g, ' ');
const MODEL_OPTS = ['Model good', 'Model not sure', 'Model wrong'];
const BEST_OPTS = ['Rumi', 'Model', 'Dataset'];
const STATUS: Record<string, string> = {
  listen_first: 'Not yet approved. Passed the machine screen near its limit: listen first.',
  screened_unlistened: 'Not yet approved. Passed the machine screen; nobody has listened.',
  reference_only: 'Synthetic voice. Reference only; never part of a release.',
};
const KIND: Record<string, string> = {
  ref: 'Public reference clip (web)', vctk: 'VCTK cut-out', harvest: 'YouTube clip', held: 'VCTK cut-out, lengthened by us',
};
const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
const ICON_STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const load = (): Record<string, Review> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
let state = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage may be blocked in a sandboxed frame */ } };
const done = (r?: Review) => !!r && !!(r.model || r.best || (r.comment || '').trim());

let current: HTMLAudioElement | null = null, currentBtn: HTMLButtonElement | null = null;
function stopAll() { if (current) { current.pause(); current.currentTime = 0; } if (currentBtn) { currentBtn.innerHTML = `${ICON_PLAY}<span>Play</span>`; currentBtn.classList.remove('live'); } current = currentBtn = null; }

function player(url: string, label: string, notes: Note | null, extra: string[]): string {
  const heard = notes?.phones != null ? `heard <b class="ph">${esc(notes.phones || 'nothing')}</b>` : '';
  const v6 = notes?.v6 != null ? `v6 score <b>${notes.v6.toFixed(2)}</b>` : '';
  const mach = [heard, v6].filter(Boolean).join(' · ');
  return `<div class="clip"><button class="btn play" data-src="${esc(url)}" aria-label="Play ${esc(label)}">${ICON_PLAY}<span>Play</span></button>
    <div class="clip-t">${mach ? `<p class="mach">${mach}</p>` : ''}${extra.map((e) => `<p class="lic">${e}</p>`).join('')}<p class="err" hidden>This clip did not load.</p></div></div>`;
}

function rumiHtml(list: RumiClip[]): string {
  if (!list.length) return `<p class="none">${__PUBLIC__ ? 'not included in the public build (licence not confirmed)' : 'none'}</p>`;
  const one = (c: RumiClip) => `<div class="rc"><p class="tags"><span class="tag">${esc(c.accent)}</span><span class="tag ${c.synthetic ? 'syn' : 'warn'}">${c.synthetic ? 'synthetic' : 'not yet approved'}</span></p>
    ${player(`${base}models/compare/${c.file}`, `Rumi clip ${c.label} ${c.accent}`, c, [esc(STATUS[c.status] || c.status), `${esc(c.licence)}. ${esc(c.credit.replace(/https?:\S+/g, '').replace(/^Audio: /, 'Audio: ').replace(/,\s*$/, ''))}`])}</div>`;
  const [first, ...rest] = list;
  return one(first) + (rest.length ? `<details class="more"><summary>${rest.length} more Rumi clip${rest.length > 1 ? 's' : ''}</summary>${rest.map(one).join('')}</details>` : '');
}
const dataHtml = (list: DataClip[]) => !list.length ? `<p class="none">${__SHARE__ || __PUBLIC__ ? 'none in this build' : 'none'}</p>` : list.map((c, i) => `<div class="rc"><p class="tags"><span class="tag">${esc(KIND[c.kind] || c.kind)}</span>${c.tier === 1 ? '<span class="tag ok">no added vowel heard</span>' : c.tier === 2 ? '<span class="tag">expected phone not heard</span>' : '<span class="tag warn">vowel heard</span>'}</p>
  ${player(`${base}models/compare/${c.file}`, `dataset clip ${i + 1}`, c, [esc(c.licence), `${c.dur.toFixed(2)} s`])}</div>`).join('');

function chips(sid: string, field: 'model' | 'best', opts: string[], label: string): string {
  return `<div class="verd" role="group" aria-label="${label}"><span class="vl">${label}</span>${opts.map((o) => `<button type="button" class="chipb" data-f="${field}" data-v="${o}" aria-pressed="${state[sid]?.[field] === o}">${o}</button>`).join('')}</div>`;
}

export function reviewText(m: CompareManifest): string {
  const lines = [`Phonics lab compare review, ${new Date().toISOString().slice(0, 10)}`, `Speaker model: ${m.speaker}`, `Reviewed ${defs.filter((d) => done(state[d.sid])).length} of ${defs.length} sounds`, ''];
  for (const d of defs) {
    const r = state[d.sid]; if (!done(r)) continue;
    lines.push(`${nice(d.sid)} (${d.ipa}, as in ${d.example})`, `  Model: ${r.model || 'no verdict'}`, `  Best source: ${r.best || 'no pick'}`);
    if ((r.comment || '').trim()) lines.push(`  Comment: ${r.comment!.trim().replace(/\n+/g, ' ')}`);
    lines.push('');
  }
  return lines.join('\n');
}
export function reviewJson(m: CompareManifest) {
  const reviews: Record<string, Review & { rumi_clips: string[]; dataset_clips: string[] }> = {};
  for (const e of m.sounds) if (done(state[e.sid])) reviews[e.sid] = { ...state[e.sid], rumi_clips: e.rumi.map((c) => c.id), dataset_clips: e.dataset.map((c) => c.file) };
  return { created: new Date().toISOString(), speaker: m.speaker, total_sounds: defs.length, reviewed: Object.keys(reviews).length, reviews };
}
async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.append(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); return ok;
  }
}
function download(name: string, text: string, type: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function mountCompare(root: HTMLElement) {
  let m: CompareManifest;
  try { m = await (await fetch(`${base}models/compare/manifest.json`)).json(); }
  catch { root.innerHTML = '<p class="empty">The compare set is not in this copy of the app yet. Run <code>scripts/fetch-compare.sh</code>, then reload.</p>'; return; }
  const byS = new Map(m.sounds.map((e) => [e.sid, e]));
  const nHuman = m.sounds.filter((e) => e.rumi.some((c) => !c.synthetic)).length;
  root.innerHTML = `<section class="cmp-intro"><h2 class="plain">Compare and review</h2>
    <p>${__PUBLIC__ ? 'For each sound: our model, then the best real recording from open-licence data (where we have one).' : 'For each sound: the Rumi library clip first, then our model, then the best real recording from our own data.'} Mark how the model did and which source you would use. Nothing is sent anywhere; your marks stay in this browser.</p>
    <p class="small">${__PUBLIC__ ? '' : `Rumi library v0.1.0: ${nHuman} sounds have a human clip, none is approved. `}Our model: ${esc(m.speaker)}. Dataset clips were picked by two machine checks (the v6 listener score and a phone recogniser that listens for an added vowel), not by ear.</p>
    <div class="cmp-bar" role="group" aria-label="Review actions"><span id="cmp-count" class="cmp-count" role="status"></span>
      <button class="btn play" id="cmp-copy" type="button"><span>Copy review as text</span></button>${__SHARE__ ? '' : '<button class="btn" id="cmp-txt" type="button"><span>Download text</span></button><button class="btn" id="cmp-json" type="button"><span>Download JSON</span></button>'}</div>
    <p id="cmp-msg" class="small" role="status"></p></section><div id="cmp-list"></div>
    <section class="cmp-credit"><h2 class="plain">Credits and licences</h2><p class="small">${__PUBLIC__ ? 'Dataset clips are cut from the VCTK corpus (CC BY 4.0, University of Edinburgh). Our model takes are research-preview output, not for commercial use.' : 'Rumi phonics audio library clips are from the Feed the Monster language packs (Curious Learning, BSD 2-Clause) and a CC0 synthetic set. The library is not approved for release; these clips are for listening only.'}</p>
    <details id="cmp-attr"><summary>${__PUBLIC__ ? 'Dataset ATTRIBUTION' : 'Rumi library ATTRIBUTION'}</summary><pre id="cmp-attr-text">Loading</pre></details>
    <p class="small"><a href="${base}models/compare/ATTRIBUTION.md" target="_blank" rel="noopener">Open ATTRIBUTION.md</a></p></section>`;
  const list = $('#cmp-list'), msg = $('#cmp-msg'), count = $('#cmp-count');
  function $(s: string) { return root.querySelector(s) as HTMLElement; }
  const refresh = () => (count.textContent = `${defs.filter((d) => done(state[d.sid])).length} of ${defs.length} reviewed`);
  const flash = (t: string) => { msg.textContent = t; };
  for (const g of [...new Set(defs.map((d) => d.group))]) {
    const sec = document.createElement('section'); sec.innerHTML = `<h2>${g}</h2><ul class="list"></ul>`; const ul = sec.querySelector('ul')!;
    for (const d of defs.filter((x) => x.group === g)) {
      const e = byS.get(d.sid) || { sid: d.sid, rumi: [], model: null, dataset: [] } as Entry;
      const li = document.createElement('li'); li.className = 'crow'; li.dataset.sid = d.sid;
      li.innerHTML = `<div class="chead"><div class="ipa" aria-hidden="true">${d.ipa}</div><div class="who"><h3>${nice(d.sid)}</h3><p>as in <b>${d.example}</b></p></div></div>
        <div class="srcs">
          <div class="src" data-kind="rumi"><h4><span class="n">1</span> Reference: Rumi library</h4>${rumiHtml(e.rumi)}</div>
          <div class="src" data-kind="model"><h4><span class="n">2</span> Our model</h4>${e.model ? `<div class="rc"><p class="tags"><span class="tag">${esc(m.speaker)}</span></p>${player(`${base}${e.model.file}`, 'our model', e.model, [])}</div>` : '<p class="none">none</p>'}</div>
          <div class="src" data-kind="dataset"><h4><span class="n">3</span> Best dataset clip</h4>${dataHtml(e.dataset)}</div>
        </div>
        <div class="review">${chips(d.sid, 'model', MODEL_OPTS, 'How is the model?')}${chips(d.sid, 'best', BEST_OPTS, 'Best source')}
          <label class="cmt">Comment<textarea rows="2" maxlength="600" placeholder="What you heard">${esc(state[d.sid]?.comment || '')}</textarea></label></div>`;
      ul.append(li);
      li.addEventListener('click', (ev) => {
        const t = (ev.target as HTMLElement).closest('button') as HTMLButtonElement | null; if (!t) return;
        if (t.dataset.f) {
          const f = t.dataset.f as 'model' | 'best', r = (state[d.sid] ||= {}); r[f] = r[f] === t.dataset.v ? undefined : t.dataset.v;
          li.querySelectorAll<HTMLButtonElement>(`[data-f=${f}]`).forEach((b) => b.setAttribute('aria-pressed', String(r[f] === b.dataset.v))); save(); refresh(); return;
        }
        if (t.dataset.src) {
          if (currentBtn === t) { stopAll(); return; }
          stopAll(); const a = new Audio(t.dataset.src); current = a; currentBtn = t; t.innerHTML = `${ICON_STOP}<span>Stop</span>`; t.classList.add('live');
          a.onended = () => { if (current === a) stopAll(); };
          a.onerror = () => { const er = t.closest('.clip')!.querySelector<HTMLElement>('.err'); if (er) er.hidden = false; if (current === a) stopAll(); };
          void a.play().catch(() => { if (current === a) stopAll(); });
        }
      });
      li.querySelector('textarea')!.addEventListener('input', (ev) => { (state[d.sid] ||= {}).comment = (ev.target as HTMLTextAreaElement).value; save(); refresh(); });
    }
    list.append(sec);
  }
  refresh();
  $('#cmp-copy').onclick = async () => {
    const text = reviewText(m), ok = await copy(text); flash(ok ? 'Review copied as text.' : 'Copy was blocked here. The review is below: select it and copy it by hand.');
    msg.querySelector('textarea')?.remove();
    if (!ok) { const ta = document.createElement('textarea'); ta.readOnly = true; ta.rows = 8; ta.value = text; ta.setAttribute('aria-label', 'Review text'); ta.style.cssText = 'display:block;width:100%;margin-top:8px'; msg.append(ta); ta.select(); }
  };
  if (!__SHARE__) $('#cmp-txt').onclick = () => { download('phonics-compare-review.txt', reviewText(m), 'text/plain'); flash('Text file downloaded.'); };
  if (!__SHARE__) $('#cmp-json').onclick = () => { download('phonics-compare-review.json', JSON.stringify(reviewJson(m), null, 1), 'application/json'); flash('JSON file downloaded.'); };
  root.querySelector('#cmp-attr')!.addEventListener('toggle', async (ev) => {
    const pre = root.querySelector('#cmp-attr-text')!; if ((ev.target as HTMLDetailsElement).open && pre.textContent === 'Loading') pre.textContent = await (await fetch(`${base}models/compare/ATTRIBUTION.md`)).text().catch(() => 'Could not load ATTRIBUTION.md');
  });
  (window as any).__compare = { reviewText: () => reviewText(m), reviewJson: () => reviewJson(m), manifest: m };
}
