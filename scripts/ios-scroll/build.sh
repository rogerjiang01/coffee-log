#!/bin/bash
# iOS 捲動測試的 App（Mac Catalyst）。只用 Command Line Tools，不需要 Xcode（2026-12-02）。
# 產物在 tmp-screenshots/ios-scroll/ScrollTest.app（已在 .gitignore），不進版本庫。run.mjs 每次會先跑這一支，原始碼沒變就跳過。
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd ../.. && pwd)"
APP="$ROOT/tmp-screenshots/ios-scroll/ScrollTest.app"
BIN="$APP/Contents/MacOS/ScrollTest"
if [[ -x "$BIN" && "$BIN" -nt ScrollTest.m && "$BIN" -nt build.sh ]]; then exit 0; fi

SDK="$(xcrun --sdk macosx --show-sdk-path)"
if [[ ! -d "$SDK/System/iOSSupport" ]]; then
  echo "macOS SDK 裡沒有 iOSSupport（Mac Catalyst 的 UIKit）：$SDK" >&2; exit 1
fi
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cat > "$APP/Contents/Info.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>local.coffee-log.ios-scroll</string>
  <key>CFBundleExecutable</key><string>ScrollTest</string>
  <key>CFBundleName</key><string>ScrollTest</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleShortVersionString</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>UIDeviceFamily</key><array><integer>2</integer></array>
  <key>LSUIElement</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>UIApplicationSceneManifest</key><dict><key>UIApplicationSupportsMultipleScenes</key><false/></dict>
</dict></plist>
P
IOS="$SDK/System/iOSSupport"
clang -fobjc-arc -fmodules -w -target arm64-apple-ios17.0-macabi -isysroot "$SDK" \
  -iframework "$IOS/System/Library/Frameworks" -F"$IOS/System/Library/Frameworks" -L"$IOS/usr/lib" \
  -framework UIKit -framework WebKit -framework Foundation -framework CoreGraphics -framework QuartzCore -framework IOKit \
  ScrollTest.m -o "$BIN"
codesign -f -s - "$APP" >/dev/null 2>&1
echo "建好了：$APP"
