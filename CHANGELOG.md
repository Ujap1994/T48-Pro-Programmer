# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/),
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-12-20

### Added

- **Hex editor:** typing in hex or ASCII mode, undo/redo, find and replace with wildcards, fill, bookmarks,
  go to offset, a data inspector, and a prompt before unsaved edits are discarded.
- **Programmer's calculator:** BIN/OCT/DEC/HEX/ASCII/BCD, expressions with bit operations and rotate/swap/BCD
  functions, width, signedness and byte order, a clickable bit grid, and the time as DS1307 registers.
- **Register view** with configurable display (number base, grouping, bit order, names, reserved bits),
  remembered between runs. Bundled, unverified descriptions for DS1307 and DS3231.
- **Files:** Intel HEX and S-record import and export next to binary, detected automatically; damaged files are
  refused with the line number.
- **Compare** two buffers (with the original or with a file) and **checksums** (nine CRC variants, sums, MD5,
  SHA-1, SHA-256).
- Command line: `t48 calc`, `t48 checksum`, `t48 diff`, `t48 convert`.

## [0.1.0] - 2026-12-19

First version.

### Added

- Desktop app (Electron) with chip picker, chip details, *how to insert the chip* graphic, read,
  write and verify, a fast hex view, and English/German interface switchable at runtime.
- Support for I²C EEPROMs (24Cxx). The 24LC64 is hardware-verified; the rest of the family is
  experimental.
- Chip list of more than 29,700 T48 chips (derived from the open-source minipro project).
- Safety: over-current check right after power-up, support-level warnings, chip-size check and an
  automatic backup before every write. Contact and orientation checks are reported as *not checked*
  because no such check exists for the T48 yet.
- Command line tool `t48` with JSON output and stable exit codes.
- Built-in simulator with fault injection (busy programmer, over-current, unplugged device,
  verify failure).
- Update notification with *Cancel*, *Download* and *Skip this version*; nothing is installed
  automatically.
- The *how to insert the chip* graphic for DIP chips follows the real socket (lower end, notch and pin 1
  at the lower end), confirmed with a photo of a chip in the socket. Other packages are marked *not
  verified*.
- Documentation, roadmap and a Linux udev rule.
- Packages for macOS (arm64, x64), Windows (x64, arm64) and Linux (x64, arm64), each started once on its
  own platform before publishing.

### Notes

- Only macOS has been tested on real hardware. Windows and Linux builds are untested.
- Not available yet: macOS universal build, `.rpm`, pacman, Snap and Flatpak packages.
- macOS builds are not signed with an Apple developer certificate.
