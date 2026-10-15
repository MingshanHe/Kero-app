#!/usr/bin/env bash
# Upload the iPhone app (.ipa, unsigned — AltStore / SideStore sign it with the
# tester's Apple ID) to the license server's KV store.
# usage: upload-ios.sh <version> <build number> <Kero.ipa> <notes.md>
set -euo pipefail
cd "$(dirname "$0")"
source ./kv.sh
version="$1"; build="$2"; ipa="$3"; notes="$4"
id=$(kv_namespace_id)
KV="$CF/storage/kv/namespaces/$id/values"

size=$(wc -c < "$ipa" | tr -d ' ')
sha=$(shasum -a 256 "$ipa" 2>/dev/null | cut -d' ' -f1 || sha256sum "$ipa" | cut -d' ' -f1)
meta=$(printf '{"name":"Kero-%s.ipa","size":%s,"sha256":"%s"}' "$version" "$size" "$sha")
cf -X PUT -F "value=@$ipa" -F "metadata=$meta" "$KV/file%3Aios" > /dev/null
echo "uploaded file:ios ($size bytes)"

python3 - "$version" "$build" "$size" "$sha" "$notes" > ios.json <<'PY'
import json, os, re, sys, datetime
version, build, size, sha, notes = sys.argv[1:6]
body = open(notes, encoding="utf-8").read() if os.path.exists(notes) else ""
body = re.split(r"\n### Install|\n---", body)[0].strip()
print(json.dumps({"version": version, "build": build, "date": datetime.date.today().isoformat(), "notes": body[:4000],
                  "size": int(size), "sha256": sha}, ensure_ascii=False))
PY
cf -X PUT -H "Content-Type: application/json" --data-binary @ios.json "$KV/meta%3Aios" > /dev/null
rm -f ios.json
echo "iPhone beta $version ($build) published"
