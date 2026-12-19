# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/),
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

First version (0.1.0).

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
- Documentation, roadmap and a Linux udev rule.

### Notes

- Windows and Linux builds are untested on real hardware.
- macOS builds are not signed with an Apple developer certificate.
