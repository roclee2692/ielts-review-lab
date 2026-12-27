#!/usr/bin/env python3
"""Reproducible IELTS practice-listening renderer (Kokoro ONNX v1.0, Apache-2.0).

Fully local: no network, no API keys, no telemetry. Synthesizes the 9 release
assets (4 short parts, 4 full-exam parts, 1 device-check clip) plus the two
manifest modules, matching the shipped clip durations and cue shapes.

Usage:
  python3 render.py --weights DIR --inputs parts.json --out delivery/ [--threads 2]

  --weights  directory containing kokoro-v1.0.int8.onnx and voices-v1.0.bin
             (sha256 in AUDIO-PROVENANCE.md)
  --inputs   parts.json produced by dump_inputs.mjs from the project sources
  --out      delivery root; renders into <out>/public/ielts-exam and
             <out>/src/features/ielts/fullExam

Requires: kokoro-onnx==0.7.0, numpy, ffmpeg/ffprobe on PATH.
Compute is capped at 2 worker processes x N threads by default.
"""
import argparse
import datetime
import json
import os

parser = argparse.ArgumentParser()
parser.add_argument("--weights", required=True)
parser.add_argument("--inputs", required=True)
parser.add_argument("--out", required=True)
parser.add_argument("--threads", type=int, default=2)
args = parser.parse_args()

os.environ.setdefault("OMP_NUM_THREADS", str(args.threads))
os.environ.setdefault("MKL_NUM_THREADS", str(args.threads))

import subprocess
from concurrent.futures import ProcessPoolExecutor

WEIGHTS = os.path.abspath(args.weights)
WORK = os.path.abspath("_render-work")
DELIVERY = os.path.abspath(args.out)
SR = 24000
BITRATE = "64k"

# Kokoro v1.0 has US/GB English voices but no Australian (au_*) voice set. AU lines
# therefore use available US voices (Applicant -> af_nova, Liam -> am_liam, fallback
# af_nova); AUDIO-PROVENANCE.md records this substitution.
VOICE_BY_ROLE = {"Announcer": "bm_daniel", "Applicant": "af_nova", "Liam": "am_liam"}
VOICE_BY_ACCENT = {"GB": "bm_george", "US": "af_bella", "AU": "af_nova"}
LANG_BY_VOICE_PREFIX = {"bm": "en-gb", "bf": "en-gb", "af": "en-us", "am": "en-us"}
DEVICE_CHECK_TEXT = ("This is a sound check. If you can hear this voice clearly, "
                     "adjust the volume to a comfortable level, then confirm.")

# Targets = durations measured (ffprobe) on the currently shipped original samples.
SHORT_TARGETS = {1: 133.956281, 2: 102.570930, 3: 104.870612, 4: 132.439909}
FULL_TARGETS = {1: 379.869977, 2: 404.423628, 3: 445.490930, 4: 415.891247}
LEAD_IN = 2.0
PAUSE_SAME = 0.7
PAUSE_TURN = 0.9

_kokoro = None


def kokoro():
    global _kokoro
    if _kokoro is None:
        from kokoro_onnx import Kokoro
        _kokoro = Kokoro(os.path.join(WEIGHTS, "kokoro-v1.0.int8.onnx"),
                         os.path.join(WEIGHTS, "voices-v1.0.bin"))
    return _kokoro


def voice_for(line):
    return VOICE_BY_ROLE.get(line["role"]) or VOICE_BY_ACCENT.get(line["accent"]) or "bm_george"


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"cmd failed: {' '.join(cmd)}\n{r.stderr[-2000:]}")


def ffprobe_dur(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "csv=p=0", path], capture_output=True, text=True)
    return float(r.stdout.strip())


# ---------- worker pool ----------

W_TEXT = {}


def init_worker(lines_by_key):
    global W_TEXT
    W_TEXT = lines_by_key
    kokoro()


