#!/usr/bin/env bash
# Upload the iPhone app (.ipa) to the license server's KV store.
# usage: upload-ios.sh <version> <build number> <Kero.ipa> <notes.md> [slot] [bundle id]
#   slot "ios" (default): the unsigned app, which AltStore / SideStore sign with
#   the tester's Apple ID.
#   slot "ios-adhoc": the app signed for the iPhones registered in the developer
#   account, installed straight from Safari; give its bundle id too.
set -euo pipefail
cd "$(dirname "$0")"
source ./kv.sh
version="$1"; build="$2"; ipa="$3"; notes="$4"; slot="${5:-ios}"; bundle="${6:-}"
case "$slot" in ios | ios-adhoc) ;; *) echo "unknown slot: $slot" >&2; exit 2 ;; esac
id=$(kv_namespace_id)
KV="$CF/storage/kv/namespaces/$id/values"

size=$(wc -c < "$ipa" | tr -d ' ')
# One KV value holds at most 25 MiB.
if [ "$size" -gt 26214400 ]; then
  echo "::error title=License server::$ipa is $size bytes; the license server's store takes 25 MiB at most." >&2
  exit 1
fi
sha=$(shasum -a 256 "$ipa" 2>/dev/null | cut -d' ' -f1 || sha256sum "$ipa" | cut -d' ' -f1)
meta=$(printf '{"name":"Kero-%s.ipa","size":%s,"sha256":"%s"}' "$version" "$size" "$sha")
cf -X PUT -F "value=@$ipa" -F "metadata=$meta" "$KV/file%3A$slot" > /dev/null
echo "uploaded file:$slot ($size bytes)"

python3 - "$version" "$build" "$size" "$sha" "$notes" "$bundle" > ios.json <<'PY'
import json, os, re, sys, datetime
version, build, size, sha, notes, bundle = sys.argv[1:7]
body = open(notes, encoding="utf-8").read() if os.path.exists(notes) else ""
body = re.split(r"\n### Install|\n---", body)[0].strip()
meta = {"version": version, "build": build, "date": datetime.date.today().isoformat(), "notes": body[:4000],
        "size": int(size), "sha256": sha}
if bundle:
    meta["bundleId"] = bundle
print(json.dumps(meta, ensure_ascii=False))
PY
cf -X PUT -H "Content-Type: application/json" --data-binary @ios.json "$KV/meta%3A$slot" > /dev/null
rm -f ios.json
echo "iPhone beta $version ($build) published ($slot)"
