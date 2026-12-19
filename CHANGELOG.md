# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/),
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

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
