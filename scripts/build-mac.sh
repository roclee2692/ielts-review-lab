#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p _artifact_reviews
out=$(mktemp -d "$PWD/_artifact_reviews/mac.XXXXXX")
app="$out/IELTS Review Lab.app"
contents="$app/Contents"
mkdir -p "$contents"/{MacOS,Resources}
cp macos/Info.plist "$contents/"
if [[ -f "${MEDIA_DIR:-$out}/Lab.icns" ]]; then cp "${MEDIA_DIR:-$out}/Lab.icns" "$contents/Resources/Lab.icns"; else
mkdir "$out/Lab.iconset"
swift -module-cache-path "$PWD/_artifact_reviews/swift-cache" macos/icon.swift "$out/Lab.iconset"
iconutil -c icns "$out/Lab.iconset" -o "$contents/Resources/Lab.icns"
fi
cp LICENSE "$contents/Resources/"
node scripts/mac-build.mjs "$contents/Resources/web"
media="${MEDIA_DIR:-$out}"
if [[ ! -f "$media/audio.json" ]]; then python3 macos/audio.py "$media"; fi
node scripts/mac-engine.mjs "$contents/Resources" "$media"
cp "${PAPER_DIR:?local official sample folder}"/{55.pdf,56.pdf,63.pdf,papers.json} "$contents/Resources/"
cp "$PAPER_DIR/65.mp3" "$contents/Resources/web/"
swiftc -swift-version 5 -O -target "$(uname -m)-apple-macosx13.0" -module-cache-path "$PWD/_artifact_reviews/swift-cache" macos/main.swift macos/Bank.swift macos/JiufenReview.swift macos/TimerBar.swift macos/Smoke.swift -o "$contents/MacOS/IELTSReviewLab"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
if [[ "${BUILD_ONLY:-0}" == 1 ]]; then echo "$out"; exit; fi
"$contents/MacOS/IELTSReviewLab" --smoke-test
ditto -c -k --keepParent "$app" "$out/IELTS-Review-Lab-Mac.zip"
# Only upgrade an existing user installation after the smoke test and packaging.
if [[ -z "${CI:-}" && "${AUTO_INSTALL:-1}" == 1 && -d ../../../.agent-trash ]]; then
  python3 scripts/install_mac.py "$app"
fi
echo "$out"
