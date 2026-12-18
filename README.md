# Phonics lab

> **Research preview. Not for commercial use.** The speaker and listener models (weights at https://huggingface.co/oyekamal/phonics-models) were trained partly on non-commercial or unclear-licence data. Nobody has approved their sound by ear, and their scores are machine scores. Do not use them in a commercial product.
>
> **Try it:** https://orenda-project.github.io/tinkering-rnd/phonics-lab/
>
> **Licence of each part**
>
> | Part | Licence or status |
> |---|---|
> | Code, manifests in this repo | No licence file yet: all rights reserved until one is added. Read and cite the method; ask before reusing the code. |
> | Piper / VITS training code and the alba base checkpoint | Piper training code GPL-3.0; base checkpoint MIT (rhasspy/piper-checkpoints); its data is CC BY 4.0 (Alba corpus, Hi-Fi TTS) |
> | CSTR VCTK, LibriTTS-R, Hi-Fi TTS | CC BY 4.0 (attribution required) |
> | Common Phone, Common Voice Urdu, NNCES children | CC0 |
> | L2-ARCTIC | CC BY-NC (non-commercial) |
> | Hindi-speaker letter names | CC BY-NC-SA (non-commercial) |
> | Kaggle phoneme sound collection | GPL-3.0, origin unknown |
> | Early-literacy screening set | Licence doubtful |
> | ReadingCraft audio, teacher clips, YouTube harvest clips | Rights reserved or standard YouTube licence: used for private research training and comparison only. No such audio is in this repo or on the public site. |
> | Model weights (`oyekamal/phonics-models`) and the copies on the public site | Research preview. Because they saw the NC, GPL and rights-reserved sets above, treat them as non-commercial. A shippable model must be retrained on clean-tier data only. |
>
> The public build (`npm run build:public`) holds no ReadingCraft, YouTube, child or Rumi-library audio; its Compare tab uses only open-licence VCTK clips.

A static web app that runs the two phonics models in the browser with onnxruntime-web (wasm, no server, no network after load):

- **Speaker**: Piper-medium VITS, fixed-noise export. Play the stored take for each of the 47 sounds, or Generate it live from the stored seed and settings.
- **Listener**: X1 3 MB (T1c 57/9, i.e. 57% of correct clips accepted, 9% of wrong clips let through), a tiny v7-architecture ONNX, with 1 MB and 5 MB siblings in the full build (the public build ships the 3 MB one). Say a sound into the microphone and get correct / not sure / wrong, using the shipped per-sound thresholds.

This repo holds no model files or audio. Models are copied in by `scripts/fetch-models.sh` (gitignored).

## Related

- All links and scores: [Open phonics models](https://orenda-project.github.io/tinkering-rnd/phonics-models/)
- Models: [huggingface.co/oyekamal/phonics-models](https://huggingface.co/oyekamal/phonics-models)
- Training code: [phonics-model](https://github.com/Orenda-Project/phonics-model)
- Earlier tool that compared 13 TTS models: [phonics-studio](https://github.com/Orenda-Project/phonics-studio)
- Write-ups: [13 TTS models](https://orenda-project.github.io/tinkering-rnd/posts/phonics-voices-13-models/) · [our own tiny models](https://orenda-project.github.io/tinkering-rnd/posts/phonics-own-tiny-models/)

## Run locally

```bash
npm install
./scripts/fetch-models.sh        # copies models from the laptop into public/models/ (gitignored)
npm run serve                    # build + preview at http://127.0.0.1:5174  (localhost allows the microphone)
```

Current listener files are staged in gitignored `.tmp/x1-export/` (X1 onnx from `hf_upload/2026-12-18/listener/X1`, thresholds built from `round2/listener_v7/preds/calib_X1_*.json`); run `LISTENER_DIR=$PWD/.tmp/x1-export ./scripts/fetch-models.sh` with the speaker paths below. Swap a model: set `SPEAKER_ONNX`, `SPEAKER_CFG`, `TAKES_DIR`, `VOICE`, `LISTENER_DIR` or `LISTENER_PREFIX` and re-run `fetch-models.sh`. The app reads `public/models/manifest.json`. A new listener only needs the same input (`logmel` [1,1,64,98] + `sid`), the same two outputs, and its own `thresholds.json` and `sids.json`; if its feature code changes, update `src/features.ts`.

## Compare tab

A second tab ("Compare", also reachable at `#compare`) lines up, for each of the 47 sounds: the Rumi phonics audio library clip (labelled with its status; nothing in that library is approved), our speaker's stored take, and the best real recording from our own training data (up to 2 per sound). Kamal marks the model (good / not sure / wrong) and the best source (Rumi / Model / Dataset), adds a comment, and copies or downloads the review as text or JSON. Marks are kept in localStorage (`phonics_compare_v1`). Each clip shows machine notes computed offline: the phones a phone recogniser hears (an added vowel shows) and the v6 listener score. The Rumi ATTRIBUTION is shown at the foot of the tab.

```bash
./scripts/fetch-compare.sh       # builds public/models/compare/ (gitignored). Needs ffmpeg, the Rumi library (RUMI_DIR), ssh spark, fetch-models.sh run first
RESCORE=1 ./scripts/fetch-compare.sh   # re-pick the dataset clips on spark
python3 test/e2e_compare.py      # Playwright: tab loads, every clip answers 200 and decodes, marks persist, copy/download work, 360 px layout, no console errors
```

- `scripts/compare/rumi_map.py` maps the library's isolated-sound rows to our sound ids. `scripts/compare/spark_pick.py` runs on spark (CPU only, `nice 10`, 3 threads) and picks the dataset clips: pools are the public reference clip per sound, ear-reviewed VCTK cut-outs, approved YouTube harvest clips and (only for a consonant with no clean candidate) lengthened VCTK held sounds. Ranking: expected phone heard and no vowel, then v6 score. No person's name is stored or shown; each clip carries its licence line.
- Audio stays out of git: everything is under `public/models/compare/`. `fetch-models.sh` leaves that folder alone.

## Parity checks

```bash
LISTENER_EXPORT=<dir with the listener onnx, thresholds.json, sids.json, scorer.py, listener_v4_features.py> python3 test/make_fixtures.py   # Python reference for the listener (needs the phonics-model repo)
npm run build && python3 test/e2e.py   # Playwright: all 47 generates vs stored takes, listener parity, fake-mic run, screenshots in test/out/
```

- `src/rng.ts` is a bit-exact port of `numpy.random.default_rng(seed).standard_normal` (SeedSequence, PCG64, ziggurat), so the browser draws the same noise the bake used.
- `src/features.ts` ports `listener_v4_features.py` and the condition detector from `scorer.py`.
