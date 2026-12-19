#!/usr/bin/env bash
# Record the raw USB traffic of one minipro operation against a connected T48.
#
# Usage: tools/trace/capture.sh <workdir> <chip-name> <out-raw-log> [minipro args...]
#   e.g. tools/trace/capture.sh /tmp/minipro-trace 24LC64 local/trace-read.raw.log -r /tmp/dump.bin
#
# - Builds a pinned minipro revision with USB tracing enabled (-DDEBUG_USB).
#   The build lives in <workdir>, outside this repository.
# - READ-ONLY by default: pass write/erase arguments only deliberately.
# - Never uses --update (firmware flashing is out of scope for this project).
# - The raw log contains the programmer's serial number. Keep it in the
#   git-ignored local/ folder; commit only sanitized traces (see format.md).
set -euo pipefail

MINIPRO_REF="3e2f4911fa86f72a57ae0ace777342e75da5e7cc"  # minipro git, 2026-09-21
MINIPRO_URL="https://gitlab.com/DavidGriffith/minipro.git"

workdir="${1:?workdir}"; chip="${2:?chip name}"; out="${3:?output raw log}"; shift 3
for a in "$@"; do
  case "$a" in -F|--update|--firmware*) echo "refusing firmware operation: $a" >&2; exit 2;; esac
done

if [ ! -x "$workdir/minipro" ]; then
  mkdir -p "$workdir"
  git clone -q "$MINIPRO_URL" "$workdir"
  git -C "$workdir" checkout -q "$MINIPRO_REF"
  make -C "$workdir" CFLAGS+=-DDEBUG_USB -j4 >/dev/null
fi

MINIPRO_HOME="$workdir" "$workdir/minipro" -p "$chip" "$@" 2> "$out" >/dev/null
echo "raw log written: $out ($(grep -c -a -E '^(.\[[0-9;]*m)?(Read|Write) [0-9]+ bytes' "$out") transfers)"
