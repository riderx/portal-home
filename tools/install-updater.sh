#!/usr/bin/env bash
# One-time USB install of the standalone remote updater (app.portalhome.updater) with its privileged grants.
# After this, the Portal can be updated and repaired remotely even if the main app (app.portalhome) breaks.
set -euo pipefail
cd "$(dirname "$0")/.."
source .secrets/tokens.env
export ANDROID_SERIAL=${ANDROID_SERIAL:-819LCM03Z100XY15}
P=app.portalhome.updater
APK=updater/app/build/outputs/apk/release/app-release.apk
[ -f "$APK" ] || (cd updater && ./gradlew assembleRelease --offline -q)
adb install -r "$APK"
for perm in WRITE_SECURE_SETTINGS READ_LOGS DUMP PACKAGE_USAGE_STATS; do
  adb shell pm grant $P android.permission.$perm 2>&1 | grep -v '^$' || true
done
for op in REQUEST_INSTALL_PACKAGES WRITE_SETTINGS SYSTEM_ALERT_WINDOW RUN_IN_BACKGROUND GET_USAGE_STATS; do
  adb shell appops set $P $op allow
done
adb shell dumpsys deviceidle whitelist +$P >/dev/null
# provision + start (this also takes the package out of the "stopped" state so it gets BOOT_COMPLETED)
adb shell am start-foreground-service -n $P/.AgentService --es hubUrl "${HUB_URL:-https://portal-hub.digitalshift-ee.workers.dev}" --es deviceToken "$DEVICE_TOKEN" >/dev/null
sleep 3
adb shell dumpsys package $P | grep -E "versionCode|WRITE_SECURE_SETTINGS: granted|READ_LOGS: granted|DUMP: granted"
adb shell settings get secure enabled_accessibility_services