def synth_line(args_):
    key, idx, speed, out_wav = args_
    line = W_TEXT[key][idx]
    voice = voice_for(line)
    lang = next((v for k, v in LANG_BY_VOICE_PREFIX.items() if voice.startswith(k)), "en-us")
    samples, sr = kokoro().create(line["text"], voice=voice, speed=speed, lang=lang)
    import numpy as np
    import wave
    data = np.asarray(samples, dtype="float32")
    peak = float(np.max(np.abs(data))) if data.size else 0.0
    if peak > 0.99:
        data = data * (0.97 / peak)
    pcm = (np.clip(data, -1.0, 1.0) * 32767).astype("<i2").tobytes()
    with wave.open(out_wav, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(int(sr))
        w.writeframes(pcm)
    return idx, ffprobe_dur(out_wav)


# ---------- layout ----------

def layout(part, target):
    """Return segment list with fixed silences and the speech budget."""
    lines = part["lines"]
    segs = []
    t = LEAD_IN
    n = len(lines)
    sil_total = LEAD_IN
    for i, line in enumerate(lines):
        segs.append({"kind": "line", "idx": i, "start": t})
        # duration filled after synthesis
        pause = next((p for p in part["pauses"] if p["afterLine"] == i), None)
        if pause:
            t += pause["sec"]
            sil_total += pause["sec"]
            segs.append({"kind": "silence", "sec": pause["sec"], "start": t - pause["sec"]})
        if i < n - 1:
            gap = PAUSE_SAME if lines[i + 1]["role"] == line["role"] else PAUSE_TURN
            t += gap
            sil_total += gap
            segs.append({"kind": "silence", "sec": gap, "start": t - gap})
    return segs, sil_total


def norm(s):
    import re
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def match_cue(cue, lines):
    import re
    raw = (cue.get("quote") or "").strip()
    if not raw:
        return None
    frags = [norm(f) for f in re.split(r"\s*\.\.\.?\s*|\s*…\s*", raw)]
    frags = [f for f in frags if len(f) >= 6]
    words = norm(raw).split()
    for k in (8, 6):
        if len(words) > k:
            frags.append(" ".join(words[:k]))
    for frag in frags:
        for i, line in enumerate(lines):
            if frag in norm(line["text"]):
                return i
    return None


def build_part(part, targets, group, pool):
    key = f"{group}-{part['part']}"
    target = targets[part["part"]]
    lines = part["lines"]
    segs, sil_total = layout(part, target)
    speech_target = target - sil_total
    line_idx = [s["idx"] for s in segs if s["kind"] == "line"]

    durations = {}
    speed = 1.0
    atempo = 1.0
    attempt = 0
    for attempt in range(4):
        speed = max(0.75, min(1.25, speed))
        jobs = [(key, i, speed, os.path.join(WORK, f"seg_{key}_{i:03d}_a{attempt}.wav")) for i in line_idx]
        for idx, dur in pool.map(synth_line, jobs):
            durations[idx] = dur
        natural = sum(durations.values())
        residual = natural / speech_target  # >1 too long -> raise speed
        if 0.97 <= residual <= 1.03:
            atempo = 1.0
            break
        new_speed = speed * residual
        if attempt < 3 and 0.76 <= new_speed <= 1.25:
            speed = max(0.75, min(1.25, new_speed))
            continue
        atempo = min(1.2, max(0.85, residual))
        break

    # finalize lines: apply atempo residual, compute final durations
    final_dur = {}
    for i in line_idx:
        src = os.path.join(WORK, f"seg_{key}_{i:03d}_a{attempt}.wav")
        dst = os.path.join(WORK, f"seg_{key}_{i:03d}.wav")
        if abs(atempo - 1.0) < 0.01:
            run(["cp", src, dst])
        else:
            run(["ffmpeg", "-y", "-v", "error", "-i", src, "-filter:a", f"atempo={atempo:.4f}",
                 "-ar", str(SR), "-ac", "1", dst])
        final_dur[i] = ffprobe_dur(dst)
        os.remove(src)

    # assign timeline
    t = 0.0
    timeline = []
    for s in segs:
        if s["kind"] == "line":
            d = final_dur[s["idx"]]
            timeline.append({"kind": "line", "idx": s["idx"], "start": round(t, 3), "end": round(t + d, 3)})
            t += d
        else:
            timeline.append({"kind": "silence", "start": round(t, 3), "end": round(t + s["sec"], 3), "sec": s["sec"]})
            t += s["sec"]

    # concat list
    list_file = os.path.join(WORK, f"{key}_list.txt")
    with open(list_file, "w") as f:
        for s in timeline:
            if s["kind"] == "line":
                f.write(f"file '{WORK}/seg_{key}_{s['idx']:03d}.wav'\n")
            else:
                f.write(f"file '{WORK}/sil_{s['sec']}.wav'\n")

    out_dir = os.path.join(DELIVERY, "public", "ielts-exam") + ("/full" if group == "full" else "")
    os.makedirs(out_dir, exist_ok=True)
    out_file = os.path.join(out_dir, f"part{part['part']}.m4a")
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", list_file,
         "-c:a", "aac", "-b:a", BITRATE, "-ar", str(SR), "-ac", "1", "-movflags", "+faststart", out_file])
    dur = ffprobe_dur(out_file)

    cues = []
    slot = dur / len(part["questionNumbers"])
    for qi, qn in enumerate(part["questionNumbers"]):
        cue = next((c for c in part["cueTimestamps"] if c["q"] == qn), None)
        hit = match_cue(cue, lines) if cue else None
        if hit is not None:
            seg = next(s for s in timeline if s["kind"] == "line" and s["idx"] == hit)
            cues.append({"q": qn, "startSec": seg["start"], "endSec": seg["end"], "line": hit})
        else:
            start = round(slot * qi + slot * 0.15, 2)
            cues.append({"q": qn, "startSec": start, "endSec": round(min(start + slot * 0.7, dur), 2), "line": -1})

    words = sum(len(l["text"].split()) for l in lines)
    speech = sum(s["end"] - s["start"] for s in timeline if s["kind"] == "line")
    print(f"[render] {key}: target {target:.2f}s got {dur:.2f}s, speed={speed:.3f} atempo={atempo:.3f}, "
          f"cues matched {sum(1 for c in cues if c['line'] >= 0)}/{len(cues)}, ~{round(words / speech * 60)} wpm", flush=True)
    return {"part": part["part"], "file": ("full/" if group == "full" else "") + f"part{part['part']}.m4a",
            "durationSec": round(dur, 2), "lines": len(lines), "cues": cues}


