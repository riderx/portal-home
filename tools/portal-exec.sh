#!/usr/bin/env bash
# Run a shell command on the Portal remotely (as app.portalhome uid) via the hub agent.
# usage: tools/portal-exec.sh 'getprop ro.product.model'
set -euo pipefail
source "$(dirname "$0")/../.secrets/tokens.env"
H="${HUB_URL:-https://portal-hub.digitalshift-ee.workers.dev}"
ID=$(curl -s -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' \
  -d "$(python3 -c 'import json,sys;print(json.dumps({"type":"exec","cmd":sys.argv[1]}))' "$1")" "$H/api/admin/agent" | python3 -c "import json,sys;print(json.load(sys.stdin)['id'])")
for _ in $(seq 1 60); do
  R=$(curl -s -H "Authorization: Bearer $ADMIN_TOKEN" "$H/api/admin/agent/$ID")
  if echo "$R" | grep -q '"status":"done"'; then echo "$R" | python3 -c "import json,sys;print(json.loads(sys.stdin.read(),strict=False)['output'])"; exit 0; fi
  sleep 2
done
echo "timeout (Portal offline?)" >&2; exit 1
