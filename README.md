<p align="center">
  <img src="docs/img/icon.svg" width="112" alt="T48 Pro Programmer icon">
</p>

<h1 align="center">T48 Pro Programmer</h1>

<p align="center">
  Free, open-source programmer software for the <strong>XGecu T48</strong> universal chip programmer.<br>
  Built for macOS first, with a desktop app, a command line tool and a built-in simulator.
</p>

<p align="center">
  <a href="https://github.com/Ujap1994/T48-Pro-Programmer/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Ujap1994/T48-Pro-Programmer/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="License: GPL-3.0-or-later" src="https://img.shields.io/badge/license-GPL--3.0--or--later-blue">
</p>

![Main window: chip picker, chip details and how to insert the chip](docs/img/01-main.png)

> [!WARNING]
> **Disclaimer.** This is an open-source project and it **may contain errors**. It is provided
> **without any warranty**, and you use it **at your own risk**. Writing to a chip changes it for
> good: back up important chips first, and use spare chips while a chip family is still marked
> *experimental*. This project is **unofficial** and is not affiliated with, endorsed by, or
> sponsored by the hardware vendor.

## Why

The official programmer software only runs on Windows. This project gives the T48 a native,
cross-platform application with a clear interface, safety checks, and a scriptable command line.

## What it does today (v0.4)

| Area | Status |
|------|--------|
| Chip list | 29,700+ T48 chips with search, filters (manufacturer, package, support level), **favourites and recents**, and a *how to insert the chip* graphic |
| I²C EEPROMs (24Cxx) | Read, write, verify, with automatic backup before every write |
| Dump history | Every read and every automatic backup before a write is kept with chip, time, size, checksum and a note. Open it in the editor, compare two dumps, save, or **restore** one to the chip (with the normal confirmation) |
| Profiles ("jobs") | Save a chip, an action (read / write / verify) and a file once, then repeat the job with one click. A changed or missing file is noticed before anything is written. The command line runs the same files |
| Diagnostics | Live supply rails (the USB voltage is judged: a weak port is a common cause of failed writes), a socket-shaped monitor of all pin levels, a pin scan for stuck pins (**not a contact test**), and an **experimental** self-test for an empty socket |
| Hex editor | Edit bytes by typing (hex or ASCII), undo/redo, find and replace with wildcards, fill, bookmarks, data inspector, go to offset; fast on large files |
| Programmer's calculator | BIN / OCT / DEC / HEX / ASCII / BCD, expressions with bit operations, clickable bit grid, byte order, and the time as RTC (DS1307) registers |
| Register view | Shows a register bit by bit, with display settings (base, grouping, bit order, names, reserved bits) |
| Files | Binary, Intel HEX and S-record, detected automatically; compare two buffers; CRC, sums, MD5, SHA-1, SHA-256 |
| Safety | Over-current check right after power-up, support-level warnings, chip-size check, automatic backup. See [Safety](docs/safety.md) for what is **not** checked yet |
| Command line | `t48` with JSON output and stable exit codes, also `diag`, `selftest`, `job` (run a saved profile), `calc`, `checksum`, `diff` and `convert`. See [CLI](docs/cli.md) |
| Simulator | A virtual T48 with a virtual chip, so everything can be tried and tested without hardware |
| Languages | English and German, switchable while the app runs |
| Updates | A background check tells you when a newer version exists. **Nothing is installed automatically** |

More is planned: writing the other memory families (needs real chips), chip detection by ID, RTC programming and more. See the [Roadmap](ROADMAP.md) for what is planned, in which order, and how much to trust it.

### How much to trust a chip

Every chip shows how well it has been tested:

| Level | Meaning |
|-------|---------|
| **Hardware-verified** | Exercised on a real T48 with a real chip |
| **Trace-verified** | **Read only.** The requests of a read are identical to those of a reference tool (checked for every readable chip, without hardware); not tested on a real chip yet |
| **Experimental** | Read and write implemented, but not tested on this chip. Use a spare chip |
| **Listed only** | In the list, but this version can neither read nor program it yet |

Right now the **24LC64** is hardware-verified. The rest of the 24Cxx family is experimental, and about
14,000 more memories (SPI, Microwire, parallel EEPROM / EPROM / flash, SRAM, …) are **trace-verified for reading**.
Before a chip that has an ID is read or written, its **ID is compared** with the selected chip.
Test reports with real chips are the most valuable contribution, see [Contributing](CONTRIBUTING.md).

## Screenshots

