# Phonics lab (internal)

A static web app that runs the two internal phonics models in the browser with onnxruntime-web (wasm, no server, no network after load):

- **Speaker**: Piper-medium VITS, fixed-noise export. Play the stored take for each of the 47 sounds, or Generate it live from the stored seed and settings.
- **Listener**: tiny v7 ONNX. Say a sound into the microphone and get correct / not sure / wrong, using the shipped per-sound thresholds.

The models are INTERNAL (research-tier training data). This repo is private and holds no model files or audio. Do not deploy it anywhere public.

## Run locally

```bash
npm install
./scripts/fetch-models.sh        # copies models from the laptop into public/models/ (gitignored)
npm run serve                    # build + preview at http://127.0.0.1:5174  (localhost allows the microphone)
```

Swap a model: set `SPEAKER_ONNX`, `SPEAKER_CFG`, `TAKES_DIR`, `VOICE`, `LISTENER_DIR` or `LISTENER_PREFIX` and re-run `fetch-models.sh`. The app reads `public/models/manifest.json`. A new listener only needs the same input (`logmel` [1,1,64,98] + `sid`), the same two outputs, and its own `thresholds.json` and `sids.json`; if its feature code changes, update `src/features.ts`.

## Parity checks

```bash
python3 test/make_fixtures.py     # Python reference for the listener (needs the phonics-model repo)
npm run build && python3 test/e2e.py   # Playwright: all 47 generates vs stored takes, listener parity, fake-mic run, screenshots in test/out/
```

- `src/rng.ts` is a bit-exact port of `numpy.random.default_rng(seed).standard_normal` (SeedSequence, PCG64, ziggurat), so the browser draws the same noise the bake used.
- `src/features.ts` ports `listener_v4_features.py` and the condition detector from `scorer.py`.
