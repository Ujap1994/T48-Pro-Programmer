#!/usr/bin/env bash
# Prints the release notes for a tag: the matching CHANGELOG section plus the standard footer.
# Usage: tools/release/notes.sh v0.1.0
set -euo pipefail
tag="${1:?tag, for example v0.1.0}"
version="${tag#v}"
base="${version%%-*}"

section() {
  awk -v want="## [$1]" '
    index($0, want) == 1 { on = 1; next }
    on && /^## \[/ { exit }
    on { print }
  ' CHANGELOG.md
}

body="$(section "$base")"
[ -n "$body" ] || body="$(section "Unreleased")"
[ -n "$body" ] || body="See CHANGELOG.md."

cat <<NOTES
$body

---

**Disclaimer.** This is open-source software and may contain errors. It is provided without any
warranty and is used at your own risk. Back up important chips before writing. This project is
unofficial and not affiliated with the hardware vendor.

**Install.** Pick the file for your system. \`SHA256SUMS.txt\` lists the checksums.
macOS builds are not signed with an Apple developer certificate: right-click the app and choose
*Open* on first start (details in the README). Windows and Linux builds have not been tested on real
hardware yet.
NOTES
