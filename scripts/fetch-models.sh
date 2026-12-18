#!/usr/bin/env bash
# Copies the INTERNAL phonics models from the laptop into public/models/ (gitignored). Never commit anything from there.
# Swap a model: change the paths below (or set SPEAKER_ONNX / LISTENER_DIR) and re-run; public/models/manifest.json is what the app reads.
set -euo pipefail
cd "$(dirname "$0")/.."
PM="${PM:-$HOME/Documents/free_work/phonics-model}"
SPEAKER_DIR="${SPEAKER_DIR:-$PM/hf_upload/speaker_r10}"
SPEAKER_ONNX="${SPEAKER_ONNX:-$SPEAKER_DIR/exports/R_5000_fixnoise.onnx}"
SPEAKER_CFG="${SPEAKER_CFG:-$SPEAKER_DIR/exports/R_5000.onnx.json}"
TAKES_DIR="${TAKES_DIR:-$SPEAKER_DIR/best_takes_p228}"
VOICE="${VOICE:-vctk_p228}"
LISTENER_DIR="${LISTENER_DIR:-$PM/round2/listener_v7/export}"
LISTENER_PREFIX="${LISTENER_PREFIX:-listener_v7_tiny}"
D=public/models
# keep public/models/compare/ (built by scripts/fetch-compare.sh); replace the rest
mkdir -p "$D"; find "$D" -mindepth 1 -maxdepth 1 ! -name compare -exec rm -rf {} +
mkdir -p "$D/speaker/takes" "$D/listener"
cp "$SPEAKER_ONNX" "$D/speaker/speaker.onnx"
cp "$TAKES_DIR/best.json" "$D/speaker/best.json"
cp "$TAKES_DIR"/*.wav "$D/speaker/takes/"
for f in "$LISTENER_DIR"/${LISTENER_PREFIX}_*mb.onnx; do cp "$f" "$D/listener/$(basename "$f")"; done
cp "$LISTENER_DIR/thresholds.json" "$LISTENER_DIR/sids.json" "$D/listener/"
python3 - "$SPEAKER_CFG" "$VOICE" "$D" "$LISTENER_PREFIX" <<'PY'
import json, sys, os, re
cfg, voice, d, prefix = sys.argv[1:5]
c = json.load(open(cfg))
sizes = sorted(re.findall(r"_(\d+mb)\.onnx$", f)[0] for f in os.listdir(d + "/listener") if f.endswith(".onnx"))
m = {"speaker": {"file": "speaker/speaker.onnx", "sampleRate": c["audio"]["sample_rate"], "speakerId": c["speaker_id_map"][voice], "voice": voice,
                 "takes": "speaker/takes/", "best": "speaker/best.json", "noiseZ": [1, 192, 2400], "noiseDp": [1, 2, 400]},
     "listener": {"files": {s: f"listener/{prefix}_{s}.onnx" for s in sizes}, "default": "3mb" if "3mb" in sizes else sizes[0],
                  "thresholds": "listener/thresholds.json", "sids": "listener/sids.json"}}
json.dump(m, open(d + "/manifest.json", "w"), indent=1)
print("manifest written:", m["speaker"]["file"], list(m["listener"]["files"]))
PY
du -sh "$D"
