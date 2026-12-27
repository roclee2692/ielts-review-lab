# Listening Audio Provenance & Reproduction

All 9 practice-listening clips in this release are **original synthesized speech**,
generated entirely on-device. No Apple `say` output, no recorded human audio, and no
third-party audio was used. Nothing left the machine during generation.

## Model

| Item | Value |
|---|---|
| TTS engine | [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) 0.7.0 (PyPI, Apache-2.0) |
| Model | `kokoro-v1.0.int8.onnx` from official release tag `model-files-v1.0` (thewh1teagle/kokoro-onnx) |
| Voices | `voices-v1.0.bin` from the same official release (54 voice sets total; 28 English US/GB sets) |
| Voice model | Kokoro-82M (Apache-2.0), voice list per hexgrad/Kokoro-82M VOICES.md |

### Weight verification

Byte sizes match the official GitHub release assets exactly (verified against the
GitHub API release record). GitHub publishes no SHA-256 digests for these assets
(`digest: null` in the API response), so the hashes below are computed locally over
the verified downloads and recorded here as provenance fingerprints.

| File | Size (bytes, = official) | SHA-256 |
|---|---|---|
| `kokoro-v1.0.int8.onnx` | 92,361,271 | `6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb` |
| `voices-v1.0.bin` | 28,214,398 | `bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d` |

Voice IDs used (all verified present in `voices-v1.0.bin`):
`bm_daniel`, `af_nova`, `am_liam`, `bm_george`, `af_bella`, `bf_emma`.

## Voice mapping and accent limits

`render.py` maps transcript roles/accents to voice IDs as follows (role mapping takes
precedence over accent fallback):

| Transcript speaker / accent | Voice ID | Language | Notes |
|---|---|---|---|
| Announcer (GB) | `bm_daniel` | en-gb | role |
| Applicant (AU) | `af_nova` | en-us | role; US voice substitute |
| Liam (AU) | `am_liam` | en-us | role; US voice substitute |
| Coordinator / Reserve Guide / Tutor / Lecturer (GB) | `bm_george` | en-gb | accent fallback, shared voice |
| Maya (US) | `af_bella` | en-us | accent fallback |
| Device check | `bf_emma` | en-gb | fixed |

Kokoro v1.0's `voices-v1.0.bin` contains 20 US (`af_*`/`am_*`) and 8 GB (`bf_*`/`bm_*`)
English voice sets, but no Australian (`au_*`) voice set. The transcript's `AU` labels are
therefore not rendered with an Australian accent: those lines use the available US voices
listed above. All 9 clips use six voice IDs in total (`bm_daniel`, `af_nova`, `am_liam`,
`bm_george`, `af_bella`, `bf_emma`).

## Assets

| File | Content |
|---|---|
| `public/ielts-exam/part1-4.m4a` | Short sample listening, parts 1–4 (469.42 s total in this release) |
| `public/ielts-exam/full/part1-4.m4a` | Full-exam listening, parts 1–4 (1642.18 s total in this release) |
| `public/ielts-exam/device-check.m4a` | 8 s sound-check clip |
| `src/features/ielts/fullExam/audioManifest.js` | Short manifest: real clip timelines + question cues |
| `src/features/ielts/fullExam/longAudioManifest.js` | Full-exam manifest: real clip timelines + question cues |

Each part is AAC mono 24 kHz @ 64 kbps. Durations are matched to the previously
shipped clips by a speech-rate fitting loop (Kokoro speed 0.75–1.25, then atempo
residual 0.85–1.2). The loop allows a ±3% residual at each speed round and clamps
atempo to 0.85–1.2, so final durations can differ slightly from the targets; every
manifest `durationSec` is computed from the final encoded clip and cue timestamps are
the truthful rendered line timeline.

## Reproduction

```bash
cd scripts/generate-listening-audio
python3 -m venv .venv && . .venv/bin/activate
pip install kokoro-onnx==0.7.0 numpy

node dump_inputs.mjs <repo-root> parts.json
python3 render.py --weights <weights-dir> --inputs parts.json --out <delivery-root>
```

- `dump_inputs.mjs` reads the repo sources read-only and dumps transcripts,
  pauses, cue timestamps and question numbers to `parts.json`.
- `render.py` synthesizes every line locally with Kokoro, fits the clip to the
  target duration, concatenates with the scripted pauses, encodes with ffmpeg,
  and writes both manifest modules. Intermediate WAVs, concat lists and
  `manifest-data.json` go to `_render-work/` in the current working directory.
- Requires `ffmpeg`/`ffprobe` on PATH. Compute stays capped at 2 worker
  processes × 2 ONNX threads.
- Output is deterministic per Kokoro version/weights; regenerate manifests
  whenever clips are re-rendered so timestamps stay truthful.
