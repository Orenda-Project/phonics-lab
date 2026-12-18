"""Builds listener parity fixtures: 16 kHz clips (from the stored takes + degraded copies) and the Python reference output of the v7 tiny scorer.
usage: [LISTENER_EXPORT=dir-with-onnx-thresholds-scorer] python3 test/make_fixtures.py [PHONICS_MODEL_REPO]  (outputs go to test/fixtures/, gitignored: they contain model audio)"""
import sys, os, json, numpy as np, soundfile as sf
from scipy.signal import resample_poly, butter, lfilter
PM = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/Documents/free_work/phonics-model")
EX = os.environ.get("LISTENER_EXPORT") or f"{PM}/round2/listener_v7/export"; sys.path.insert(0, EX); sys.dont_write_bytecode = True
from scorer import TinyListener; import listener_v4_features as F
here = os.path.dirname(os.path.abspath(__file__)); out = f"{here}/fixtures"; os.makedirs(out, exist_ok=True)
takes = f"{PM}/hf_upload/speaker_r10/best_takes_p228"
L = TinyListener(f"{EX}/listener_v7_tiny_3mb.onnx", f"{EX}/thresholds.json", "3mb", "0.1")
rng = np.random.default_rng(1)
cases = [("short-a", "short-a", "plain"), ("cons-m", "cons-m", "plain"), ("digraph-sh", "digraph-sh", "plain"), ("stop-t", "stop-d", "wrong_sound"), ("long-oo", "long-oo", "plain"),
         ("cons-s", "cons-s", "phone"), ("r-er", "r-er", "noisy"), ("oi-oy", "oi-oy", "quiet_long")]
ref = []
for i, (src, ask, kind) in enumerate(cases):
    y, sr = sf.read(f"{takes}/{src}.wav", dtype="float32"); y = resample_poly(y, 16000, sr).astype(np.float32)
    if kind == "phone": b, a = butter(4, [300 / 8000, 3400 / 8000], "band"); y = lfilter(b, a, y).astype(np.float32) + 0.01 * rng.standard_normal(len(y)).astype(np.float32)
    if kind == "noisy": y = y + 0.05 * rng.standard_normal(len(y)).astype(np.float32)
    if kind == "quiet_long": y = np.concatenate([np.zeros(9000, np.float32), 0.05 * y, np.zeros(7000, np.float32)])
    name = f"clip{i}_{src}_{kind}.wav"; sf.write(f"{out}/{name}", y, 16000, subtype="FLOAT")
    k = L.sids.index(ask); lm = F.prepare(y); lp, pc = L.s.run(None, {"logmel": lm[None, None], "sid": np.array([k], np.int64)})
    r = L.judge(y, ask); cf = L._cond_features(F.trim(y))
    ref.append({"file": name, "ask": ask, "logmel": lm.ravel().tolist(), "p_correct": float(pc[0]), "logprobs": lp[0][:47].tolist(), "condfeat": cf.tolist(), "verdict": r["verdict"], "condition": r["condition"], "top3": r["top3"], "threshold_correct": r["threshold_correct"]})
json.dump(ref, open(f"{out}/listener_ref.json", "w")); print([(r["file"], r["verdict"], round(r["p_correct"], 3)) for r in ref])
