#!/usr/bin/env bash
# Builds the Compare tab set in public/models/compare/ (gitignored; INTERNAL audio, never commit or deploy it).
#   1. Rumi phonics audio library clips (isolated sounds) -> wav + rumi.json
#   2. our speaker takes (already in public/models/speaker/takes, run fetch-models.sh first)
#   3. on spark (CPU only, nice 10, 3 threads): score real recordings with the v6 listener and the phone recogniser, pick the best 2 per sound
#   4. copy the picked clips + notes back, write manifest.json
# RESCORE=1 re-runs step 3 even if spark already holds picks. Needs: ffmpeg, ssh spark, the models fetched.
set -euo pipefail
cd "$(dirname "$0")/.."
RUMI_DIR="${RUMI_DIR:-$HOME/Downloads/rumi-phonics-audio-library-v0.1.0}"
SPARK="${SPARK:-spark}"; SW='~/kamal/phonics-lab-compare'
D=public/models/compare; [ -f public/models/manifest.json ] || { echo "run scripts/fetch-models.sh first"; exit 1; }
mkdir -p "$D" .tmp/compare-in/model
python3 scripts/compare/rumi_map.py "$RUMI_DIR" "$D"
cp "$RUMI_DIR/ATTRIBUTION.md" "$D/ATTRIBUTION.md"
cp src/sounds.json .tmp/compare-in/sounds.json; cp public/models/speaker/takes/*.wav .tmp/compare-in/model/
cp "$D/rumi.json" .tmp/compare-in/; rm -rf .tmp/compare-in/rumi; cp -r "$D/rumi" .tmp/compare-in/rumi
ssh "$SPARK" "mkdir -p $SW/in"; rsync -a --delete .tmp/compare-in/ "$SPARK:kamal/phonics-lab-compare/in/"; scp -q scripts/compare/spark_pick.py "$SPARK:kamal/phonics-lab-compare/"
if [ -n "${RESCORE:-}" ] || ! ssh "$SPARK" "test -f $SW/out/picks.json"; then
  ssh "$SPARK" "cd $SW && nice -n 10 ~/kamal/phonics-model/.venv-a/bin/python spark_pick.py in out" | tail -3
fi
rm -rf "$D/picked"; rsync -a "$SPARK:kamal/phonics-lab-compare/out/picked" "$SPARK:kamal/phonics-lab-compare/out/picks.json" "$D/"
python3 scripts/compare/build_manifest.py "$D"
du -sh "$D"; git check-ignore -q "$D/manifest.json" && echo "ignored by git: ok"
