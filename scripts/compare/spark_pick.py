"""Runs ON SPARK (CPU only, 3 threads, run it under nice 10): scores candidate real recordings of each of the 47 sounds with the two machine critics, and picks the best 2 per sound.
  critic 1: listener v6 verifier probability (round2/speaker_r9/scripts/score6.py, the same ruler as ruler10.py / critic10.py)
  critic 2: phone recogniser (same model and decoding as round2/speaker_r10/scripts/phonrec10.py): what phones it hears, and whether a vowel was added after a consonant
usage: ~/kamal/phonics-model/.venv-a/bin/python spark_pick.py IN_DIR OUT_DIR
  IN_DIR  : rumi/*.wav + rumi.json (from rumi_map.py) and model/<sid>.wav (our speaker takes)
  OUT_DIR : picks.json (per sid: model/rumi notes + up to 2 dataset picks), picked/*.wav (the chosen dataset clips)
Pools: public human reference clip per sound (page_r9b/ref), VCTK cut-outs (ear-reviewed approved set, 40 per sound max, 2 per speaker), YouTube harvest r2 approved clips,
and, only for consonants with no clean candidate, the lengthened VCTK 'held' sounds. Selection tiers: 1 = expected phone heard and no vowel, 2 = no vowel, 3 = neither; then v6 score."""
import os, sys, json, glob, subprocess, collections, shutil
os.environ.update(OMP_NUM_THREADS="3", MKL_NUM_THREADS="3", HF_HOME=os.path.expanduser("~/kamal/phonics-model/hf-cache"), HF_HUB_OFFLINE="1")
import numpy as np, soundfile as sf, librosa, torch
torch.set_num_threads(3)
IN, OUT = (os.path.abspath(a) for a in sys.argv[1:3]); os.makedirs(f"{OUT}/picked", exist_ok=True)
PM = os.path.expanduser("~/kamal/phonics-model"); S10 = f"{PM}/round2/speaker_r10"
EXP = {"cons-m": "m", "cons-n": "n", "digraph-ng": "ŋ", "cons-l": "l", "cons-r": "ɹ r", "cons-f": "f", "cons-s": "s", "digraph-sh": "ʃ", "digraph-th-quiet": "θ", "cons-v": "v", "cons-z": "z",
       "digraph-zh": "ʒ", "digraph-th-voiced": "ð", "cons-y": "j", "cons-w": "w", "cons-h": "h", "extra-qu": "k kw", "stop-p": "p", "stop-b": "b", "stop-t": "t", "stop-d": "d",
       "stop-ck": "k", "stop-g": "ɡ g", "stop-j": "dʒ d ʒ", "digraph-ch": "tʃ t ʃ", "extra-x": "k s ks"}
V = set("aeiouɑɐəɛɪʊʌɔæɒʉøɜɯɤœɨ"); hasv = lambda p: any(c in V for c in p)
sids = [d["sid"] for d in json.load(open(f"{IN}/sounds.json"))]
# ---- candidates
cands = []   # dict: row, sid, path, kind, src, lic, dur
def add(sid, path, kind, src, lic): cands.append({"row": f"{kind}:{os.path.basename(path)}", "sid": sid, "path": path, "kind": kind, "src": src, "lic": lic})
for sid in sids:
    p = f"{PM}/round2/speaker_r9/page_r9b/ref/{sid}.wav"
    if os.path.exists(p): add(sid, p, "ref", "ref:" + sid, "public web reference clip, licence not stated, internal only")
cnt = collections.Counter(); per = collections.Counter()
for l in open(f"{PM}/round2/vctk_cuts/manifest_approved.jsonl"):
    x = json.loads(l); sid = x["sound"]
    if sid not in sids or cnt[sid] >= 40 or per[(sid, x["speaker"])] >= 2: continue
    cnt[sid] += 1; per[(sid, x["speaker"])] += 1
    add(sid, f"{PM}/round2/vctk_cuts/wavs_approved/{x['file']}", "vctk", "vctk:" + x["speaker"], "VCTK corpus cut-out, CC BY 4.0 (University of Edinburgh)")
for l in open(f"{PM}/harvest/r2/approved.jsonl"):
    x = json.loads(l); p = f"{PM}/harvest/r2/clips/{x['spk']}/{x['sid']}/{x['clip']}.wav"
    if x["sid"] in sids and os.path.exists(p):
        cc = x["tier"] == "cc"; add(x["sid"], p, "harvest", "harvest:" + x["spk"], ("YouTube clip, CC BY, video " + x["source"]) if cc else "YouTube clip, standard licence, internal research only (video " + x["source"] + ")")
# ---- scoring helpers
cache = {}
CACHE = f"{OUT}/score_cache.json"
if os.path.exists(CACHE): cache = json.load(open(CACHE))
from transformers import AutoModelForCTC
import huggingface_hub
M = "facebook/wav2vec2-lv-60-espeak-cv-ft"
vocab = json.load(open(huggingface_hub.hf_hub_download(M, "vocab.json"))); inv = {v: k for k, v in vocab.items()}; model = AutoModelForCTC.from_pretrained(M).eval()
def phones(p):
    y, sr = sf.read(p, dtype="float32"); y = y.mean(1) if y.ndim > 1 else y
    y = librosa.resample(y, orig_sr=sr, target_sr=16000) if sr != 16000 else y; y = np.concatenate([np.zeros(3200, "float32"), y, np.zeros(3200, "float32")]); y = (y - y.mean()) / (y.std() + 1e-7)
    with torch.no_grad(): ids = model(torch.from_numpy(y)[None]).logits[0].argmax(-1).tolist()
    out, prev = [], None
    for i in ids:
        if i != prev and inv[i] not in ("<pad>", "<s>", "</s>", "<unk>"): out.append(inv[i])
        prev = i
    return " ".join(out)
