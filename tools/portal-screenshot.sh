#!/usr/bin/env bash
# Remote screenshot of the Portal app (no USB): tools/portal-screenshot.sh [out.jpg]
set -euo pipefail
cd "$(dirname "$0")/.."; source .secrets/tokens.env
H="${HUB_URL:-https://portal-hub.digitalshift-ee.workers.dev}"; OUT="${1:-portal-screenshot.jpg}"
before=$(curl -s -D - -o /dev/null -H "Authorization: Bearer $ADMIN_TOKEN" "$H/api/admin/screenshot" | awk -F': ' 'tolower($1)=="x-taken-at"{print $2}' | tr -d '\r')
curl -s -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' -d '{"command":"screenshot"}' "$H/api/admin/command" >/dev/null
for _ in $(seq 1 30); do
  sleep 3
  now=$(curl -s -D - -o /dev/null -H "Authorization: Bearer $ADMIN_TOKEN" "$H/api/admin/screenshot" | awk -F': ' 'tolower($1)=="x-taken-at"{print $2}' | tr -d '\r')
  if [ -n "$now" ] && [ "$now" != "$before" ]; then curl -s -H "Authorization: Bearer $ADMIN_TOKEN" "$H/api/admin/screenshot" -o "$OUT"; echo "$OUT"; exit 0; fi
done
echo "no new screenshot within 90 s (Portal offline?)" >&2; exit 1
