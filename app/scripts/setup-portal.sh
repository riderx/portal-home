#!/usr/bin/env bash
# First-time USB setup of Portal Home on a Meta Portal / Portal Mini / Portal+ (Android 9).
#
#   ./scripts/setup-portal.sh --hub https://hub.example.com --token DEVICE_TOKEN [--apk path.apk] [--serial SERIAL]
#   ./scripts/setup-portal.sh --undo            # give the home screen back to Meta's launcher
#
# Requirements: adb on PATH, the Portal connected over USB with ADB enabled
# (Portal Settings → Debug → enable ADB; accept the RSA prompt on the screen).
set -euo pipefail

PKG=app.portalhome
ACT="$PKG/.MainActivity"
HUB=""
TOKEN=""
APK=""
SERIAL=""
UNDO=0
DISABLE_META=1
here="$(cd "$(dirname "$0")/.." && pwd)"

while [ $# -gt 0 ]; do
  case "$1" in
    --hub) HUB="$2"; shift 2 ;;
    --token) TOKEN="$2"; shift 2 ;;
    --apk) APK="$2"; shift 2 ;;
    --serial) SERIAL="$2"; shift 2 ;;
    --keep-meta) DISABLE_META=0; shift ;;
    --undo) UNDO=1; shift ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "unknown option $1"; exit 1 ;;
  esac
done

ADB=(adb)
[ -n "$SERIAL" ] && ADB=(adb -s "$SERIAL")
sh() { "${ADB[@]}" shell "$@"; }
say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }
try() { "$@" || echo "   (ignored: $*)"; }

META_PKGS=(com.facebook.alohaapps.launcher com.facebook.alohaservices.abilitymanager)

"${ADB[@]}" get-state >/dev/null || { echo "No device. Enable ADB in Portal Settings → Debug and plug the USB cable."; exit 1; }
say "Device: $(sh getprop ro.product.model | tr -d '\r') — Android $(sh getprop ro.build.version.release | tr -d '\r')"

if [ "$UNDO" = 1 ]; then
  say "Undo: re-enabling Meta launcher and services"
  for p in "${META_PKGS[@]}"; do try sh pm enable "$p" >/dev/null 2>&1; done
  try sh cmd package set-home-activity com.facebook.alohaapps.launcher/.MainActivity
  try sh dumpsys deviceidle whitelist -$PKG
  echo "Optionally remove Portal Home: adb uninstall $PKG"
  echo "If the screen looks too big/small: adb shell wm density reset  (never change Display size)"
  exit 0
fi

say "WebView version (the web UI needs a reasonably recent one)"
sh dumpsys webviewupdate | grep -iE "Current WebView package|versionName" | head -3 || true

say "Allow installing our APK (package verifier off)"
try sh settings put global package_verifier_enable 0
try sh settings put global verifier_verify_adb_installs 0

if [ -z "$APK" ]; then
  APK="$here/android/app/build/outputs/apk/release/app-release.apk"
  [ -f "$APK" ] || APK="$here/android/app/build/outputs/apk/debug/app-debug.apk"
fi
[ -f "$APK" ] || { echo "APK not found ($APK). Build it: pnpm apk:release"; exit 1; }
say "Installing $APK"
"${ADB[@]}" install -r -g "$APK"

say "Runtime permissions"
for perm in RECORD_AUDIO CAMERA POST_NOTIFICATIONS; do try sh pm grant $PKG android.permission.$perm; done
try sh appops set $PKG WRITE_SETTINGS allow
try sh appops set $PKG REQUEST_INSTALL_PACKAGES allow
try sh appops set $PKG SYSTEM_ALERT_WINDOW allow
try sh appops set $PKG RUN_IN_BACKGROUND allow
try sh dumpsys deviceidle whitelist +$PKG

if [ -n "$HUB" ] && [ -n "$TOKEN" ]; then
  say "Provisioning (hub URL + device token)"
  sh am start -n "$ACT" --es hubUrl "$HUB" --es deviceToken "$TOKEN"
else
  say "No --hub/--token given: the app will show its setup form."
  sh am start -n "$ACT"
fi

say "Making Portal Home the home screen"
try sh cmd package set-home-activity "$ACT"
if [ "$DISABLE_META" = 1 ]; then
  for p in "${META_PKGS[@]}"; do
    if sh pm list packages | tr -d '\r' | grep -qx "package:$p"; then try sh pm disable-user --user 0 "$p"; else echo "   $p not installed (ok)"; fi
  done
fi

say "Check: the HOME intent must resolve to $ACT"
sh cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME | tail -1

say "Check: who holds the microphone (Meta voice services can block it)"
sh dumpsys audio | grep -iE "AudioRecord|session|rec " | head -10 || true

sh input keyevent KEYCODE_HOME
say "Done. Everything else (wake word, language, contacts, updates) is managed remotely."
