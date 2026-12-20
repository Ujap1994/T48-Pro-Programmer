# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/),
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **Reading about 14,000 more memories**, as *trace-verified* chips (read only): SPI, Microwire, parallel EEPROM, EPROM and
  flash, SRAM, and more. The requests of a read were compared with the reference tool for every one of these chips
  (without a programmer): the whole read for a sample of 128 chips, the first requests (version, power-up, ID check,
  first blocks) for all 14,057 that the reference can load. They send exactly the same requests. None of them has been
  tried on a real chip yet. Writing stays limited to I²C EEPROMs.
- **Chip ID comparison** before reading or writing a chip that has an ID, as the reference tool does: the chip is powered
  up for a moment, its ID is read and compared. A wrong chip (or an empty socket) stops the job before anything is read or
  written, and the message names both IDs. A read can continue anyway (**Read anyway** in the app, `--ignore-chip-id` on
  the command line); a write cannot be forced past a wrong ID.
- The simulator answers the ID of the chip that is inserted, so every family can be tried without hardware.
- `tools/chipdb/read-compare.ts` and a fixture of the reference's requests; the method is described in
  `tools/trace/read-reference.md`.
- The `BEGIN_TRANSACTION` message equals the reference tool's for 29,191 of 29,735 chips (the remaining 544 are NAND flash).

### Changed

- Each chip now says what it can do: *read*, *write*. The Write button is disabled for a chip that can only be read, and the
  Verify button needs only reading. Profiles follow the same rule (a read-only chip can be read and verified, not written).
- Five I²C chips with a second memory area (`AT24RF08A/B/C`, `PCA24S08`) and three entries that the reference tool cannot
  load (`AT28C256E` and its package variants) are *listed only* again: this version cannot read them as the reference does.

### Fixed

- 16-bit memories are addressed in words, as the reference tool does (the block address is half the byte address). Found
  by the comparison above, before any such chip was read.
- SPI chips carry the programming clock in the power-up message, as the reference does.
- A long chip name no longer pushes the support badge out of the chip list (the name is shortened with "…", the full name is a tooltip).

## [0.4.1] - 2026-12-20

### Added

- **Linux:** a **Flatpak** (x64 and arm64) and a **Snap** (x64). The build checks that they exist and that the Snap has the
  right name and the `raw-usb` plug; they have been built but not yet started on a real system. The Flatpak may use USB
  devices, Documents and the network only. A locally installed Snap needs
  `sudo snap connect t48-pro-programmer:raw-usb` once.
- Singular wording ("1 chip", "1 Chip", "1 pin does not follow…").
- The self-test result is shown in the interface language (German too), not only the summary.

### Changed

- The app's data folder is now named **T48 Pro Programmer** (it was `@t48/app`, the npm package name). On the first start the settings
  and the profile files are copied over from the old folder (once; nothing is overwritten or deleted there).
  The History and backups live in Documents and are not affected.

## [0.4.0] - 2026-12-20

### Added

- **Diagnostics tab:** a **live view** (off until started; leaving the tab ends it) of the programmer's four supply
  rails and the level of every socket pin, drawn like the socket. The **USB voltage is judged** (4.75–5.25 V good,
  below 4.5 V too low): a weak port, hub or cable is a common cause of failed writes. The other rails are shown as
  measured, with the note that they are internal rails, not the voltage at the chip. The over-current flag is shown.
- **Pull resistors** for the pin monitor (*As is*, *Pull-down*, *Pull-up*; resistors only, no pin is driven; with a chip inserted this has not been
  measured on this programmer yet, see the Safety page) and a
  **pin scan** that samples both pulls and marks pins that do not follow (a short, a bridge, a driven circuit). It is
  **not a contact test** and says so.
- **Self-test** (*experimental*): the reference tool's hardware check (every VPP, VCC and GND pin driver, logic 0
  and 1 on every pin, over-current protection). It connects supply voltages to every pin, so it only runs after you
  confirm that the **socket is empty** (and refuses otherwise, in the app, the main process, the library and the
  command line). It sends exactly the 506 requests of the reference tool (checked against a recording made with the
  reference tool and a fake USB layer, then confirmed against the real reference tool on a real T48). It passed on
  one real programmer (empty socket, 192 checks); that is one device and one run, so it stays *experimental*.
- **Command line:** `t48 diag` (read-only; `--pulls`, `--scan`) and `t48 selftest --socket-empty`.
- The simulator speaks the diagnostics commands, with stuck pins, a weak USB port and a broken over-current
  protection as faults.

### Changed

- Closing the window while the live view runs ends it without asking (it only reads); a running chip job or
  self-test still asks.

## [0.3.1] - 2026-12-20

Packaging only; the app itself is unchanged.

### Added

- **Linux:** `.rpm` and pacman (Arch) packages for x64 and arm64.
- **macOS:** a **universal** app (`.dmg` and `.zip`) for Apple silicon and Intel in one download.
- The `.rpm` and pacman packages install the udev rule for the programmer, like the `.deb`.

### Fixed

- The `.rpm` and pacman packages were missing from every earlier release. The cause: the build used the product
  name with spaces as the package name, which `rpmbuild` rejects (`Tag takes single token only`). The step was
  best-effort, so the failure was silent. The package name is now `t48-pro-programmer`.

### Changed

- Every build now checks that all of its packages exist and that the Linux packages have the right name and
  contain the udev rule; a missing or broken package fails the build instead of being skipped.
- The release workflow can be started by hand as a dry run (builds and checks everything, publishes nothing).

## [0.3.0] - 2026-12-20

### Added

- **Dump history** (new *History* tab): every read and every automatic backup before a write is kept in the
  backup folder, each with a small metadata file (chip, time, size, SHA-256, note). Open a dump in the editor,
  compare two dumps (or one with the editor), save it, show it in the file manager, add a note, delete it, or
  **restore** it: the dump is loaded, its chip selected and the normal write confirmation opens. Reads are
  saved automatically (the newest 50 by default, changeable in the settings; 0 turns it off). Backups and dumps
  with a note are never deleted automatically, and an unchanged re-read is not stored twice. Backups made by
  older versions are listed too.
- **Profiles ("jobs")** (new *Profiles* tab): a named recipe of chip, action (read, write or verify) and image
  file. *Run* loads the chip and the file and goes through the normal flow, so a write still asks for
  confirmation and makes its backup first. The image is stored as path, size and SHA-256: a file that has
  **changed** since the profile was saved asks before it is used, a **missing** file can be chosen again, and
  a profile for a chip that cannot be programmed yet is refused. *Save as profile…* on the Chip tab turns the
  current data into a profile.
- **Command line:** `t48 job <profile.json>` runs the same profile files (`--out` for read, `--dry-run`,
  `--backup-dir`, `--accept-changed`). It never accepts `force`.
- **Favourites and recents** in the chip picker: star a chip, switch between *All*, *Favourites* and *Recent*.
  (The roadmap listed these for the first version, but they had not been built.)
- Settings: how many read dumps the history keeps.

### Changed

- The header says **"T48 in use by another program"** when only the USB interface is taken, instead of
  "No T48 found".
- A backup now comes with a `<backup>.json` file next to the `.bin` file.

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
