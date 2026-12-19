# Safety

Writing a chip is irreversible. This page explains what the app does to protect your chips and, just
as important, **what it cannot check yet**.

## What happens before every write

1. **Safety checks** (see the table below).
2. **Size check.** The file must have exactly the size of the chip. A file that is too short or too
   long is refused and the message names both sizes.
3. **Automatic backup.** The current contents of the chip are read and saved before anything is
   written, as `<chip>_<date>-<time>.bin` in the backup folder (shown in the settings). A backup is
   never overwritten.
4. **Write**, with the programmer's own verify-while-writing.
5. **Read-back verification** against the file.

If anything fails, the chip is powered down, and the message tells you what happened. The backup stays.

## The safety checks

| Check | What it does | Status |
|-------|--------------|--------|
| Programmer | Firmware version is known. A firmware that was never tested with the app produces a note; the programmer's firmware is **never changed** | Done |
| Chip support | Shows the support level. *Listed only* chips are refused; *experimental* chips produce a warning | Done |
| **Over-current** | Read **immediately after** the chip is powered up, and after every block. If the programmer reports over-current, the chip is powered down at once and the job stops | Done |
| **Pin contacts** | Whether every pin makes contact | **Not available yet** |
| **Orientation** | Whether the chip sits the right way round | **Not available yet** |
| Chip ID | Compares the ID a chip reports with the selected chip | Not available yet (24Cxx chips have no ID) |

### Why contact and orientation are not checked

The official software is reported to check them, but **how it does so is not documented openly**, and
the open-source reference implementation (minipro) has no such check for the T48. The programmer
offers building blocks (reading pin levels, driving single pins), but a check built from them has to
be designed carefully from measurements on a real device: wrong experiments could harm a chip.

Until a measured and verified check exists:

- the app reports these checks as **Not checked**, and never as passed;
- the confirmation dialog before a write repeats this;
- **you** must compare the insertion graphic with your socket and check pin 1. The graphic is confirmed
  on the real programmer for DIP8 chips; for other packages it says *Placement not verified*.

### Why over-current is checked after power-up

The over-current flag only exists once the programmer applies power. The app therefore reads it right
away and ends the transaction at once if it is set. The programmer's hardware current limit protects
the chip in the meantime.

## What is never done

- The programmer's firmware is never flashed or modified.
- The app never holds the programmer while idle. The USB interface is only used while a job runs (or
  for a moment when looking for the programmer), so other programs can use it in between.
- Nothing is installed automatically. The update check only tells you about a new version.

## Tested hardware

Verified so far, on one T48 (firmware `00.1.35`) with one chip: reading, writing and verifying a
**24LC64** EEPROM. Everything else is untested on real hardware, and is labelled accordingly.
See [hardware findings](hardware/phase0-findings.md).
