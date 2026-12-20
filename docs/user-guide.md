# User guide

This guide walks through every function of the app. Screenshots come from the built-in simulator.

- [1. Connecting the programmer](#1-connecting-the-programmer)
- [2. Choosing a chip](#2-choosing-a-chip)
- [3. Inserting the chip](#3-inserting-the-chip)
- [4. Reading a chip](#4-reading-a-chip)
- [5. Writing and verifying](#5-writing-and-verifying)
- [6. The hex view](#6-the-hex-view)
- [7. Settings and language](#7-settings-and-language)
- [8. Updates](#8-updates)
- [9. Trying it without hardware](#9-trying-it-without-hardware)
- [10. When something goes wrong](#10-when-something-goes-wrong)
- [11. The hex editor](#11-the-hex-editor)
- [12. File formats](#12-file-formats)
- [13. Compare and checksums](#13-compare-and-checksums)
- [14. The programmer's calculator](#14-the-programmers-calculator)
- [15. The register view](#15-the-register-view)
- [16. Dump history](#16-dump-history)
- [17. Profiles](#17-profiles)
- [18. Favourites and recents](#18-favourites-and-recents)
- [19. Diagnostics](#19-diagnostics)

## 1. Connecting the programmer

Plug in the T48 with a USB cable. The top right of the window shows the state:

- **T48 connected**, with its firmware version: ready.
- **T48 in use by another program**: the programmer is there, but another program (the vendor tool, or
  `minipro`) holds its USB interface. Close it and press **Check again**.
- **No T48 found**, with a hint. The usual cause: the cable is not plugged in.

The app only talks to the programmer while a job runs, so you can keep other programs installed.

## 2. Choosing a chip

The left panel lists the chips the T48 supports. Type part of the name, for example `24LC64`, and
narrow the list with **Manufacturer**, **Package** and **Support**.

![Chip picker and details](img/01-main.png)

Each chip carries a **support badge** (hardware-verified, trace-verified, experimental, listed only).
Read it before writing: the lower the level, the more careful you should be. See
[how much to trust a chip](../README.md#how-much-to-trust-a-chip).

Star a chip to keep it handy, and switch the list between **All**, **Favourites** and **Recent**, see
[section 18](#18-favourites-and-recents).

A plain name (such as `24LC64`) exists for several manufacturers. Pick the entry of your
manufacturer, or the one your chip's markings match. In the command line the full id
`MICROCHIP memory/24LC64` removes any doubt.

## 3. Inserting the chip

The **How to insert the chip** graphic on the right shows the ZIF socket, the lever, and the chip with
**pin 1** marked. Open the lever and insert the chip at the **lower end of the socket**, away from the
lever, with the **notch and pin 1 at that end** (pin 1 is the bottom right pin). Then close the lever.
This is the same convention as the IC symbol printed next to the socket on the programmer.

- **DIP chips** go straight into the socket.
- **Surface-mount chips** (SOIC, TSSOP, ...) need an adapter or the ISP connector. The graphic
  says so instead of drawing a socket position.

![Surface-mount packages need an adapter](img/08-adapter-package.png)

> The placement is confirmed on the real programmer for **DIP8** chips. For other packages the graphic
> uses the same rule but shows an amber note *"Placement not verified"* until it is confirmed. Always
> compare it with the markings printed on your programmer.

## 4. Reading a chip

Select the chip and press **Read chip**. A progress bar shows the work, and **Cancel** stops it
safely (the chip is powered down). The result appears in the hex view, and **Save as…** stores it in a file.
Every read is also kept in the [dump history](#16-dump-history) automatically.

**Chip ID.** Many memories (flash, EPROM, SPI flash) report an ID. Before such a chip is read, the app powers it up
for a moment and compares the ID with the selected chip, as the reference tool does. If another chip (or none) is in
the socket, nothing is read and the message names both IDs, for example *expected 0xBFC4, found 0x0000*. Check the
chip and its insertion graphic. If you are sure (a database entry can be wrong), **Read anyway (ignore the chip ID)**
reads regardless; this is only offered for reading, never for writing.

![The wrong chip in the socket: nothing is read, both IDs are named](img/19-chip-id-mismatch.png)

**Read-only chips.** A chip with the badge *Trace-verified* can be read and verified against a file, but not written:
the write button says so. Reading does not change the chip, but remember that its request sequence was only compared
with the reference tool, not tested on a real chip yet. A chip that is *Listed only* cannot be read either.

![A read-only chip after a read: Write is disabled, Verify is available](img/18-read-only-chip.png)

![Reading a chip](img/02-read-hex.png)

## 5. Writing and verifying

1. **Open file…** loads a file. Its size must match the chip exactly. If it does not, the app says
   so and the write buttons stay disabled.
2. **Write file to chip** asks for confirmation.

![Confirmation before writing](img/03-write-confirm.png)

3. The app checks, saves a **backup of the current contents**, writes, and verifies. The result lists
   every safety check, including those that were **not** performed.

![Safety checks after a write](img/04-safety-checks.png)

**Verify against file** compares the chip with the loaded file at any time.
The backup folder is shown in the settings. Details: [Safety](safety.md).

## 6. The hex view

The **Data** panel shows the current buffer (a chip you read, or a file you opened): offset, 16 bytes
per row in hexadecimal, and the printable characters. It only draws the rows you see, so large
dumps stay smooth. `00` and `ff` bytes are dimmed so real data stands out.

## 7. Settings and language

The gear icon opens the settings:

- **Language**: *System language*, *English* or *Deutsch*. It changes immediately, no restart.
- **Check for new versions**: on by default; see below.
- **Reads to keep**: how many of your latest reads the [history](#16-dump-history) keeps (default 50;
  `0` = reads are not saved). Backups before writes and dumps with a note are never deleted automatically.
- The backup folder (it is also the history folder), the version, the license and the **disclaimer**.

![Settings](img/05-settings.png)

![German interface](img/07-german.png)

## 8. Updates

Once a day the app asks GitHub whether a newer version exists. If it does, a dialog shows the
version and its release notes with three choices:

- **Cancel**: close the dialog; you are asked again next time.
- **Download**: opens the release page in your browser. **Nothing is installed automatically.**
- **Skip this version**: never ask about this version again (a later version is offered).

![Update notification](img/06-update.png)

Switch the check off in the settings if you prefer.

## 9. Trying it without hardware

Start the app with the simulator to explore everything without a programmer:

```sh
T48_SIMULATOR=1 npm run dev -w @t48/app          # from a source checkout
```

The header shows a **Simulator** tag. The simulator is a virtual T48 with a blank 24LC64 and keeps
its contents while the app runs.

## 10. When something goes wrong

| Message | What to do |
|---------|------------|
| *T48 in use by another program* / *The programmer is in use by another program* | Close the vendor tool or `minipro`, then **Check again** |
| *Access to the programmer was denied* | Windows: install a WinUSB driver. Linux: install the [udev rule](../packaging/linux/60-t48-programmer.rules) on the host (also for Flatpak and Snap; a Snap needs `sudo snap connect t48-pro-programmer:raw-usb` once) |
| *Lost contact with the programmer* | Check the cable; the chip was powered down. A half-written chip must be written again; your backup is in the backup folder |
| *The programmer reported over-current* | The chip was powered down. Check the chip, its orientation and the insertion graphic |
| *The chip in the socket is not the selected one* | The ID of the chip does not match. Check the chip and its orientation; **Read anyway** is available for reads when you are sure |
| *The file has N bytes, but this chip holds M bytes* | Use a file of exactly the chip size |

Every error message has a **Details** section with the technical text, useful for bug reports
(it contains no serial numbers or personal data).

## 11. The hex editor

The **Editor** tab works on the data you read from a chip or opened from a file. The same data is what
**Write file to chip** and **Verify against file** use, so you can fix a byte and write it back.

![Hex editor](img/09-editor.png)

- **Move and select:** click a byte, or use the arrow keys, Home/End and Page Up/Down. Hold Shift (or drag)
  to select a range.
- **Type:** in *Hex* mode type two hexadecimal digits per byte; in *ASCII* mode type characters. The length
  of the data never changes, so there is no insert or delete.
- **Undo and redo:** `Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z` (or `Ctrl+Y`). Undo restores the exact bytes.
  Changed bytes are shown in orange, and the tab shows a dot while there are unsaved changes.
- **Find and replace** (`Ctrl/Cmd+F`): search hex bytes (`DE AD ?? EF`, where `??` matches any byte) or text.
  **Replace all** needs a replacement of the *same length*, because the data size is fixed; it is one undo step.
- **Go to** (`Ctrl/Cmd+G`): jump to an offset (`0x1F40` or decimal).
- **Fill:** fills the selection with a repeated pattern.
- **Bookmarks** (`Ctrl/Cmd+B`): mark offsets and jump back to them.
- **Data inspector:** the bytes at the cursor as 8/16/32/64-bit integers (both byte orders), floats and ASCII.

If you open a file or read a chip while there are unsaved edits, the app asks before discarding them.

## 12. File formats

**Open file…** recognizes **binary**, **Intel HEX** (`.hex`) and **Motorola S-record** (`.srec`, `.s19`)
automatically. HEX and S-record files are placed at their addresses, and gaps are filled with `0xFF`.
A damaged file is refused with the line number (bad checksum, odd number of digits, missing end record,
overlapping records), never half-loaded.

**Save as…** writes binary, Intel HEX or S-record. Saving clears the "modified" marker.

## 13. Compare and checksums

![Compare with the original](img/12-compare.png)

**Compare** shows what differs, either from the original (your own edits) or from another file, with the
number of differing bytes and ranges, highlighting in the editor and *Next / Previous difference*.

**Checksums** calculates CRC-8/16/32 variants, simple sums, MD5, SHA-1 and SHA-256 for the whole data or
for the selection. Press **Calculate**, then copy a value.

## 14. The programmer's calculator

![Programmer's calculator](img/10-calculator.png)

Type an expression such as `0xFF & (1 << 4)`, `rol(0x81, 1)` or `'A' + 1`. Numbers can be decimal,
`0x` hex, `0b` binary, `0o` octal or a character in quotes. Operators: `+ - * / % & | ^ ~ << >>` and
parentheses; functions: `rol`, `ror`, `swap`, `bcd`, `unbcd`.

Choose the **width** (8 to 64 bit), **signed** or unsigned and the **byte order**. The result is shown as
decimal, hexadecimal, binary, octal, ASCII, BCD, bytes and byte-swapped value. In the **bit grid** click
a bit to toggle it. The calculator never evaluates program code. Invalid input shows an error and
division by zero is refused.

The last section turns a date and time into the seven **DS1307 time registers** (BCD, weekday 1 to 7),
for programming an RTC.

## 15. The register view

![Register view](img/11-registers.png)

Pick a device and a register, enter a value (or load a byte from the editor data) and see the register bit
by bit with the meaning of each field. The **display settings** (number base, bits per group, bit order,
field names, reserved bits) are remembered.

The bundled register descriptions (DS1307, DS3231) were entered from datasheets and are marked
**not verified**. More devices can be added as small JSON files, see
[`data/registers/README.md`](../data/registers/README.md).

## 16. Dump history

Every **read** and every **automatic backup before a write** is kept, so an earlier state of a chip can always
be found again. The **History** tab lists them, newest first:

![Dump history](img/13-history.png)

Each row shows the time, the chip, whether it is a **Read** or a **Backup**, the size, the first eight digits
of its SHA-256 checksum, and a **note** you can type (saved when you leave the field). Per dump:

- **Open in editor** loads it into the [hex editor](#11-the-hex-editor).
- **Restore…** writes it back: the app loads the dump, selects its chip and opens the **normal write
  confirmation**. After you confirm, the usual steps follow: safety checks, a new backup of what is on the chip
  now, write, verification. There is no shortcut. It is disabled for older backups that do not say which chip
  they came from (open those in the editor instead) and for dumps whose file is gone (shown as **Missing**).
- **Save as…** stores a copy where you choose. **Show in folder** reveals the file.
- **Delete…** asks first; for a backup it also warns that the earlier state of the chip cannot be restored without it.

**Compare:** tick two dumps and press **Compare**, or tick one dump to compare it with the data currently in
the editor. The result says whether they are identical, or how many bytes differ in how many ranges and where
the first difference is.

What is kept, and for how long: [Safety](safety.md#what-is-kept-and-what-is-never-deleted). In short, reads
are kept up to the number set in the settings (default 50), **backups and dumps with a note are never deleted
automatically**, and reading the same unchanged chip again does not create another copy.

## 17. Profiles

A **profile** remembers a *chip*, an *action* and, for writing and verifying, a *file*, so a job you repeat
(for example programming the same firmware into one chip after the other) takes one click.

![Profiles](img/14-profiles.png)

**Creating one.** Select the chip on the Chip tab, then press **New profile…** (or **Save as profile…** on the
Chip tab, which offers the data currently in the editor). Give it a name and choose the action:

- **Write file to chip** and **Verify against file** need an image file: *Choose a file…*, or *Current editor
  data*, which asks where to save it and then uses that file.
- **Read chip** needs no file; the dump goes to the history.

A chip this version cannot program yet (support level *Listed only*) cannot get a profile, and the file must
have exactly the size of the chip.

**Running one.** **Run** selects the chip, loads the file into the editor and then does exactly what you would
do by hand. A **write** profile opens the normal confirmation (naming the profile) and makes its automatic
backup first; a **verify** or **read** profile starts directly. The row remembers whether the last run
succeeded.

**Changed or missing files.** The profile stores the file's path, size and SHA-256 checksum. The list shows:

- **File unchanged**: it is what the profile was saved with.
- **File changed**: for example because you rebuilt the firmware. **Run** asks whether to use the file as it
  is now; *Cancel* writes nothing. *Use new file* (also in the row) accepts the change and updates the checksum.
- **File missing**: **Run** is disabled; **Choose file…** points the profile to the new location.

A profile can **never** switch a safety check off. Deleting a profile keeps its image file.

**On the command line.** Profile files are plain JSON; the Profiles tab shows where they are (on macOS by
default `~/Library/Application Support/T48 Pro Programmer/profiles`). `t48 job
<file>` runs one without the app, with the same rules (see the [CLI reference](cli.md#profiles-t48-job)).

## 18. Favourites and recents

With almost 30,000 chips in the list, the chips you use should be one click away.

![Favourites](img/15-favourites.png)

- The **star** next to a chip (and next to its name in the details) adds it to your **Favourites**.
- **Recent** lists the chips you last read, wrote or verified (the latest twelve).
- The switch above the list chooses between **All**, **Favourites** and **Recent**; the search box narrows the
  chosen list. Favourites and recents are remembered between runs.

## 19. Diagnostics

When a write fails, the cause is not always the chip: a weak USB port, a bent pin, a bridge on an adapter, a
broken programmer. The **Diagnostics** tab lets you look instead of guess.

![Diagnostics](img/16-diagnostics.png)

**Live view.** Press **Start live view**. The programmer stays open while the tab is open: the pins are read about
five times a second and the voltages about once a second. Leaving the tab ends the live view (the programmer is then
free for jobs again). It only reads.

- **USB supply** is judged: 4.75–5.25 V is *Good*, 4.5–4.75 V *Low*, below 4.5 V *Too low*. A low value (weak
  port, passive hub, long cable) can make writes fail: try another port or a powered hub.
- **VPP, VCC and VCCIO** are the programmer's *internal supply rails* as measured. They are not the voltage at the
  chip and their idle values vary (on the maintainer's device about 11 V, 3.4 V and 3.3 V), so they are shown but not judged.
- **Over-current** shows the programmer's over-current flag.

**Socket pins.** The grid is drawn like the socket: pins 1–24 run up the right column (the chip sits at the lower
end), 25–48 down the left column; the extra pins on the right belong to the ICSP connectors (52, 54 and 56 have no
I/O line). Green means the pin reads *high*. With **As is** nothing is connected to the pins (they read low; only reads are sent). **Pull-down** and
**Pull-up** connect weak resistors to every pin so that a floating pin follows. No pin is driven, but with a chip in
the socket the resistors let a weak current flow through its pins. The reference tool does the same while reading some
chips, but it has **not been measured on this programmer** yet: with a chip inserted, use the pulls and the scan only
if you accept that ([Safety](safety.md#diagnostics-and-the-self-test)).

**Scan pins** samples the pins with a pull-down and with a pull-up and marks every pin that does **not** follow
(*held low*, *held high*, *unstable*): it is held by something, such as a short, a solder bridge or a driven circuit.
**This is not a contact test.** It shows what the pins do, not whether a chip sits correctly. The contact and
orientation check is still *not checked* (see [Safety](safety.md)).

**Self-test** *(experimental)*. The programmer's own hardware check: every VPP, VCC and GND pin driver, logic 0 and
1 on every pin, and the over-current protection.

![Self-test](img/17-selftest.png)

> [!WARNING]
> The self-test connects the programmer's supply voltages to **every pin of the socket**. **Remove any chip and
> any adapter first.** The dialog only enables *Run self-test* after you tick *The socket is empty*.

The result lists failed checks first. If the programmer reports over-current while a pin is tested, the test stops at
once and shows what was checked before. The self-test sends exactly the requests of the reference tool and was run on
one real T48 (it passed, and the programmer answered exactly as it did to the reference tool). That is one device and
one run, so treat a failure as a hint to look, not as a verdict.

On the command line: `t48 diag` and `t48 selftest --socket-empty`, see the [CLI reference](cli.md#diagnostics-t48-diag-and-t48-selftest).

