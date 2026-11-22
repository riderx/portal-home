#!/usr/bin/env bash
# Reboot the Portal over USB, then wait for the remote agent to check in and re-enable ADB remotely.
set -uo pipefail
cd "$(dirname "$0")/.."; source .secrets/tokens.env
H="${HUB_URL:-https://portal-hub.digitalshift-ee.workers.dev}"; T="Authorization: Bearer $ADMIN_TOKEN"
export PATH=$PATH:$HOME/Library/Android/sdk/platform-tools ANDROID_SERIAL=${ANDROID_SERIAL:-819LCM03Z100XY15}
last(){ curl -s -H "$T" $H/api/admin/status | python3 -c "import json,sys;d=json.loads(sys.stdin.read(),strict=False);print(d['agent']['at'])"; }
before=$(last); adb reboot; t0=$(date +%s)
while true; do sleep 5; now=$(last); if [ "$now" != "$before" ] && [ $(( $(date +%s) - t0 )) -gt 20 ]; then break; fi
  [ $(( $(date +%s) - t0 )) -gt 300 ] && { echo "AGENT DID NOT CHECK IN within 5 min"; exit 1; }; done
echo "agent back after $(( $(date +%s) - t0 ))s"
curl -s -X POST -H "$T" -H 'content-type: application/json' -d '{"type":"put_setting","key":"adb_enabled","value":"1"}' $H/api/admin/agent >/dev/null
adb wait-for-device; sleep 3
adb shell dumpsys activity activities | grep -m1 mResumedActivity; adb shell grep MemAvailable /proc/meminfo
