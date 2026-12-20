# Diagnostics — design addendum

Addendum to [the main design](2026-12-19-t48-programmer-design.md) (Phase 4). Target release: **0.4.0**.
The maintainer asked for a diagnostics page with self-test, over-current status, measured voltages and a ZIF pin
monitor, and said to continue with everything that is needed; the questions are settled by the rulings below.

## Why

When a write fails, the cause is often not the chip: a weak USB port, a bent pin, a bridge on an adapter, a
broken programmer. Today the app can only say "lost contact" or "over-current". A diagnostics page lets the user
**look** instead of guess, and it is the foundation for the contact / orientation check that the roadmap still
lacks (that check must be designed from measurements; this page is where the measurements come from).

## What the device does (measured, not assumed — 2026-12-20, firmware 00.1.35, USB 2.0)

| Command | Cost | Notes |
|---|---|---|
| `0x33` measure voltages (24-byte reply) | **30.6 ms**, very constant (p95 30.8 ms) | VPP, USB, VCC, VCCIO rails. USB read 4.94 V (version query: 4.95 V). **At idle the rails are not 0 V**: VPP 11.21 V, VCC 3.39 V, VCCIO 3.27 V. They are the programmer's internal supply rails, not voltages at the chip. |
| `0x35` read pins (48-byte reply) | **0.22 ms** | 56 bits from byte 8 (ZIF 1–48 plus 8 ICSP/J pins); byte 1 is the over-current flag (0 at idle). With the drivers in their start state every pin reads 0. |
| `0x2D` reset pin drivers, `0x31` pull-ups, `0x32` pull-downs | one write each | Resistors only; nothing is driven. |
| `0x2E/2F/30/36`, `0x1B/1C` | one write each | VCC / VPP / GND pin drivers, pin outputs, rail voltages: **these drive the pins**. Only the self-test uses them. |

## Goals

- **Live view** (Diagnostics tab): the four supply rails and the 48 ZIF pins (plus ICSP), refreshed while the tab is
  open and *Live* is on; the over-current flag; programmer facts (firmware, USB speed, USB voltage).
- **Pin scan:** pull-down sample, pull-up sample, then classify every pin: *follows* the pull (normal), *held low*,
  *held high*. Stuck pins point to a short, a bridge or a driven circuit.
- **Self-test** (empty socket only): the reference tool's hardware check, ported: every VPP, VCC and GND pin
  driver, logic 0 and 1 on every pin, and the VPP / VCC over-current protection.
- **CLI:** `t48 diag` and `t48 selftest --socket-empty`, JSON output.

## Non-goals

- **No contact or orientation verdict.** The pin scan says what the pins do, never "chip inserted correctly". That
  stays "not checked" until a measured method exists.
- No change of rail voltages by the user, no manual pin driving, no firmware access.
- No logic-IC tester, no chip ID detection (later Phase 4 items).

## Approaches considered

| | Live view | Self-test |
|---|---|---|
| A | Open and close the programmer for every sample | One command sequence per button |
| **B (chosen)** | **Hold the programmer open while *Live* is on, one session, jobs are refused meanwhile** | **Same, plus a hard guard: refuses unless the socket is confirmed empty** |
| C | Background polling like the device probe | Run automatically on connect |

*Live view:* opening the programmer costs a version query and a claim; at 5 Hz that is wasteful and races other
programs. One session is cheap (0.22 ms per pin read) and ends at once when the tab is left or a job starts.
*Self-test:* automatic runs would drive voltages onto pins with a chip inserted. Never.

## Rulings

1. **Passive by default.** Live view uses only `0x33` and `0x35`. Pull modes (`0x31`/`0x32`) are an explicit choice
   and are labelled "resistors only; nothing is driven". Every session ends with `0x2D` (reset pin drivers).
2. **Poll rates from the measurement:** pins 5 Hz, voltages 1 Hz (never faster than the 30 ms conversion).
3. **Only the USB voltage is judged:** 4.75–5.25 V ok, 4.5–4.75 V low (warning: weak port, hub or cable), below
   4.5 V bad, above 5.5 V high. The other rails are shown as measured with the note that they are internal rails.
4. **The device lock is shared.** A diagnostics session counts as a job: a job request while Live runs is refused
   (`JOB_BUSY`), leaving the tab stops Live, closing the window cancels it.
5. **Self-test guards.** The core function throws unless called with `socketEmpty: true`; the app asks for a
   confirmation with a checkbox ("The socket is empty"); the CLI needs `--socket-empty`; a running chip job blocks
   it. It always ends with `0x2D`, also on error or cancel. Over-current while testing a pin driver aborts the test
   and ends the transaction, as in the reference tool.
6. **Honest status.** The self-test is labelled *Experimental* until its command sequence has been compared byte
   for byte with the reference tool's recorded traffic and run on a real programmer.
7. Reports contain no serial number or other identifier.