| | |
|---|---|
| ![Reading a chip and viewing its contents](docs/img/02-read-hex.png) | ![Confirmation before writing](docs/img/03-write-confirm.png) |
| Read a chip and inspect it in the hex view | Writing always asks first and says what is not checked |
| ![Safety checks after a write](docs/img/04-safety-checks.png) | ![Surface-mount packages need an adapter](docs/img/08-adapter-package.png) |
| Safety checks are listed honestly, including those that are not available | Surface-mount packages show that an adapter is needed |
| ![German interface](docs/img/07-german.png) | ![Update notification](docs/img/06-update.png) |
| English and German, switchable at runtime | Update notice with *Cancel*, *Download* and *Skip this version* |
| ![Hex editor](docs/img/09-editor.png) | ![Compare with the original](docs/img/12-compare.png) |
| Hex editor with search, selection and data inspector | Changes are highlighted and can be compared with the original |
| ![Programmer's calculator](docs/img/10-calculator.png) | ![Register view](docs/img/11-registers.png) |
| Programmer's calculator with bit grid and RTC registers | Register view with configurable display |
| ![Dump history](docs/img/13-history.png) | ![Profiles](docs/img/14-profiles.png) |
| Every dump is kept; compare, restore, add notes | Repeat a job with one click; changed files are noticed |
| ![Favourites](docs/img/15-favourites.png) | ![Diagnostics](docs/img/16-diagnostics.png) |
| Star the chips you use and find them again quickly | Supply rails and pin levels, live; stuck pins are marked |
| ![Self-test](docs/img/17-selftest.png) | |
| The self-test asks for an empty socket first | |

## Install

Download the package for your system from the [Releases](https://github.com/Ujap1994/T48-Pro-Programmer/releases) page.

**macOS.** Open the `.dmg` and drag the app into *Applications*. The app is not signed with an Apple
developer certificate yet, so macOS shows a warning on first start. Right-click the app, choose
*Open*, and confirm. If macOS still refuses, run once in Terminal:

```sh
xattr -dr com.apple.quarantine "/Applications/T48 Pro Programmer.app"
```

**Windows and Linux.** Packages are built for every release (Windows installer and portable; Linux
AppImage, `.deb`, `.rpm`, pacman, `.tar.gz` and Flatpak for x64 and arm64, Snap for x64) and each one is
checked when it is built. The app inside is started once on its own platform before it is published (the
Flatpak and the Snap themselves are built and checked, but not yet started on a real system). They have
**not been tested on real hardware yet**: the maintainer tests them live after the macOS version is stable.

**macOS builds** exist for Apple silicon (arm64), Intel (x64) and as one **universal** app for both
(`.dmg` and `.zip`).

- Windows may need a WinUSB driver for the programmer (the driver installed by the vendor software
  should work; otherwise install one with [Zadig](https://zadig.akeo.ie/)).
- Linux needs a udev rule so that your user may access the programmer. The `.deb`, `.rpm` and pacman
  packages install it; for the AppImage, the `.tar.gz`, the Flatpak and the Snap install
  [`packaging/linux/60-t48-programmer.rules`](packaging/linux/60-t48-programmer.rules) on the host.
- **Flatpak:** `flatpak install --user ./T48-Pro-Programmer-<version>-linux-<arch>.flatpak`. It may use USB devices
  (`--device=all`), your Documents folder (for backups) and the network (update check) and nothing else.
- **Snap:** `sudo snap install --dangerous ./T48-Pro-Programmer-<version>-linux-amd64.snap`, then allow USB access
  once with `sudo snap connect t48-pro-programmer:raw-usb`.

## Quick start

1. Plug in the T48 with USB. The header shows **T48 connected**. If it does not, the app says why
   (for example another program is using the programmer).
2. Search your chip and select it. Compare the **insertion graphic** with your socket: pin 1 marker,
   lever, position.
3. Insert the chip, close the lever, then use **Read chip**, or **Open file…** followed by
   **Write file to chip** / **Verify against file**.

The complete walkthrough is in the [User guide](docs/user-guide.md).

## Command line

```sh
t48 chips 24lc64                          # search the chip list
t48 info                                  # programmer information
t48 read  --chip "MICROCHIP memory/24LC64" --out dump.bin
t48 write --chip "MICROCHIP memory/24LC64" --in dump.bin --backup-dir ./backups
t48 verify --chip "MICROCHIP memory/24LC64" --in dump.bin
t48 write ... --dry-run --json            # check everything, write nothing, machine-readable result
```

(From a source checkout, run it as `node packages/cli/bin/t48.js ...`, see the [CLI reference](docs/cli.md#running-from-a-source-checkout).)

All commands accept `--json` (one JSON object on stdout) and return stable exit codes, so other
programs can drive the programmer. Add `--simulator` to try everything without hardware.
Details: [CLI reference](docs/cli.md).

## Privacy

The only network access is the optional update check: once a day the app asks the public GitHub
Releases API whether a newer version exists. It sends a generic client name and nothing about you or
your computer, and you can switch it off in the settings. Chip data and dumps never leave your computer.

## Build from source

Requires Node.js 24 and a Git that supports the SHA-256 object format (Git 2.42 or newer).

```sh
git clone https://github.com/Ujap1994/T48-Pro-Programmer.git
cd T48-Pro-Programmer
npm ci
node node_modules/electron/install.js     # npm 11 does not run Electron's install script
npm test                                  # unit and integration tests
npm run test:e2e                          # end-to-end tests of the desktop app (simulator)
npm run dev -w @t48/app                   # start the app in development mode
```

Add `T48_SIMULATOR=1` to run the app against the simulator instead of real hardware.
More in [CONTRIBUTING](CONTRIBUTING.md).

## Project documents

[User guide](docs/user-guide.md) · [CLI reference](docs/cli.md) · [Safety](docs/safety.md) ·
[Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) ·
[Design](docs/superpowers/specs/2026-12-19-t48-programmer-design.md) ·
[Hardware findings](docs/hardware/phase0-findings.md)

Tutorial videos are planned for a later release.

## License and credits

Licensed under the **GNU General Public License v3.0 or later**, see [LICENSE](LICENSE) and
[NOTICE](NOTICE). The T48 protocol knowledge and the chip database are derived from the
open-source **[minipro](https://gitlab.com/DavidGriffith/minipro)** project. Thank you to its authors
and contributors.
