#!/usr/bin/env bash
# Writes src-tauri/build.env: the build-time values (KERO_*) the app reads with
# option_env!, taken from this shell's environment.
#
# An iPhone build needs the file because cargo is started by Xcode there, and
# the Tauri CLI passes it only its own variables — KERO_* never arrive, and a
# name that contains SECRET or TOKEN is dropped in any case. src-tauri/build.rs
# reads the file. Run this right before `tauri ios build` / `tauri ios run`.
#
# Prints the names it wrote, never the values. The file is not committed.
set -euo pipefail
cd "$(dirname "$0")/.."

out=src-tauri/build.env
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT

# Every name the Rust code asks for, so a new one needs no change here.
names=$(grep -rhoE 'option_env!\("KERO_[A-Z0-9_]+"\)' src-tauri/src | sed -E 's/.*"(KERO_[A-Z0-9_]+)".*/\1/' | sort -u)

written=""
for name in $names; do
  value=$(printenv "$name" || true)
  # One line, no spaces around it (a pasted secret often ends in a line break).
  value=$(printf '%s' "$value" | tr -d '\r\n' | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')
  [ -n "$value" ] || continue
  printf '%s=%s\n' "$name" "$value" >>"$tmp"
  written="$written $name"
done

# Left alone when nothing changed, so cargo doesn't rebuild for nothing.
if [ -f "$out" ] && cmp -s "$tmp" "$out"; then
  :
else
  cp "$tmp" "$out"
  chmod 600 "$out"
fi

if [ -n "$written" ]; then
  echo "Build values for the iPhone app:$written"
else
  echo "Build values for the iPhone app: none set"
fi
