#!/usr/bin/env bash
# Prints the path of the packaged app's executable inside packages/app/release (for the packaged smoke test).
set -euo pipefail
cd "$(dirname "$0")/../../packages/app/release"
case "$(uname -s)" in
  Darwin) find . -type f -path "*/T48 Pro Programmer.app/Contents/MacOS/T48 Pro Programmer" -not -path "*-temp/*" | head -1 ;;
  Linux)  find . -maxdepth 2 -type f -name "t48-pro-programmer" | head -1 ;;
  *)      find . -maxdepth 2 -type f -name "T48 Pro Programmer.exe" -path "*unpacked*" | head -1 ;;
esac | sed "s|^\./|$PWD/|"
