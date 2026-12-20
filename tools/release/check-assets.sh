#!/usr/bin/env bash
# Checks that a build produced every package it should, and that the Linux packages are sound.
# usage: tools/release/check-assets.sh <matrix-name>   e.g. linux-x64, macos-universal, windows-arm64
# Runs after packaging; a missing package or a broken package name fails the build.
set -uo pipefail
cd "$(dirname "$0")/../../packages/app/release"
failed=0
fail() { echo "::error::$*"; failed=1; }

# True when the output of the command contains the text. The output is collected first: with
# "grep -q" in a pipe, grep stops at the first match, the writer gets SIGPIPE, and "pipefail" would
# report a failure although the text is there.
output_has() {
  local needle="$1" out
  shift
  out="$("$@" 2>/dev/null)" || return 1
  grep -q -- "$needle" <<<"$out"
}

# The one file matching *$1 (relative to the release folder); empty when there is none.
pick() { ls T48-Pro-Programmer-*"$1" 2>/dev/null | head -1; }
need() {
  if [ -z "$(pick "$1")" ]; then fail "missing package: *$1"; else echo "ok: $(pick "$1")"; fi
}

case "$1" in
  macos-*)
    need ".dmg"; need ".zip"
    if [ "$1" = "macos-universal" ]; then
      app="$(find . -type d -path "./mac-universal/*.app" -maxdepth 2 | head -1)"
      bin="$app/Contents/MacOS/T48 Pro Programmer"
      archs="$(lipo -archs "$bin" 2>/dev/null || true)"
      echo "universal executable architectures: $archs"
      case "$archs" in *arm64*x86_64*|*x86_64*arm64*) ;; *) fail "the universal app is not a universal binary ($archs)";; esac
      for n in usb.darwin-arm64.node usb.darwin-x64.node; do
        output_has "$n" find "$app" -name "$n" || fail "the universal app lacks the USB driver $n"
      done
    fi
    ;;
  windows-*)
    need "-setup.exe"; need "-portable.exe"
    ;;
  linux-*)
    for ext in .AppImage .deb .rpm .pacman .tar.gz .flatpak; do need "$ext"; done
    # The snap is built for x64 only for now (the quick template is not available for arm64).
    if [ "$1" = "linux-x64" ]; then need ".snap"; fi
    deb="$(pick .deb)"; rpmf="$(pick .rpm)"; pac="$(pick .pacman)"
    udev="60-t48-programmer.rules"
    if [ -n "$deb" ] && command -v dpkg-deb >/dev/null; then
      [ "$(dpkg-deb -f "$deb" Package)" = "t48-pro-programmer" ] || fail "deb: wrong package name"
      output_has "$udev" dpkg-deb -c "$deb" || fail "deb: the udev rule is missing"
    fi
    if [ -n "$rpmf" ] && command -v rpm >/dev/null; then
      [ "$(rpm -qp --qf '%{NAME}' "$rpmf" 2>/dev/null)" = "t48-pro-programmer" ] || fail "rpm: wrong package name"
      output_has "$udev" rpm -qpl "$rpmf" || fail "rpm: the udev rule is missing"
    fi
    snapf="$(pick .snap)"
    if [ -n "$snapf" ] && command -v unsquashfs >/dev/null; then
      yaml="$(unsquashfs -cat "$snapf" meta/snap.yaml 2>/dev/null)"
      grep -q "^name: t48-pro-programmer$" <<<"$yaml" || fail "snap: wrong snap name"
      grep -q "raw-usb" <<<"$yaml" || fail "snap: the raw-usb plug is missing"
    fi
    if [ -n "$pac" ] && command -v bsdtar >/dev/null; then
      output_has "pkgname = t48-pro-programmer" bsdtar -xOf "$pac" .PKGINFO || fail "pacman: wrong package name"
      output_has "$udev" bsdtar -tf "$pac" || fail "pacman: the udev rule is missing"
    fi
    ;;
  *) fail "unknown platform '$1'";;
esac
exit "$failed"