def make_silences(secs):
    os.makedirs(WORK, exist_ok=True)
    for sec in sorted(set(secs)):
        p = os.path.join(WORK, f"sil_{sec}.wav")
        if not os.path.exists(p):
            run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi",
                 "-i", f"anullsrc=r={SR}:cl=mono", "-t", str(sec), "-c:a", "pcm_s16le", p])


def write_wav(path, samples, sr):
    import numpy as np
    import wave
    data = np.asarray(samples, dtype="float32")
    peak = float(np.max(np.abs(data))) if data.size else 0.0
    if peak > 0.99:
        data = data * (0.97 / peak)
    pcm = (np.clip(data, -1.0, 1.0) * 32767).astype("<i2").tobytes()
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(int(sr))
        w.writeframes(pcm)


def build_device_check():
    out_file = os.path.join(DELIVERY, "public", "ielts-exam", "device-check.m4a")
    speech = os.path.join(WORK, "device.wav")
    samples, sr = kokoro().create(DEVICE_CHECK_TEXT, voice="bf_emma", speed=1.0, lang="en-gb")
    write_wav(speech, samples, sr)
    d = ffprobe_dur(speech)
    # pad 1s lead-in and tail out to exactly 8.0s
    pad = max(0.0, 8.0 - d - 1.0)
    run(["ffmpeg", "-y", "-v", "error", "-i", speech, "-af",
         f"adelay=1000|1000,apad=pad_dur={pad:.3f}", "-t", "8.0",
         "-c:a", "aac", "-b:a", BITRATE, "-ar", str(SR), "-ac", "1", "-movflags", "+faststart", out_file])
    print(f"[render] device-check: speech {d:.2f}s -> {ffprobe_dur(out_file):.2f}s", flush=True)
    return {"file": "device-check.m4a", "durationSec": round(ffprobe_dur(out_file))}


def main():
    with open(args.inputs) as f:
        parts = json.load(f)
    lines_by_key = {}
    for group in ("short", "full"):
        for p in parts[group]:
            lines_by_key[f"{group}-{p['part']}"] = p["lines"]
    make_silences([LEAD_IN, PAUSE_SAME, PAUSE_TURN] +
                  [pause["sec"] for g in ("short", "full") for part in parts[g] for pause in part["pauses"]])

    all_parts = [(p, SHORT_TARGETS, "short") for p in parts["short"]] + \
                [(p, FULL_TARGETS, "full") for p in parts["full"]]

    results = {"short": [], "full": []}
    with ProcessPoolExecutor(max_workers=2, initializer=init_worker, initargs=(lines_by_key,)) as pool:
        # sequential per part for clean logging; pool parallelizes line synthesis (2 procs max)
        for p, targets, group in all_parts:
            results[group].append(build_part(p, targets, group, pool))

    device = build_device_check()

    results["short"].sort(key=lambda r: r["part"])
    results["full"].sort(key=lambda r: r["part"])
    with open(os.path.join(WORK, "manifest-data.json"), "w") as f:
        json.dump({"deviceCheck": device, **results}, f, indent=1)

    for group, src, export in (("short", "src/features/ielts/cambridge/c14t1Sample.js", "LISTENING_AUDIO_MANIFEST"),
                               ("full", "src/features/ielts/fullExam/longListening.js", "LONG_AUDIO_MANIFEST")):
        total = sum(r["durationSec"] for r in results[group])
        manifest = {
            "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "source": src,
            "isSyntheticSample": True,
            "reviewSeconds": 120,
            "parts": results[group],
        }
        if group == "short":
            manifest["deviceCheck"] = device
        out_dir = os.path.join(DELIVERY, "src", "features", "ielts", "fullExam")
        os.makedirs(out_dir, exist_ok=True)
        out = os.path.join(out_dir, "audioManifest.js" if group == "short" else "longAudioManifest.js")
        with open(out, "w") as f:
            f.write("// 由本地 Kokoro ONNX v1.0（Apache-2.0，完全离线合成）生成的原创样板音频清单，请勿手改。\n")
            f.write("// 刷新后断点续播与题目高亮都依赖这里的真实时间轴。\n")
            f.write(f"export const {export} = {json.dumps(manifest, indent=2)}\n")
        print(f"[manifest] {out}: {total:.2f}s total ({total/60:.2f} min)", flush=True)


if __name__ == "__main__":
    main()
