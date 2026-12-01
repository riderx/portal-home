#!/usr/bin/env bash
# Cloudflare Zero Trust DNS for the Portal (blocks Meta OTA without root).
# Needs CF_API_TOKEN (Zero Trust: Edit) and CF_ACCOUNT_ID. Run by .github/workflows/zero-trust.yml.
#   status  – show the Zero Trust setup and the Portal DNS location
#   setup   – create (once) the Zero Trust org, Gateway, the "Portal" DNS location (DoT), no blocking
#   domains – domains the Portal resolved over the last N hours (DAYS env, default 1), most frequent first
#   block   – create/update the "Block Meta OTA" policy for $BLOCK_DOMAINS (space separated)
set -euo pipefail
: "${CF_API_TOKEN:?}" "${CF_ACCOUNT_ID:?}"
API="https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID"
cf() { # method path [json]
  curl -sS -X "$1" "$API$2" -H "Authorization: Bearer $CF_API_TOKEN" -H "Content-Type: application/json" ${3:+--data "$3"}
}
ok() { jq -e '.success' >/dev/null <<<"$1" || { echo "API error: $(jq -c '.errors' <<<"$1")" >&2; return 1; }; }

location() { cf GET /gateway/locations | jq -c '.result[]? | select(.name=="Portal")'; }

case "${1:-status}" in
status)
  r=$(cf GET /gateway); echo "gateway: $(jq -c '{success, errors, id: .result.id, provider: .result.provider_name}' <<<"$r")"
  r=$(cf GET /access/organizations); echo "org: $(jq -c '{success, errors, auth_domain: .result.auth_domain}' <<<"$r")"
  l=$(location); [ -n "$l" ] && jq -r '"location: \(.id)  DoT host: \(.doh_subdomain).cloudflare-gateway.com"' <<<"$l" || echo "location: none"
  cf GET /gateway/rules | jq -r '.result[]? | "rule: \(.name)  enabled=\(.enabled)  \(.action)  \(.traffic)"'
  ;;
setup)
  r=$(cf GET /access/organizations)
  if ! jq -e '.result.auth_domain' >/dev/null <<<"$r"; then
    team="portalhome$(date +%s | tail -c 5)"
    r=$(cf POST /access/organizations "{\"name\":\"Portal Home\",\"auth_domain\":\"$team.cloudflareaccess.com\"}"); ok "$r"
    echo "Zero Trust org created: $team"
  fi
  r=$(cf GET /gateway)
  if ! jq -e '.result.id' >/dev/null <<<"$r"; then r=$(cf POST /gateway '{}'); ok "$r"; echo "Gateway account created"; fi
  # Log every DNS query (needed to see Meta's update domains before blocking them).
  r=$(cf PUT /gateway/logging '{"redact_pii":false,"settings_by_rule_type":{"dns":{"log_all":true,"log_blocks":true}}}'); ok "$r" || true
  if [ -z "$(location)" ]; then
    r=$(cf POST /gateway/locations '{"name":"Portal","client_default":false,"ecs_support":false,"endpoints":{"doh":{"enabled":true},"dot":{"enabled":true},"ipv4":{"enabled":false},"ipv6":{"enabled":false}}}')
    ok "$r"; echo "DNS location created"
  fi
  "$0" status
  ;;
domains)
  hours=$(( ${DAYS:-1} * 24 )); since=$(date -u -d "-$hours hours" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -v-"$hours"H +%Y-%m-%dT%H:%M:%SZ)
  q=$(jq -n --arg acc "$CF_ACCOUNT_ID" --arg since "$since" '{query: "query($acc:String!,$since:Time!){viewer{accounts(filter:{accountTag:$acc}){gatewayResolverQueriesAdaptiveGroups(limit:500,filter:{datetime_geq:$since,AND:[{queryName_notlike:\"%.metric.gstatic.com\"},{queryName_notlike:\"%.in-addr.arpa\"}]},orderBy:[count_DESC]){count dimensions{queryName locationName resolverDecision}}}}}", variables: {acc: $acc, since: $since}}')
  r=$(curl -sS https://api.cloudflare.com/client/v4/graphql -H "Authorization: Bearer $CF_API_TOKEN" -H "Content-Type: application/json" --data "$q")
  jq -e '.errors == null' >/dev/null <<<"$r" || { echo "GraphQL error: $(jq -c '.errors' <<<"$r")" >&2; exit 1; }
  jq -r '.data.viewer.accounts[0].gatewayResolverQueriesAdaptiveGroups[] | "\(.count)\t\(.dimensions.resolverDecision)\t\(.dimensions.queryName)"' <<<"$r"
  ;;
hourly)
  # Domains per hour (same noise filter), oldest first: to see what the Portal looked up around an event.
  hours=$(( ${DAYS:-1} * 24 )); since=$(date -u -d "-$hours hours" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -v-"$hours"H +%Y-%m-%dT%H:%M:%SZ)
  q=$(jq -n --arg acc "$CF_ACCOUNT_ID" --arg since "$since" '{query: "query($acc:String!,$since:Time!){viewer{accounts(filter:{accountTag:$acc}){gatewayResolverQueriesAdaptiveGroups(limit:5000,filter:{datetime_geq:$since,AND:[{queryName_notlike:\"%.metric.gstatic.com\"},{queryName_notlike:\"%.in-addr.arpa\"}]},orderBy:[datetimeHour_ASC]){count dimensions{datetimeHour queryName resolverDecision}}}}}", variables: {acc: $acc, since: $since}}')
  r=$(curl -sS https://api.cloudflare.com/client/v4/graphql -H "Authorization: Bearer $CF_API_TOKEN" -H "Content-Type: application/json" --data "$q")
  jq -e '.errors == null' >/dev/null <<<"$r" || { echo "GraphQL error: $(jq -c '.errors' <<<"$r")" >&2; exit 1; }
  jq -r '.data.viewer.accounts[0].gatewayResolverQueriesAdaptiveGroups[] | "\(.dimensions.datetimeHour)\t\(.count)\t\(.dimensions.resolverDecision)\t\(.dimensions.queryName)"' <<<"$r"
  ;;
block)
  : "${BLOCK_DOMAINS:?space-separated domains}"
  arr=$(printf '%s\n' $BLOCK_DOMAINS | jq -R . | jq -sc .)
  traffic=$(jq -r 'map("any(dns.domains[*] == \"" + . + "\")") | join(" or ")' <<<"$arr")
  loc=$(location | jq -r .id)
  [ -n "$loc" ] && traffic="($traffic) and dns.location in {\"$loc\"}"
  body=$(jq -nc --arg t "$traffic" '{name:"Block Meta OTA",description:"Portal Home: no Meta system updates",action:"block",enabled:true,filters:["dns"],traffic:$t,precedence:1000}')
  id=$(cf GET /gateway/rules | jq -r '.result[]? | select(.name=="Block Meta OTA") | .id')
  if [ -n "$id" ]; then r=$(cf PUT "/gateway/rules/$id" "$body"); else r=$(cf POST /gateway/rules "$body"); fi
  ok "$r"; echo "Blocking: $BLOCK_DOMAINS"
  ;;
*) echo "usage: $0 status|setup|domains|hourly|block" >&2; exit 2 ;;
esac