def v6score(rows):
    todo = [r for r in rows if "v6" not in cache.get(r["path"], {})]
    if todo:
        tmp = f"{OUT}/tmp_clips.jsonl"; open(tmp, "w").write("".join(json.dumps({"row": str(i), "sid": r["sid"], "path": r["path"]}) + "\n" for i, r in enumerate(todo)))
        subprocess.run([os.path.expanduser("~/kamal/sound-garden-listen/venv/bin/python"), "-I", f"{PM}/round2/speaker_r9/scripts/score6.py", tmp, f"{OUT}/tmp_s6.jsonl"], cwd=f"{PM}/round2/speaker_r9/scripts",
                       env={**os.environ, "OMP_NUM_THREADS": "3", "CUDA_VISIBLE_DEVICES": ""}, check=True, stdout=subprocess.DEVNULL)
        s6 = {json.loads(l)["row"]: json.loads(l) for l in open(f"{OUT}/tmp_s6.jsonl")}
        for i, r in enumerate(todo): cache.setdefault(r["path"], {}).update(v6=round(s6[str(i)]["v6_ver"], 3), v6_top1=s6[str(i)]["v6_top1"])
        json.dump(cache, open(CACHE, "w"))
    for r in rows: r.update(cache[r["path"]])
def phon(rows):   # phone recogniser; saved after every 20 clips so a stop loses little
    k = 0
    for r in rows:
        if "phones" not in cache[r["path"]]:
            cache[r["path"]]["phones"] = phones(r["path"]); k += 1
            if k % 20 == 0: json.dump(cache, open(CACHE, "w"))
        r["phones"] = cache[r["path"]]["phones"]
    json.dump(cache, open(CACHE, "w"))
def score(rows): v6score(rows); phon(rows)
TOPN = 6   # phone check only the best TOPN clips per sound by v6 (the phone model is the slow part)
def tier(r):
    e = EXP.get(r["sid"])
    if e is None: return 1                        # vowels and quick-vowel sounds: no added-vowel rule, v6 alone
    ph = r["phones"].split()
    if not hasv(r["phones"]) and any(t in ph for t in e.split()): return 1
    return 2 if not hasv(r["phones"]) else 3
# ---- model takes and rumi clips (notes only)
notes = {"model": {}, "rumi": {}}
mrows = [{"row": "m:" + s, "sid": s, "path": f"{IN}/model/{s}.wav"} for s in sids if os.path.exists(f"{IN}/model/{s}.wav")]
rj = json.load(open(f"{IN}/rumi.json")); rrows = [{"row": "r:" + c["id"], "sid": s, "path": f"{IN}/{c['file']}", "id": c["id"]} for s, L in rj.items() for c in L]
score(mrows); score(rrows)
for r in mrows: notes["model"][r["sid"]] = {"v6": r["v6"], "phones": r["phones"]}
for r in rrows: notes["rumi"][r["id"]] = {"v6": r["v6"], "phones": r["phones"]}
# ---- dataset pick
v6score(cands)
for sid in sids:
    phon(sorted([c for c in cands if c['sid'] == sid], key=lambda c: -c['v6'])[:TOPN] + [c for c in cands if c['sid'] == sid and c['kind'] == 'ref'])
def holds(sid, n=30):
    out = []
    for d in ("hold", "hold_pv2048", "hold_tile"):
        for l in open(f"{S10}/data/mix/{d}/clips.jsonl"):
            x = json.loads(l)
            if x["sid"] == sid and len(out) < n and os.path.exists(x["path"]): out.append({"row": f"held:{d}:{x['row']}", "sid": sid, "path": x["path"], "kind": "held", "src": "held:" + d, "lic": "VCTK cut-out lengthened by us (pitch-period loop or vocoder stretch), CC BY 4.0 (University of Edinburgh)"})
    return out
picks = {}
for sid in sids:
    pool = [c for c in cands if c["sid"] == sid and "phones" in c]
    if sid in EXP and not any(tier(c) == 1 for c in pool):
        h = holds(sid); v6score(h); h.sort(key=lambda c: -c['v6']); h = h[:TOPN]; phon(h); pool += h
    pool.sort(key=lambda c: (tier(c), -c["v6"])); chosen = []
    for c in pool:
        if len(chosen) == 2: break
        if chosen and c["src"] == chosen[0]["src"] and c["kind"] != "ref": continue   # second pick from another speaker where possible
        chosen.append(c)
    picks[sid] = []
    for i, c in enumerate(chosen):
        dst = f"{OUT}/picked/{sid}_{i + 1}.wav"; y, sr = sf.read(c["path"], dtype="float32"); y = y.mean(1) if y.ndim > 1 else y; sf.write(dst, y, sr, subtype="PCM_16")
        src = c["src"].split(":")[1] if c["kind"] == "harvest" else ""
        picks[sid].append({"file": f"{sid}_{i + 1}.wav", "kind": c["kind"], "licence": c["lic"], "v6": c["v6"], "phones": c["phones"], "tier": tier(c), "dur": round(len(y) / sr, 2), "pool": len(pool)})
json.dump({"notes": notes, "picks": picks}, open(f"{OUT}/picks.json", "w"), indent=1)
print("picked", sum(bool(v) for v in picks.values()), "of", len(sids), "; tier1:", sum(1 for v in picks.values() if v and v[0]["tier"] == 1))
