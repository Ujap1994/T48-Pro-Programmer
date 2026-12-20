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

## 1. Connecting the programmer

Plug in the T48 with a USB cable. The top right of the window shows the state:

- **T48 connected**, with its firmware version: ready.
- **No T48 found**, with a hint. The usual causes: the cable is not plugged in, or another program
  (the vendor tool, or `minipro`) is using the programmer. Close it and press **Check again**.

The app only talks to the programmer while a job runs, so you can keep other programs installed.

## 2. Choosing a chip

The left panel lists the chips the T48 supports. Type part of the name, for example `24LC64`, and
narrow the list with **Manufacturer**, **Package** and **Support**.

![Chip picker and details](img/01-main.png)

Each chip carries a **support badge** (hardware-verified, trace-verified, experimental, listed only).
Read it before writing: the lower the level, the more careful you should be. See
[how much to trust a chip](../README.md#how-much-to-trust-a-chip).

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
- The backup folder, the version, the license and the **disclaimer**.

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
| *The programmer is in use by another program* | Close the vendor tool or `minipro`, then **Check again** |
| *Access to the programmer was denied* | Windows: install a WinUSB driver. Linux: install the [udev rule](../packaging/linux/60-t48-programmer.rules) |
| *Lost contact with the programmer* | Check the cable; the chip was powered down. A half-written chip must be written again; your backup is in the backup folder |
| *The programmer reported over-current* | The chip was powered down. Check the chip, its orientation and the insertion graphic |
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
