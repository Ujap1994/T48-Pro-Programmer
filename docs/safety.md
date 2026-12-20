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

## What is kept, and what is never deleted

Every dump the app makes is kept in the backup folder and listed in the **History** tab: the automatic
backups before writes and the data of your reads. Next to each `<name>.bin` is a small `<name>.json` file
with the chip, the time, the size, the SHA-256 and your note (it never contains a path).

- **Backups before writes are never deleted by the app.** Neither are dumps you added a note to. You can
  delete them yourself in the History tab, which asks first (and warns when it is a backup).
- Reads are kept automatically, the newest 50 by default (also limited to 1 GiB together). Only the
  oldest reads without a note are removed beyond that. The setting can turn it off (`0`).
- An unchanged re-read of a chip is not stored twice.
- If a read cannot be added to the history (full disk, folder not writable), you still get the data and a
  message says so. If the **backup before a write** cannot be saved, the write does not start.
- **Restoring** a dump uses the same path as any write: confirmation, safety checks, a new backup, write,
  verification. There is no shortcut.

**Profiles** only point to a file (path, size, SHA-256). If the file changed since the profile was saved, the app
(and `t48 job`) refuses to use it until you say so; a profile cannot disable any safety check, and a chip that
cannot be programmed yet is refused.

## Diagnostics and the self-test

The **live view** reads the supply rails and the pin levels. With the pull setting **As is** it sends nothing but
these two read requests; that was measured on the real programmer with a chip in the socket (it changed nothing).
**No pin is ever driven** outside the self-test.

The **pull resistors** (*Pull-down*, *Pull-up*, and the **pin scan**, which uses both) connect a weak resistor from
every pin to a supply or to ground. With a chip in the socket that lets a small current flow through the pins of an
unpowered chip (its protection diodes). The reference tool (minipro) switches the same resistors while it reads
some chips, with the chip inserted and powered, so this is a normal operation of the programmer. But it has **not
been measured on this programmer with an unpowered chip inserted**, so treat it as untested: use the pulls and the
scan with a chip in the socket only if you accept that, or with an empty socket.

None of this is a **contact or orientation check**: it shows what the pins do, never whether a chip sits correctly.

The **self-test is different**: it connects the programmer's supply rails (at idle about 11 V on the VPP rail) to
every pin of the socket, one after the other, and even tests the over-current protection by a deliberate short.
That would destroy a chip. So:

- it runs **only after you confirm that the socket is empty** (no chip, no adapter); without the confirmation
  every layer refuses and nothing is sent (the dialog, the main process, the library, `t48 selftest --socket-empty`);
- it cannot start while a chip job or the live view runs, and it always releases all pin drivers at the end, also on
  an error, a cancel or a lost connection;
- over-current while testing a pin stops it at once;
- it sends exactly the reference tool's requests, and it has been run on **one** real T48 with an empty socket (it
  passed, and the programmer answered exactly as it did to the reference tool). That is one device and one run, so
  treat the self-test as *experimental* until more people have run it.

## The safety checks

| Check | What it does | Status |
|-------|--------------|--------|
| Programmer | Firmware version is known. A firmware that was never tested with the app produces a note; the programmer's firmware is **never changed** | Done |
| Chip support | Shows the support level. *Listed only* chips are refused; *experimental* and *trace-verified* chips produce a warning; a chip that can only be read is refused for writing | Done |
| **Over-current** | Read **immediately after** the chip is powered up, and after every block. If the programmer reports over-current, the chip is powered down at once and the job stops | Done |
| **Pin contacts** | Whether every pin makes contact | **Not available yet** |
| **Orientation** | Whether the chip sits the right way round | **Not available yet** |
| **Chip ID** | For a chip that has an ID: powers it up for a moment, reads its ID and compares it with the selected chip, exactly as the reference tool does. A mismatch (or an empty socket) stops the job before anything is read or written; for **writing** `--force` does not override it. A read can be told to continue anyway (the reference tool's `-y`) | Done (24Cxx chips have no ID and skip it) |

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
