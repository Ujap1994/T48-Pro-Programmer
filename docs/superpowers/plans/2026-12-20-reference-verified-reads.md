# Reference-verified reads of more memory families (0.5.0) — plan

**Goal:** Let the app *read* memory chips of the families whose read request sequence is identical to the reference
tool's, and make the chip-ID check real. Writing stays limited to what is verified (I²C 24Cxx).

**Evidence (2026-12-20, `tools/trace/`, no hardware):** minipro built against a fake USB layer:
- our BEGIN message equals the reference's for 29,191 of 29,735 chips (done, `feat/reference-verified-begin`);
- for every sampled memory/SRAM protocol the reference read is either `VERSION BEGIN STATUS [READ STATUS]×N END`
  (our loop) or, for chips with a chip ID, `… BEGIN STATUS READID END` first (the ID check) and then the same;
- chips with extra data memory (`dataSize` or `dataSize2` > 0: OTP / security registers) read more (`READ_DATA` /
  `READ_USER`): left out until their sequence is verified.

**Rulings:**
1. Support levels keep their meaning. New: `ChipEntry.canRead` / `canWrite`. A chip whose read sequence is
   verified (type memory or SRAM, protocol in the verified set, no extra data memory, sane sizes) is
   **trace-verified, read-only**. I²C 24Cxx stay as they are (read + write). Everything else stays *listed*.
2. **Chip ID** (for chips with `chipId ≠ 0`): `BEGIN, STATUS, READID, END`, compare as the reference does
   (types 1, 2, 5 exact; type 3 ignoring the low 5 revision bits; type 4 (PIC) is not used for memories). A mismatch
   refuses (`CHIP_ID_MISMATCH`, names expected and found). Reads and writes both check; a write's pre-flight does it once
   (the backup read then skips it). `--ignore-chip-id` on the CLI (`-y` of the reference) lets a read continue.
3. Writes of read-only families are refused in the core (`UnsupportedChipError`), the pre-flight and the UI.
4. The simulator answers READID for the chip that is "inserted" (`insert(chip)` on the simulated transport; the app calls
   it when the transport offers it), so the simulator flows work for every family.
5. Digests, not full sequences, are stored as fixtures (count + SHA-256 + first requests), made by
   `tools/chipdb/read-reference.ts`.

## Tasks
- [ ] Task 1: chip ID (device, check, error, pre-flight, simulator).
- [ ] Task 2: capabilities `canRead` / `canWrite` + ops assertions.
- [ ] Task 3: read-sequence reference fixtures + test.
- [ ] Task 4: app and CLI (buttons, texts, `--ignore-chip-id`), E2E.
- [ ] Task 5: docs, changelog, roadmap, version 0.5.0, release, install.
