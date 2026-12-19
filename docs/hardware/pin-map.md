# Pin map, package and ZIF placement

What the chip database holds, what it does not, and what that means for the
insertion graphics and the safety checks. Source: minipro (GPL-3.0-or-later).

## `package_details` (32 bit)

| Bits | Meaning |
|------|---------|
| 31 | SMD flag |
| 29..24 | Pin count. Values `0x38`, `0x3E`, `0x3F`, `0x3D` are PLCC adapter codes for 20 / 28 / 32 / 44 pins; any value above `0x30` means PLCC |
| 15..8 | ICSP / package code (exact meaning not fully known) |
| 7..0 | Adapter code |

Example, 24LC64: `0x08000b00` -> 8 pins, adapter `0`, code `0x0b`, not SMD.

## `pin_map` (32 bit)

| Bits | Meaning |
|------|---------|
| 7..0 | Value sent to the programmer in BEGIN_TRANSACTION (`msg[7]`). The firmware maps it to ZIF pins |
| 28 / 29 / 30 | Entry limited to T56 / TL866II+ / T48. **No flag set = valid for all** |

Example, 24LC64: `0x0000806b` -> firmware value `0x6B`, valid for all programmers.

Variants of one chip (`24LC64`, `24LC64@SOIC8`, `24LC64@TSSOP8`) share a single
database entry; the package label comes from the `@suffix` of the name.

## What the database does NOT contain

- **ZIF placement.** Which ZIF slots a chip occupies is decided by the
  programmer's firmware from `pin_map` and the packed package value. minipro's
  logic-IC test also addresses *chip* pin indexes, never ZIF positions.
  Insertion graphics therefore need a separate, explicit placement table
  (`data/placement.json`), seeded from vendor documentation and confirmed on
  hardware. Entries are marked `unverified` until then.
- **A contact / orientation test.** minipro has none for the T48
  (`minipro_pin_test` exists only for TL866II+ and T76). What the T48 offers
  are primitives: read ZIF pin levels (`0x35`), pull-ups / pull-downs
  (`0x31` / `0x32`), drive GND / VCC / VPP on a single pin
  (`0x30` / `0x2E` / `0x2F`), measure voltages (`0x33`) and read the over-current
  flag (`0x39`, byte 12). How the vendor software performs its check is not
  documented in open sources.

## Consequences

1. The app never shows a safety check as passed unless it was really performed.
   Checks that are not implemented are reported as **skipped**.
2. A contact / orientation probe will be designed from measurements on the real
   device, passive first, and shipped as *experimental*.
3. Over-current status exists only **after** the programmer applies power
   (BEGIN_TRANSACTION). The app reads it immediately afterwards and ends the
   transaction at once if it is set; the programmer's hardware current limit
   protects the chip in the meantime.
