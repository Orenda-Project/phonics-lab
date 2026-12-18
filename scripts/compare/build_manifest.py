"""Joins rumi.json (rumi_map.py), picks.json (spark_pick.py) and our speaker takes into public/models/compare/manifest.json.
usage: build_manifest.py COMPARE_DIR   (COMPARE_DIR holds rumi.json, picks.json, picked/, ATTRIBUTION.md; reads ../manifest.json for the model voice)"""
import json, os, sys
D = sys.argv[1]; root = os.path.dirname(D.rstrip("/")); sounds = [d["sid"] for d in json.load(open(os.path.join(os.path.dirname(__file__), "..", "..", "src", "sounds.json")))]
rumi = json.load(open(f"{D}/rumi.json")); pk = json.load(open(f"{D}/picks.json")); man = json.load(open(f"{root}/manifest.json"))
out = []
for sid in sounds:
    r = []
    for c in rumi.get(sid, []):
        n = pk["notes"]["rumi"].get(c["id"], {}); r.append({**{k: c[k] for k in ("id", "file", "label", "accent", "status", "synthetic", "licence", "credit")}, "v6": n.get("v6"), "phones": n.get("phones")})
    mn = pk["notes"]["model"].get(sid); mf = f"models/{man['speaker']['takes']}{sid}.wav"
    out.append({"sid": sid, "rumi": r, "model": {"file": mf, **mn} if mn and os.path.exists(f"{root}/{man['speaker']['takes']}{sid}.wav") else None,
                "dataset": [{"file": f"picked/{p['file']}", "kind": p["kind"], "licence": p["licence"], "tier": p["tier"], "dur": p["dur"], "v6": p["v6"], "phones": p["phones"]} for p in pk["picks"].get(sid, [])]})
json.dump({"speaker": os.environ.get("SPEAKER_LABEL", "Yg9_250, best clean takes"), "sounds": out}, open(f"{D}/manifest.json", "w"), indent=1)
print("rumi", sum(bool(e["rumi"]) for e in out), "rumi human", sum(any(not c["synthetic"] for c in e["rumi"]) for e in out), "model", sum(bool(e["model"]) for e in out), "dataset", sum(bool(e["dataset"]) for e in out))
print("none for rumi:", [e["sid"] for e in out if not e["rumi"]]); print("none for model:", [e["sid"] for e in out if not e["model"]]); print("none for dataset:", [e["sid"] for e in out if not e["dataset"]])
