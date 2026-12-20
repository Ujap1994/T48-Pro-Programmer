# Reads of every readable chip, against the reference tool

`tools/chipdb/read-compare.ts <workdir>` asks the reference tool (minipro, the revision of the other traces, with its
USB layer replaced by `minipro-fake-usb.c`; build it with `tools/trace/begin-reference.sh <workdir> <out.txt>`) to
read a chip, records every request it sends, and compares them with the requests our `readChip` sends for the same
chip (against the simulator, which answers the chip's own ID). No programmer is involved on either side.

* default: a **stratified sample** (every protocol / has-an-ID / block size combination: the smallest and the largest
  chip up to 2 MiB of each), compared request by request over the **whole read**. `--fixture <file>` writes the
  sample's digests (count, SHA-256 of all requests, the first 8 and the last 2) for
  `packages/core/test/t48/read-reference.test.ts`.
* `--all`: **every** readable chip the reference can be asked for by name (the first entry of a name, 14,057 chips),
  compared over the **first 24 requests**: version, power-up, the chip-ID check and the first blocks. That is where
  the families differ; after that the loop repeats.

Result (2026-12-20): all chips send exactly the reference's requests. The comparison found, and the code now follows:

* **Word addressing.** For 16-bit memories (flag `0x2000`) the reference gives the programmer the address in *words*
  (the byte address halved). Without this a read would have returned the wrong blocks, silently.
* **The ID flag.** Whether a chip is asked for its ID is decided by flag `0x20`, not by a non-zero ID (the database
  agrees for every readable chip today, and a test keeps it that way).
* **The data offset.** Chips with flag `0x1000` (some microcontrollers) start reading at their page size.
* **A second memory area.** Five I²C chips (`AT24RF08A/B/C`, `PCA24S08`) have user data that the reference reads
  after the main area. This version reads the main area only, so they are *listed* again, not experimental.
* **Entries the reference cannot load** (`AT28C256E` and its two package variants fail its XML parser) stay listed.

Memories that carry extra data memory (OTP, security registers: `dataSize` or `dataSize2` above 0, `READ_DATA` /
`READ_USER` requests), memories above 64 MiB, and every other chip type stay *listed*. Writing is not covered here: it
needs real chips.

What this proves and what it does not: for the chips above the request sequence of a read is what the reference tool
sends. It does **not** prove that the chip is read correctly (that needs the chip), and the replies come from a
model.
