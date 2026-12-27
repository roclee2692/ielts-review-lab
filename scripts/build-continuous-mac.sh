#!/bin/bash
# Reproducible build-only packaging + isolated smoke for the continuous release trial.
# Usage: build-continuous-mac.sh <output-dir> [--skip-smoke]
# Static signed resources come ONLY from the installed validated .app; all live
# code (web bundle, Swift binary) is rebuilt from this repo. No install, no GUI.
set -euo pipefail
cd "$(dirname "$0")/.."
REPO="$PWD"

OUT="${1:?usage: build-continuous-mac.sh <output-dir>}"
OUT="$(mkdir -p "$OUT" && cd "$OUT" && pwd)"
SKIP_SMOKE=0
[[ "${2:-}" == "--skip-smoke" ]] && SKIP_SMOKE=1

APP_NAME="IELTS Review Lab"
# 签名静态资源模板来源：默认当前用户的 ~/Applications，可用 IELTS_TEMPLATE_APP 覆盖（CI/其他机器）。
INSTALLED_APP="${IELTS_TEMPLATE_APP:-$HOME/Applications/$APP_NAME.app}"
INSTALLED_RES="$INSTALLED_APP/Contents/Resources"
JOB="$(mktemp -d "$OUT/M2-build.XXXXXX")"
APP="$JOB/$APP_NAME.app"
CONTENTS="$APP/Contents"
RES="$CONTENTS/Resources"
mkdir -p "$CONTENTS/MacOS" "$RES/web"
# Keep staging out of Spotlight.
touch "$JOB/.noindex" 2>/dev/null || true

echo "== [1/7] Backup originals to job backup/"
mkdir -p "$OUT/backup"
cp macos/Info.plist "$OUT/backup/Info.plist.orig"
cp macos/main.swift "$OUT/backup/main.swift.orig"
cp macos/Smoke.swift "$OUT/backup/Smoke.swift.orig"
cmp -s "$OUT/backup/Info.plist.orig" macos/Info.plist && echo "backup verified: Info.plist"

echo "== [2/7] Copy signed static resources from installed .app (build $(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$INSTALLED_APP/Contents/Info.plist"))"
# 模板来源必须是有效签名且完整存在的 .app，任何缺失/签名损坏都直接失败
codesign --verify --strict "$INSTALLED_APP" || { echo "FATAL: template app signature invalid: $INSTALLED_APP"; exit 7; }
for f in LICENSE Lab.icns 55.pdf 56.pdf 63.pdf papers.json seed.sqlite engine.js; do
  [[ -f "$INSTALLED_RES/$f" ]] || { echo "FATAL: template resource missing: $INSTALLED_RES/$f"; exit 7; }
  cp "$INSTALLED_RES/$f" "$RES/$f"
done
[[ -f "$INSTALLED_RES/web/65.mp3" && -f "$INSTALLED_RES/web/riverside.wav" ]] || { echo "FATAL: template web audio missing"; exit 7; }
cp "$INSTALLED_RES/web/65.mp3" "$RES/web/65.mp3"
cp "$INSTALLED_RES/web/riverside.wav" "$RES/web/riverside.wav"

echo "== [3/7] Stage Info.plist (repo 1.0.0 build 40)"
cp macos/Info.plist "$CONTENTS/Info.plist"
ver=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$CONTENTS/Info.plist")
short=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$CONTENTS/Info.plist")
[[ "$ver" == "40" && "$short" == "1.0.0" ]] || { /usr/libexec/PlistBuddy -c 'Set :CFBundleVersion 40' -c 'Set :CFBundleShortVersionString 1.0.0' "$CONTENTS/Info.plist"; }
echo "staged version: $short build $ver"

echo "== [4/7] Build fresh web bundle + manifest (vite)"
node scripts/mac-build.mjs "$RES/web"
[[ -f "$RES/web/index.html" && -f "$RES/web/build-info.json" ]] || { echo "FATAL: web build incomplete"; exit 3; }

