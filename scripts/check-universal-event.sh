#!/usr/bin/env bash
# Verify a freshly built bin/event without opening Calendar or Reminders.
set -euo pipefail
identifier=io.github.dawidadamski.event
test -x bin/event && test ! -L bin/event
# Newer Xcode versions no longer accept `lipo -verify_arch` with two names.
[[ $(lipo -archs bin/event) == "x86_64 arm64" || $(lipo -archs bin/event) == "arm64 x86_64" ]]
codesign --verify --strict --all-architectures bin/event

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
for arch in arm64 x86_64; do
  slice="$scratch/event-$arch"
  lipo bin/event -thin "$arch" -output "$slice"

  signature=$(codesign -d --verbose=4 "$slice" 2>&1)
  grep -Fxq 'Signature=adhoc' <<< "$signature"
  grep -Fxq "Identifier=$identifier" <<< "$signature"
  grep -Eq 'flags=.*\(.*runtime.*\)' <<< "$signature"

  # The linker embeds the file unchanged, so compare it byte by byte.
  read -r offset size < <(otool -l "$slice" | awk '
    $1 == "sectname" { info = ($2 == "__info_plist") }
    info && $1 == "size" { size = $2 }
    info && $1 == "offset" { print $2, size; exit }')
  tail -c "+$((offset + 1))" "$slice" | head -c "$((size))" > "$scratch/info.plist" || true
  cmp "$scratch/info.plist" scripts/event-Info.plist
  [[ $(plutil -extract CFBundleIdentifier raw -o - "$scratch/info.plist") == "$identifier" ]]

  codesign -d --entitlements - --xml "$slice" 2>/dev/null > "$scratch/actual.plist"
  plutil -convert xml1 -o "$scratch/actual.xml" "$scratch/actual.plist"
  plutil -convert xml1 -o "$scratch/expected.xml" scripts/event.entitlements
  cmp "$scratch/actual.xml" "$scratch/expected.xml"
done
bash scripts/check-event-options.sh
echo "Verified both processor types, the signature, Info.plist, entitlements and options."
