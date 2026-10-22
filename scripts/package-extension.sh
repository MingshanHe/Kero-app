#!/usr/bin/env bash
# Packs the Chrome extension (browser-extension/) into the zip the Chrome Web Store
# takes: manifest at the root, without the store listing material.
#   scripts/package-extension.sh [output dir]   → <dir>/Kero-Connector-<version>.zip and Kero-Connector.zip
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:-$root/dist}"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
version=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$root/browser-extension/manifest.json")
zip_path="$out/Kero-Connector-$version.zip"
rm -f "$zip_path"
(cd "$root/browser-extension" && zip -qr -X "$zip_path" . -x 'store/*' -x '*.DS_Store' -x '*.md')
cp "$zip_path" "$out/Kero-Connector.zip"
echo "$zip_path"