echo "== [5/7] Compile Swift binary (main Bank JiufenReview TimerBar Smoke)"
swiftc -swift-version 5 -O -target "$(uname -m)-apple-macosx13.0" \
  -module-cache-path "$JOB/swift-cache" \
  macos/main.swift macos/Bank.swift macos/JiufenReview.swift macos/TimerBar.swift macos/Smoke.swift \
  -o "$CONTENTS/MacOS/IELTSReviewLab"

echo "== [6/7] Codesign ad-hoc + strict verify"
codesign --force --sign - "$APP"
codesign --verify --strict "$APP"
echo "codesign OK"

echo "== [7/7] Package manifest: SHA-256 of every packaged file + audio durations"
node - "$RES" "$JOB/package-manifest.json" <<'EOF'
const {createHash}=require('node:crypto'),{readdirSync,statSync,readFileSync,writeFileSync}=require('node:fs'),{join,relative}=require('node:path')
const [res,out]=process.argv.slice(2)
const walk=(d,acc=[])=>{for(const e of readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);e.isDirectory()?walk(p,acc):acc.push(p)};return acc}
const files={}
for(const p of walk(res)){const rel=relative(res,p).split('/').join('/');files[rel]=createHash('sha256').update(readFileSync(p)).digest('hex')}
const webInfo=JSON.parse(readFileSync(join(res,'web','build-info.json'),'utf8'))
const mismatches=[]
for(const [rel,h] of Object.entries(webInfo.files)){if(files['web/'+rel]!==h)mismatches.push(rel)}
if(mismatches.length){console.error('web manifest hash mismatch:',mismatches);process.exit(4)}
writeFileSync(out,JSON.stringify({webBundleDigest:webInfo.bundleDigest,webFileCount:Object.keys(webInfo.files).length,resources:files},null,2)+'\n')
console.log('web manifest verified:',Object.keys(webInfo.files).length,'files, bundleDigest',webInfo.bundleDigest)
EOF
{
  for a in "$RES/web/65.mp3" "$RES/web/riverside.wav"; do
    echo "--- $(basename "$a")"
    afinfo "$a" | grep -E "estimated duration|data format"
  done
} > "$JOB/audio-durations.txt"
cat "$JOB/audio-durations.txt"

if [[ "$SKIP_SMOKE" == 1 ]]; then echo "BUILD_ONLY OK: $APP"; echo "$JOB"; exit 0; fi

echo "== Smoke: --smoke-test --continuous-smoke in isolated temp home (no GUI, nonpersistent)"
ISOL_HOME="$JOB/isolated-home"
mkdir -p "$ISOL_HOME"
smoke_log="$JOB/continuous-smoke.log"
rc=0
/usr/bin/timeout 115 env -i HOME="$ISOL_HOME" CFFIXED_USER_HOME="$ISOL_HOME" \
  "$CONTENTS/MacOS/IELTSReviewLab" --smoke-test --continuous-smoke > "$smoke_log" 2>&1 || rc=$?
echo "continuous smoke exit=$rc"
tail -5 "$smoke_log"
[[ "$rc" -eq 0 ]] || { echo "FAIL: continuous smoke nonzero exit=$rc; log tail:"; tail -20 "$smoke_log"; exit 5; }
grep -q "fullExam smoke OK" "$smoke_log" || { echo "FAIL: continuous smoke did not report OK; log tail:"; tail -20 "$smoke_log"; exit 5; }

echo "== Smoke: ordinary --smoke-test (same isolated home, silent/accessory policy)"
smoke2_log="$JOB/plain-smoke.log"
rc2=0
/usr/bin/timeout 115 env -i HOME="$ISOL_HOME" CFFIXED_USER_HOME="$ISOL_HOME" \
  "$CONTENTS/MacOS/IELTSReviewLab" --smoke-test > "$smoke2_log" 2>&1 || rc2=$?
echo "plain smoke exit=$rc2"
tail -5 "$smoke2_log"
[[ "$rc2" -eq 0 ]] || { echo "FAIL: plain smoke nonzero exit=$rc2; log tail:"; tail -20 "$smoke2_log"; exit 6; }
grep -q "Smoke OK\|Native smoke" "$smoke2_log" || { echo "FAIL: plain smoke no OK marker; log tail:"; tail -20 "$smoke2_log"; exit 6; }

echo "ALL_OK app=$APP job=$JOB"
