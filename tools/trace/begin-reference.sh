#!/usr/bin/env bash
# Makes the reference tool (minipro) print the BEGIN_TRANSACTION message of EVERY chip of its T48 database,
# without a programmer. Output: lines "CHIP <name>" followed by "OUT 64 <hex>" (the BEGIN message).
#
# Usage: tools/trace/begin-reference.sh <workdir> <out.txt>
#
# - Clones the pinned minipro revision into <workdir> (outside this repository).
# - Replaces its USB layer by minipro-fake-usb.c (no hardware; answers like a healthy T48).
# - Applies minipro-database-dump.patch: with MP_DUMP_BEGIN=1, `minipro -l` calls the T48 BEGIN builder for every
#   database entry and alias.
# Nothing here talks to a programmer.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
MINIPRO_REF="3e2f4911fa86f72a57ae0ace777342e75da5e7cc"  # same revision as capture.sh
MINIPRO_URL="https://gitlab.com/DavidGriffith/minipro.git"
workdir="${1:?workdir}"; out="${2:?output file}"

if [ ! -x "$workdir/minipro" ]; then
  mkdir -p "$workdir"
  git clone -q "$MINIPRO_URL" "$workdir"
  git -C "$workdir" checkout -q "$MINIPRO_REF"
  cp "$here/minipro-fake-usb.c" "$workdir/src/usb_fake.c"
  (cd "$workdir" && patch -p1 < "$here/minipro-database-dump.patch")
  sed -i.bak 's|    USB = src/usb_nix.o|    USB = src/usb_fake.o|' "$workdir/Makefile"
  make -C "$workdir" -j4 >/dev/null
fi
(cd "$workdir" && MP_DUMP_BEGIN=1 MINIPRO_HOME="$workdir" ./minipro -l > "$out" 2>/dev/null)
echo "wrote $out: $(grep -c '^CHIP' "$out") chips"
