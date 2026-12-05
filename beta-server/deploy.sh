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
run_wrangler npx --yes wrangler@4 deploy
printf '%s' "$KERO_BETA_ADMIN_TOKEN" | run_wrangler npx --yes wrangler@4 secret put ADMIN_TOKEN
# Activation with a Google account (/api/activate-google): the worker only accepts ID tokens
# issued to Kero's own Google client, so it has to know that client's ID.
if [ -n "${KERO_GOOGLE_CLIENT_ID:-}" ]; then
  printf '%s' "$KERO_GOOGLE_CLIENT_ID" | tr -d '[:space:]' | run_wrangler npx --yes wrangler@4 secret put GOOGLE_CLIENT_ID
else
  echo "::notice title=Beta server::No KERO_GOOGLE_CLIENT_ID: activating with a Google account stays off."
fi
sub=$(workers_subdomain)
url="https://kero-beta.${sub}.workers.dev"
echo "url=$url" >> "${GITHUB_OUTPUT:-/dev/null}"
{
  echo "### Kero beta license server"
  echo ""
  echo "- Download page: $url/"
  echo "- License admin: $url/admin"
} >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
