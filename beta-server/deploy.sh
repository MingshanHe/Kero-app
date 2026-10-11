#!/usr/bin/env bash
# Deploy the worker and set its admin password. Run from CI.
set -euo pipefail
cd "$(dirname "$0")"
source ./kv.sh
: "${KERO_BETA_ADMIN_TOKEN:?Add the KERO_BETA_ADMIN_TOKEN secret}"
id=$(kv_namespace_id)
sed -i.bak "s/__KV_NAMESPACE_ID__/$id/" wrangler.toml && rm -f wrangler.toml.bak
npx --yes wrangler@4 deploy
printf '%s' "$KERO_BETA_ADMIN_TOKEN" | npx --yes wrangler@4 secret put ADMIN_TOKEN
sub=$(workers_subdomain)
url="https://kero-beta.${sub}.workers.dev"
echo "url=$url" >> "${GITHUB_OUTPUT:-/dev/null}"
{
  echo "### Kero beta license server"
  echo ""
  echo "- Download page: $url/"
  echo "- License admin: $url/admin"
} >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
