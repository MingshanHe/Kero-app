#!/usr/bin/env bash
# Shared helpers for the beta server scripts (Cloudflare REST API).
# Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
set -euo pipefail
CF="https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}"
KV_TITLE="kero-beta-licenses"

# Cloudflare API call; on failure, report Cloudflare's error as an annotation.
cf() {
  local out code
  out=$(curl -sS -w '\n%{http_code}' -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" "$@") || {
    echo "::error title=Cloudflare API::request failed: $*" >&2; return 1; }
  code=${out##*$'\n'}
  out=${out%$'\n'*}
  if [ "$code" -ge 400 ]; then
    local msg
    msg=$(printf '%s' "$out" | python3 -c "import json,sys
try:
    d=json.load(sys.stdin); print('; '.join(f\"{e.get('code')}: {e.get('message')}\" for e in d.get('errors',[])) or 'no details')
except Exception: print('non-JSON response')")
    echo "::error title=Cloudflare API::HTTP $code — $msg" >&2
    return 1
  fi
  printf '%s' "$out"
}

# Prints the id of the KV namespace, creating it on first use.
kv_namespace_id() {
  local id
  id=$(cf "$CF/storage/kv/namespaces?per_page=100" \
    | python3 -c "import json,sys; print(next((n['id'] for n in json.load(sys.stdin)['result'] if n['title']=='$KV_TITLE'), ''))")
  if [ -z "$id" ]; then
    id=$(cf -X POST -H "Content-Type: application/json" -d "{\"title\":\"$KV_TITLE\"}" "$CF/storage/kv/namespaces" \
      | python3 -c "import json,sys; print(json.load(sys.stdin)['result']['id'])")
  fi
  echo "$id"
}

workers_subdomain() {
  cf "$CF/workers/subdomain" | python3 -c "import json,sys; print((json.load(sys.stdin).get('result') or {}).get('subdomain',''))"
}
