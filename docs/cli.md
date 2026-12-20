# Command line reference

```
t48 <command> [options]
```

The CLI uses the same engine as the app. It is meant for scripts and for other programs.

## Commands

| Command | Purpose |
|---------|---------|
| `t48 devices` | List connected programmers |
| `t48 info` | Show model, firmware and USB details of the programmer |
| `t48 chips <query>` | Search the chip list. Filters: `--manufacturer`, `--type`, `--package`, `--support`, `--limit N` |
| `t48 read --chip <id> --out <file>` | Read the whole chip into a file. Works for every chip that is *experimental*, *trace-verified* or *hardware-verified* (see below) |
| `t48 write --chip <id> --in <file>` | Write a file to a chip: safety checks, automatic backup, write, verify |
| `t48 verify --chip <id> --in <file>` | Compare a chip with a file |
| `t48 diag` | Read the programmer's supply rails and the level of every pin. Drives no pin: `--pulls none\|up\|down` switches pull resistors, `--scan` samples pull-down and pull-up and names stuck pins (see [Diagnostics](#diagnostics-t48-diag-and-t48-selftest)) |
| `t48 selftest --socket-empty` | The programmer's hardware self-test. **Drives voltages onto every pin: only with an empty socket** |
| `t48 job <profile.json>` | Run a profile that was saved in the app: read, write or verify with the chip and file stored in it (see [Profiles](#profiles-t48-job)) |
| `t48 calc <expression>` | Programmer's calculator. Options: `--bits 8\|16\|32\|64` (default 32), `--signed`. Put `--` before an expression that starts with a minus sign |
| `t48 checksum <file>` | CRC (9 variants), sums, MD5, SHA-1, SHA-256. Choose with `--algo crc32,md5` |
| `t48 diff <a> <b>` | Compare two files. Exit code `5` when they differ; the differing ranges are listed |
| `t48 convert <in> <out>` | Convert between binary, Intel HEX and S-record. The target comes from `--to bin\|ihex\|srec` or the extension (`.bin`, `.hex`, `.srec`, `.s19`); `--start N` sets the start address |

### Choosing the chip

`--chip` takes the full id (`MICROCHIP memory/24LC64`) or a plain name (`24LC64`). A plain name that
exists for several manufacturers is refused with a list of the full ids. Find ids with `t48 chips`.

### `write` options

| Option | Meaning |
|--------|---------|
| `--backup-dir <dir>` | Folder for the automatic backup (default `./t48-backups`) |
| `--dry-run` | Run the safety checks and the size check, write nothing |
| `--force` | Continue although a safety check failed. Cannot make an unsupported chip programmable and does not cover the chip ID |
| `--ignore-chip-id` | Do not compare the chip ID (also for `read` and `verify`) |

### Reading, and the chip ID

`read`, `verify` and `write` compare the chip's ID with the selected chip before they start, **for chips that have an
ID** (most flash, EPROM and SPI memories; 24Cxx chips have none). A mismatch or an empty socket exits with `4` and error
`CHIP_ID_MISMATCH`, whose message names the expected and the found ID; nothing is read or written. `--ignore-chip-id`
skips the comparison (the reference tool's `-y`; for `write` the report shows a warning, and `--force` never covers a
wrong ID). A profile (`t48 job`) cannot be run with `--ignore-chip-id`.

`t48 chips --support trace-verified` lists the chips that can be **read but not written**; `write` refuses them
(exit `4`, "can be read but not written yet").

### Profiles (`t48 job`)

A profile is a small JSON file (`"schema": "t48-profile/1"`) with a chip, an action (`read`, `write` or
`verify`) and, for write and verify, an image file: its path, size and SHA-256 at the time the profile was
saved. The app stores its profiles in the `profiles` folder of its data folder, which the Profiles tab shows
(by default `~/Library/Application Support/T48 Pro Programmer/profiles` on macOS,
`%APPDATA%\T48 Pro Programmer\profiles` on Windows and `~/.config/T48 Pro Programmer/profiles` on Linux). Any such file, or one you write yourself, can be run from
the command line:

```sh
t48 job clock-firmware.json --backup-dir ./backups      # write: checks, backup, write, verify
t48 job check-clock.json                                # verify; exit code 5 on a mismatch
t48 job dump-clock.json --out dump.bin                  # read
```

The same safety rules as `write` apply, and a few more:

- A relative image path is resolved against the folder of the profile file.
- If the image file **changed** since the profile was saved, nothing is written (exit `2`, error code
  `PROFILE_IMAGE_CHANGED`). Run again with `--accept-changed` to use the file as it is now. A **missing** file is
  `PROFILE_IMAGE_MISSING`.
- A profile can **never** switch safety checks off: a profile that contains `force`, and `t48 job … --force`,
  are refused. A chip this version cannot program (`UNSUPPORTED_CHIP`), an unknown chip, and an image of the
  wrong size (`SIZE_MISMATCH`) are refused before the programmer is touched. A broken file is `PROFILE_INVALID`.
- Options: `--out FILE` (required for `read`), `--backup-dir DIR`, `--dry-run` (write profiles), `--accept-changed`,
  `--json`. The JSON result has the fields of `read`, `write` or `verify` plus `profile` (the name) and `action`.

### Diagnostics (`t48 diag` and `t48 selftest`)

`t48 diag` opens the programmer, measures its supply rails and reads every pin once, then releases it. No pin
is driven. `--pulls` and `--scan` switch pull resistors; with a chip in the socket that lets a weak current flow
through its pins and has not been measured on this programmer yet (see [Safety](safety.md#diagnostics-and-the-self-test)). The JSON result has `device` (firmware, USB speed), `rails` (`vpp`, `usb`, `vcc`, `vccio` in volts),
`usb.level` (`ok`, `low`, `bad` or `high`: 4.75–5.25 V is ok, below 4.5 V is bad; only this rail is judged, the
others are internal supplies whose idle values vary), `overcurrent`, `pulls` and `pins` (56 booleans, index 0 =
pin 1). With `--scan` it samples every pin with a pull-down and a pull-up and adds `scan.stuck`: the pins that do
not follow (`held-low`, `held-high` or `unstable`). **A scan is not a contact test**: it shows what the pins do,
not whether a chip sits correctly. Exit codes: `0`, `5` when `--scan` found stuck pins, `6` when the programmer
reports over-current.

`t48 selftest --socket-empty` runs the reference tool's hardware self-test: every VPP, VCC and GND pin driver,
logic 0 and 1 on every pin, and the over-current protection. **It connects supply voltages to every pin of the
socket, so it must only be run with an empty socket (no chip, no adapter).** Without `--socket-empty` it refuses
(exit `2`, error `SELFTEST_REFUSED`) and sends nothing. Exit codes: `0` passed, `5` some checks failed (listed in
`failed`), `6` over-current while testing a pin (the test stops, the JSON error carries the partial `report`). The
self-test is **experimental**: it passed on one real programmer (one device, one run).

### Global options

| Option | Meaning |
|--------|---------|
| `--json` | Print **one JSON object** on stdout (progress and logs go to stderr) |
| `--simulator` | Use the built-in virtual T48 (state lives for one command) |
| `--lang en\|de` | Language of the messages (default: system language) |
| `--quiet` | No progress line |
| `--help` | Show usage |

## Exit codes

| Code | Meaning |
|------|---------|
| `0` | Success |
| `1` | Unexpected error |
| `2` | Usage problem, chip not supported, or data that does not fit the chip |
| `3` | Programmer not found, busy, access denied, or connection lost |
| `4` | A safety check failed, or the chip ID does not match (`CHIP_ID_MISMATCH`) |
| `5` | Verification failed (data differs) |
| `6` | The programmer reported over-current |
| `130` | Cancelled (Ctrl+C) |

## JSON output

Every command prints one object. `ok` tells success; on failure `error.code` is stable:

```json
{ "ok": true, "command": "read", "chip": "MICROCHIP memory/24LC64", "bytes": 8192, "file": "dump.bin" }
```

```json
{ "ok": false, "command": "write", "error": { "code": "INVALID_DATA",
  "message": "The file has 8191 bytes, but 24LC64 holds exactly 8192 bytes (0x2000)." } }
```

Error codes: `USAGE`, `CALC_ERROR`, `FORMAT_ERROR`, `INVALID_DATA`, `UNSUPPORTED_CHIP`, `PROFILE_INVALID`,
`PROFILE_IMAGE_MISSING`, `PROFILE_IMAGE_CHANGED`, `SIZE_MISMATCH`, `UNKNOWN_CHIP`, `DEVICE_NOT_FOUND`, `DEVICE_BUSY`,
`DEVICE_ACCESS`, `DEVICE_LOST`, `TRANSPORT`, `PREFLIGHT_FAILED`, `VERIFY_FAILED`, `OVERCURRENT`,
`ABORTED`, `ERROR`. A failed safety check also carries the `preflight` report.

`write --dry-run --json` returns the report without writing:

```json
{ "ok": true, "command": "write", "dryRun": true, "chip": "MICROCHIP memory/24LC64",
  "bytes": 8192, "preflight": { "ok": true, "checks": [ { "id": "contacts", "status": "skipped", "message": "..." } ] } }
```

Check statuses: `pass`, `warn`, `fail`, `skipped` (not available, **never** a pass) and `deferred`
(checked automatically while the job runs).

## Examples

Back up a chip, then program a second one from the same dump:

```sh
t48 read  --chip "MICROCHIP memory/24LC64" --out golden.bin
# ... swap the chip ...
t48 write --chip "MICROCHIP memory/24LC64" --in golden.bin --backup-dir ./backups
```

A script that reacts to the result:

```sh
if ! t48 write --chip "MICROCHIP memory/24LC64" --in image.bin --json > result.json; then
  echo "failed with exit code $?"; cat result.json
fi
```

Programming an RTC or other devices through the adapter sockets is planned (see the
[Roadmap](../ROADMAP.md)); it depends on measurements of the programmer's pin timing.

The commands `calc`, `checksum`, `diff` and `convert` work on numbers and files and need no programmer.

```sh
t48 calc "0xFF & (1 << 4)"                 # 16
t48 calc --bits 8 --signed --json -- -1    # hex FF
t48 checksum dump.bin --algo crc32,sha256
t48 convert dump.bin dump.hex --start 0x8000
```

## Running from a source checkout

```sh
npm ci
npm run build -w @t48/cli
node packages/cli/bin/t48.js info
```

The chip list is found automatically in a source checkout; otherwise set `T48_CHIPS_FILE` to the
path of `chips.json`.
