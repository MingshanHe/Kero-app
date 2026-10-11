#!/usr/bin/env bash
# Upload beta installers to the license server's KV store.
# usage: upload.sh <version> <mac.dmg> <setup.exe> <notes.md>
set -euo pipefail
cd "$(dirname "$0")"
source ./kv.sh
version="$1"; mac="$2"; win="$3"; notes="$4"
id=$(kv_namespace_id)
KV="$CF/storage/kv/namespaces/$id/values"

sha() { sha256sum "$1" | cut -d' ' -f1; }
size() { wc -c < "$1" | tr -d ' '; }

put_file() { # key file download-name
  local meta
  meta=$(printf '{"name":"%s","size":%s,"sha256":"%s"}' "$3" "$(size "$2")" "$(sha "$2")")
  cf -X PUT -F "value=@$2" -F "metadata=$meta" "$KV/$1" > /dev/null
  echo "uploaded $1 ($(size "$2") bytes)"
}

put_file "file%3Amac" "$mac" "Kero-$version.dmg"
put_file "file%3Awin" "$win" "Kero-$version-setup.exe"

python3 - "$version" "$mac" "$win" "$notes" > release.json <<'PY'
import hashlib, json, os, re, sys, datetime
version, mac, win, notes = sys.argv[1:5]
def info(p):
    h = hashlib.sha256(open(p, "rb").read()).hexdigest()
    return {"size": os.path.getsize(p), "sha256": h}
body = open(notes, encoding="utf-8").read() if os.path.exists(notes) else ""
body = re.split(r"\n### Install|\n---", body)[0].strip()
print(json.dumps({"version": version, "date": datetime.date.today().isoformat(),
                  "notes": body, "mac": info(mac), "win": info(win)}, ensure_ascii=False))
PY
cf -X PUT -H "Content-Type: application/json" --data-binary @release.json "$KV/meta%3Arelease" > /dev/null
rm -f release.json
echo "beta $version published"
