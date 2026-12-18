"""Rumi phonics audio library -> Compare tab input.
usage: rumi_map.py LIBRARY_DIR OUT_DIR   (writes OUT_DIR/rumi/<id>.wav and OUT_DIR/rumi.json, keyed by our sid)
Only isolated-sound rows that have an audio file (sound + digraph kinds). Nothing in the library is approved; the status is passed through as is."""
import json, os, subprocess, sys
lib, out = sys.argv[1:3]
# library label -> our sid
MAP = {"a": "short-a", "b": "stop-b", "c": "stop-ck", "k": "stop-ck", "d": "stop-d", "e": "short-e", "f": "cons-f", "g": "stop-g", "h": "cons-h", "i": "short-i",
       "j": "stop-j", "l": "cons-l", "m": "cons-m", "n": "cons-n", "o": "short-o", "p": "stop-p", "q": "extra-qu", "qu": "extra-qu", "r": "cons-r", "s": "cons-s",
       "t": "stop-t", "u": "short-u", "v": "cons-v", "w": "cons-w", "x": "extra-x", "y": "cons-y", "z": "cons-z", "ch": "digraph-ch", "sh": "digraph-sh"}
m = json.load(open(f"{lib}/manifest.json")); os.makedirs(f"{out}/rumi", exist_ok=True); res = {}
for c in m["clips"]:
    if c["kind"] not in ("sound", "digraph") or not c.get("file") or c["text"] not in MAP: continue
    sid = MAP[c["text"]]; dst = f"{out}/rumi/{c['id']}.wav"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", f"{lib}/{c['file']}", "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", dst], check=True)
    syn = c["status"] == "reference_only"
    res.setdefault(sid, []).append({"id": c["id"], "file": f"rumi/{c['id']}.wav", "label": c["text"], "accent": c["accent"], "status": c["status"], "synthetic": syn,
        "licence": c["licence"].split(" (")[0], "credit": c["attribution"], "share_alike": bool(c.get("share_alike")),
        "accent_fit": c.get("accent_fit"), "reasons": c.get("reasons")})
RANK = {"screened_unlistened": 0, "listen_first": 1, "reference_only": 9}   # lower-risk human clips first, synthetic last
for L in res.values(): L.sort(key=lambda x: (x["synthetic"], RANK.get(x["status"], 5), x["accent"] != "en-us", x["id"]))
json.dump(res, open(f"{out}/rumi.json", "w"), indent=1); print("rumi sids:", len(res), "clips:", sum(map(len, res.values())), "human sids:", sum(any(not x["synthetic"] for x in L) for L in res.values()))
