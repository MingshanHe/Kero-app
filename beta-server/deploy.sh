#!/usr/bin/env bash
# Deploy the worker and set its admin password. Run from CI.
set -euo pipefail
cd "$(dirname "$0")"
source ./kv.sh
: "${KERO_BETA_ADMIN_TOKEN:?Add the KERO_BETA_ADMIN_TOKEN secret}"
echo "Checking the API token…"
cf "https://api.cloudflare.com/client/v4/user/tokens/verify" > /dev/null || true
id=$(kv_namespace_id)
[ -n "$id" ] || { echo "::error title=Beta server::Could not find or create the KV namespace"; exit 1; }
sed -i.bak "s/__KV_NAMESPACE_ID__/$id/" wrangler.toml && rm -f wrangler.toml.bak
# Run wrangler; on failure, surface the end of its output as an annotation.
run_wrangler() {
  local log
  log=$(mktemp)
  if ! "$@" > "$log" 2>&1; then
    cat "$log"
    echo "::error title=wrangler::$(grep -vE '^\s*$' "$log" | tail -12 | tr '\n' ' ' | cut -c1-900)"
    return 1
  fi
  cat "$log"
}
# Google sign-in: OAuth client ids whose ID tokens are accepted (desktop, web, iOS).
vars=()
if [ -n "${KERO_SIGNIN_CLIENT_IDS:-}" ]; then
  vars+=(--var "GOOGLE_CLIENT_IDS:$(printf '%s' "$KERO_SIGNIN_CLIENT_IDS" | tr -d ' \n\r')")
  echo "Google sign-in: enabled"
else
  echo "Google sign-in: not configured (set the KERO_SIGNIN_CLIENT_IDS repository variable)"
fi
run_wrangler npx --yes wrangler@4 deploy "${vars[@]}"
printf '%s' "$KERO_BETA_ADMIN_TOKEN" | run_wrangler npx --yes wrangler@4 secret put ADMIN_TOKEN
sub=$(workers_subdomain)
url="https://kero-beta.${sub}.workers.dev"
echo "url=$url" >> "${GITHUB_OUTPUT:-/dev/null}"
{
  echo "### Kero beta license server"
  echo ""
  echo "- Download page: $url/"
  echo "- License admin: $url/admin"
} >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
