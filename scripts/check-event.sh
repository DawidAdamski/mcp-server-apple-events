#!/usr/bin/env bash
# Verify a freshly built bin/event without opening Calendar or Reminders.
set -euo pipefail
identifier=io.github.dawidadamski.event
test -x bin/event && test ! -L bin/event
[[ $(lipo -archs bin/event) == arm64 ]]
codesign --verify --strict bin/event

signature=$(codesign -d --verbose=4 bin/event 2>&1)
grep -Fxq 'Signature=adhoc' <<< "$signature"
grep -Fxq "Identifier=$identifier" <<< "$signature"
grep -Eq 'flags=.*\(.*runtime.*\)' <<< "$signature"

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
# The linker embeds the file unchanged, so compare it byte by byte.
read -r offset size < <(otool -l bin/event | awk '
  $1 == "sectname" { info = ($2 == "__info_plist") }
  info && $1 == "size" { size = $2 }
  info && $1 == "offset" { print $2, size; exit }')
tail -c "+$((offset + 1))" bin/event | head -c "$((size))" > "$scratch/info.plist" || true
cmp "$scratch/info.plist" scripts/event-Info.plist
[[ $(plutil -extract CFBundleIdentifier raw -o - scripts/event-Info.plist) == "$identifier" ]]

codesign -d --entitlements - --xml bin/event 2>/dev/null > "$scratch/actual.plist"
plutil -convert xml1 -o "$scratch/actual.xml" "$scratch/actual.plist"
plutil -convert xml1 -o "$scratch/expected.xml" scripts/event.entitlements
cmp "$scratch/actual.xml" "$scratch/expected.xml"

bash scripts/check-event-options.sh
echo "Verified the processor type, signature, Info.plist, entitlements and options."
