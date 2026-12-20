# BEGIN_TRANSACTION of every chip, against the reference tool

`tools/trace/begin-reference.sh <workdir> <out.txt>` makes the reference tool (minipro, the revision of the other
traces) print the BEGIN_TRANSACTION message of **every** chip of its T48 database, without a programmer: its USB layer is
replaced by `minipro-fake-usb.c`, and `minipro-database-dump.patch` makes `minipro -l` call the T48 BEGIN builder for
each entry and alias (`MP_DUMP_BEGIN=1`). It takes about ten seconds.

`npx tsx tools/chipdb/begin-compare.ts <out.txt>` compares our `buildBeginTransaction` with it for all chips of
`data/chips.json` (they line up one to one, in the same order) and exits with 1 on a difference that is not known.
`--fixture <file>` writes the sample used by `packages/core/test/t48/begin-reference.test.ts` (969 chips, every
protocol).

Result (2026-12-20): **29,191 of 29,735 chips are byte-identical.** Found and fixed by this comparison: the SPI
protocols `0x03`, `0x04` and `0x0f` carry the clock (`msg[24] = 1`, `msg[28] = 1`, 8 MHz). The 544 NAND chips with
ISP (protocol `0x2d`) differ in the size fields; that belongs to Phase 5.

What this proves and what it does not: the request the app sends to power a chip up is what the reference tool sends
for that database entry. It does **not** prove that the chip works with it (that needs the chip), and the replies come
from a model, not from a device.
