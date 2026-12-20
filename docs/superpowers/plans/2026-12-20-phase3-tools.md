# Phase 3: Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `v0.2.0`: a programmer's calculator, a full hex editor (edit, undo/redo, search/replace, fill, bookmarks, data inspector), file formats (BIN, Intel HEX, S-record), diff of two buffers, checksums, register views with configurable display, and matching CLI commands.

**Architecture:** All logic is pure TypeScript in `packages/core/src/tools/` (no Node or Electron imports, so the renderer can use it through the subpath export `@t48/core/tools`). The renderer gets tabs (Chip, Editor, Calculator, Registers); the CLI gets thin commands over the same functions.

**Tech Stack:** TypeScript, Vitest, React, Playwright, `@noble/hashes` (MD5, SHA-1, SHA-256).

**Spec:** `docs/superpowers/specs/2026-12-19-t48-programmer-design.md` (Phase 3 and the "Features" list).

## Global Constraints

- English and German UI; every new UI string has both (key parity test exists). Docs, README, changelog: English only.
- No `eval` or `Function`; the calculator uses its own parser. No personal data anywhere.
- Core stays free of Node and Electron imports under `src/tools/`.
- The editor never changes the buffer length; a buffer whose size differs from the chip stays unwritable (existing size check).
- Never publish a release whose pipeline failed; publish successful releases yourself (`gh release edit --draft=false --latest`) after verifying the packaged app.
- Register descriptions are labelled community-contributed and unverified unless checked against a datasheet by a person.

## Review Focus

1. **Large buffers (64 MiB):** the editor must not freeze; search runs in under a second on 8 MiB; undo history stores only changed bytes. (Task 5, 8)
2. **Malformed HEX / S-record files:** bad checksum, odd digit count, missing end record, overlapping records → an error naming the line; never a partial silent import. (Task 3)
3. **Calculator edge cases:** division by zero, overflow wrap-around, shifts of at least the width, `-` of the signed minimum, huge literals, injection attempts. (Task 1)
4. **Unsaved edits:** opening another file or reading a chip over a modified buffer asks first; undo restores exact bytes. (Task 5, 8)
5. **Search/replace:** non-ASCII bytes, wildcards, a replacement of a different length is refused. (Task 5)

---

### Task 1: Number engine and calculator

**Files:** Create `packages/core/src/tools/numbers.ts`, `rtc.ts`; Test `packages/core/test/tools/numbers.test.ts`, `rtc.test.ts`.

**Interfaces:**
- Produces: `type Bits = 8|16|32|64`; `class CalcError extends Error`;
  `parseInteger(text: string): bigint` (decimal, `0x`, `0b`, `0o`, `_` separators, `'A'` character literal, leading `-`);
  `formatInteger(value: bigint, o: { base: 2|8|10|16; bits: Bits; signed: boolean; group?: boolean }): string` (base 10 signed shows a negative number; other bases show the two's-complement pattern, padded to the width for 2 and 16);
  `wrap(value: bigint, bits: Bits, signed: boolean): bigint`;
  `toBytes(value: bigint, bits: Bits, endian: "le"|"be"): Uint8Array`; `fromBytes(bytes: Uint8Array, endian: "le"|"be", signed: boolean): bigint`; `swapEndian(value: bigint, bits: Bits): bigint`;
  `bcdEncode(value: bigint): bigint`, `bcdDecode(value: bigint): bigint` (throws on an invalid nibble);
  `bytesToAscii(bytes): string` (non-printable as `.`), `asciiToBytes(text): Uint8Array` (rejects characters above U+00FF);
  `evaluate(expression: string, o: { bits: Bits; signed: boolean }): bigint` — operators `+ - * / % & | ^ ~ << >>`, parentheses, unary `-`/`~`, functions `rol(v,n)`, `ror(v,n)`, `swap(v)`, `bcd(v)`, `unbcd(v)`; the result is wrapped to the width. In `rtc.ts`: `encodeDs1307Time(date: Date, o?: { hours12?: boolean }): Uint8Array` (7 BCD registers: seconds with CH=0, minutes, hours, weekday 1–7 with Monday=1, date, month, year 00–99) and `decodeDs1307Time(bytes: Uint8Array): { second, minute, hour, weekday, day, month, year: number }`.

- [ ] **Step 1: Failing tests** with these values: `parseInteger("0xFF")=255n`, `"0b1010_1010"=170n`, `"'A'"=65n`, `"-5"=-5n`; `formatInteger(-1n,{base:16,bits:8,signed:true})="FF"`, `{base:10,...}="-1"`, `{base:2,bits:8}` of `5n` = `"00000101"`, grouped `"0000 0101"`; `wrap(256n,8,false)=0n`, `wrap(128n,8,true)=-128n`; `toBytes(0x12345678n,32,"le")=[0x78,0x56,0x34,0x12]`; `swapEndian(0x1234n,16)=0x3412n`; `bcdEncode(59n)=0x59n`, `bcdDecode(0x5An)` throws; `evaluate("0xFF & (1 << 4)",{bits:32,signed:false})=16n`; `evaluate("1/0")` throws `CalcError`; `evaluate("1 << 40",{bits:32})=0n`; `evaluate("-(-128)",{bits:8,signed:true})=-128n`; `evaluate("rol(0x81,1)",{bits:8,signed:false})=0x03n`; `evaluate("process.exit()")`, `"a b"`, `"1 +"`, `"(1"`, `"0x"` and a 5000-character literal all throw `CalcError`; `encodeDs1307Time(new Date(2026,11,20,13,45,9))` = `[0x09,0x45,0x13,0x07,0x20,0x12,0x26]` (20 Dec 2026 is a Sunday = 7) and `decodeDs1307Time` round-trips; 12-hour mode sets bit 6 and the PM bit 5.
- [ ] **Step 2–4:** run → FAIL, implement (recursive-descent parser over `BigInt`), run → PASS. **Step 5:** commit.

### Task 2: Checksums

**Files:** Create `packages/core/src/tools/checksum.ts`; Test `packages/core/test/tools/checksum.test.ts`.

**Interfaces:**
- Produces: `CRC_ALGORITHMS: Record<string, { width: 8|16|32; poly: number; init: number; refin: boolean; refout: boolean; xorout: number }>` with `crc8`, `crc8-maxim`, `crc16-arc`, `crc16-ccitt-false`, `crc16-xmodem`, `crc16-modbus`, `crc32`, `crc32c`, `crc32-mpeg2`; `crc(name: string, data: Uint8Array): number`; `sum8(data)`, `sum16(data)` (modulo sums), `xor8(data)`; `hash(name: "md5"|"sha1"|"sha256", data: Uint8Array): string` (lower-case hex); `allChecksums(data): { name: string; value: string }[]`.

- [ ] **Step 1: Failing tests:** the standard check values for the ASCII bytes `"123456789"`: `crc8=0xF4`, `crc8-maxim=0xA1`, `crc16-arc=0xBB3D`, `crc16-ccitt-false=0x29B1`, `crc16-xmodem=0x31C3`, `crc16-modbus=0x4B37`, `crc32=0xCBF43926`, `crc32c=0xE3069283`, `crc32-mpeg2=0x0376E6E7`; `md5("abc")=900150983cd24fb0d6963f7d28e17f72`, `sha1("abc")=a9993e364706816aba3e25717850c26c9cd0d89d`, `sha256("abc")=ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`; the empty buffer works for all; an unknown algorithm name throws.
- [ ] **Step 2–4:** run → FAIL, implement (table-driven CRC; hashes from `@noble/hashes`), run → PASS. **Step 5:** commit.

### Task 3: File formats

**Files:** Create `packages/core/src/tools/formats.ts`; Test `packages/core/test/tools/formats.test.ts`.

**Interfaces:**
- Produces: `class FormatError extends Error { line?: number }`; `type ImageFormat = "bin"|"ihex"|"srec"`; `detectFormat(bytes: Uint8Array): ImageFormat`; `decodeImage(bytes: Uint8Array, o?: { fill?: number; format?: ImageFormat }): { format: ImageFormat; data: Uint8Array; start: number }` (BIN passes through; HEX and S-record are placed at `address - start` with gaps filled with `fill`, default `0xFF`); `encodeImage(data: Uint8Array, format: ImageFormat, o?: { start?: number; bytesPerLine?: number }): Uint8Array` (Intel HEX with extended-linear-address records above 64 KiB; S-record `S0` header, `S1`/`S2`/`S3` by address size, `S5` count, matching end record).

- [ ] **Step 1: Failing tests:** the classic Intel HEX example `:10010000214601360121470136007EFE09D2190140` decodes with `start=0x100`; encode of 0x00..0x0F at start 0 equals `:100000000001020304050607080910...` computed checksum (`:10000000000102030405060708090A0B0C0D0E0F78`) + `:00000001FF`; a 70 000-byte buffer round-trips through HEX and S-record (all three formats equal the original); gaps between records are filled with `0xFF`; errors with line numbers: bad checksum (`:1001000021460136012147013600 7EFE09D2190141`), odd hex digit count, missing `:`, record after the end record, unknown record type, S-record count/checksum mismatch; `detectFormat` returns `ihex` for text starting with `:`, `srec` for `S0`/`S1`…, `bin` otherwise (also for random bytes).
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS. **Step 5:** commit.

### Task 4: Diff

**Files:** Create `packages/core/src/tools/diff.ts`; Test `packages/core/test/tools/diff.test.ts`.

**Interfaces:**
- Produces: `diffBuffers(a: Uint8Array, b: Uint8Array): { identical: boolean; ranges: { start: number; length: number }[]; differingBytes: number; lengthDiff: number }` (adjacent differing bytes merge into one range; bytes beyond the shorter buffer count as differing); `nextRange(ranges, from: number, direction: 1|-1): { start: number; length: number } | undefined` (wraps around).

- [ ] **Step 1: Failing tests:** identical buffers → `identical:true`, no ranges; `[1,2,3,4,5]` vs `[1,9,9,4,8]` → ranges `[{1,2},{4,1}]`, `differingBytes=3`; different lengths: tail counts, `lengthDiff = a.length - b.length`; `nextRange` forward/backward with wrap-around; 8 MiB identical buffers diff in under 500 ms.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS. **Step 5:** commit.

### Task 5: Hex editor model and data inspector

**Files:** Create `packages/core/src/tools/editor.ts`, `inspector.ts`; Test `packages/core/test/tools/editor.test.ts`, `inspector.test.ts`.

**Interfaces:**
- Produces: `class HexEditor { constructor(data: Uint8Array); readonly data: Uint8Array; version: number; readonly dirty: boolean; setByte(offset, value): void; write(offset, bytes: Uint8Array): void; fill(start, length, pattern: Uint8Array): void; undo(): boolean; redo(): boolean; bookmarks: readonly number[]; toggleBookmark(offset): void; markSaved(): void }` — edits outside `[0, length)` throw `RangeError`; the length never changes; undo records only the changed range (`{offset, before, after}`); a new edit clears redo; `dirty` is true while the content differs from the last saved state; `parseSearch(query: string, mode: "hex"|"ascii"): { bytes: Uint8Array; mask: Uint8Array }` (hex mode accepts `DE AD ?? EF` where `??` is a wildcard; ascii mode uses Latin-1 byte values and rejects characters above U+00FF); `findNext(data, pattern, from, direction): number` (−1 when absent, wraps around); `findAll(data, pattern, limit?): number[]`; `replaceAll(editor, find, replacement: Uint8Array): number` (throws if lengths differ, returns the number of replacements, one undo step); `inspect(data: Uint8Array, offset: number): { int8, uint8, int16le, uint16le, int16be, uint16be, int32le, uint32le, int32be, uint32be, int64le, int64be, float32le, float64le, ascii: string }` (values missing past the end are `undefined`).

- [ ] **Step 1: Failing tests:** setByte/undo/redo restore exact bytes; two edits then undo twice returns `dirty=false`; fill with pattern `[0xAA,0xBB]` over 5 bytes gives `AA BB AA BB AA`; out-of-range edit throws and leaves data unchanged; 100 000 single-byte edits keep undo memory bounded (history entries hold ≤ 1 byte each); `parseSearch("DE AD ?? EF","hex")` mask `[FF,FF,00,FF]`; odd digits throw; `findNext` wildcard match, wrap-around, `-1` when absent; `findAll` in an 8 MiB buffer for a 4-byte pattern runs in under 1000 ms; `replaceAll` with equal length works in one undo step, different length throws and changes nothing; `inspect` of `[0x78,0x56,0x34,0x12,0,0,0,0]` at 0 gives `uint32le=0x12345678`, `uint32be=0x78563412`, `int8=120`; `float32le` of `[0,0,0x80,0x3F]` is `1`; past-the-end values are `undefined`.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS. **Step 5:** commit.

### Task 6: Register descriptions and display settings

**Files:** Create `packages/core/src/tools/registers.ts`, `data/registers/ds1307.json`, `data/registers/ds3231.json`, `data/registers/README.md`; Test `packages/core/test/tools/registers.test.ts`.

**Interfaces:**
- Produces: `interface RegisterBit { name: string; from: number; to: number; description?: string; values?: Record<string, string> }`; `interface RegisterDef { address: number; name: string; description?: string; bits: RegisterBit[] }`; `interface RegisterMap { format: "t48-registers/1"; device: string; description?: string; source: string; verified: boolean; width: 8; registers: RegisterDef[] }`; `validateRegisterMap(raw: unknown): RegisterMap` (throws `Error` naming the problem: overlapping or out-of-range bits, duplicate addresses, wrong format); `interface DisplaySettings { radix: 2|10|16; groupBits: 4|8; msbFirst: boolean; showNames: boolean; showReserved: boolean }`; `decodeRegister(def, value: number): { name: string; from: number; to: number; value: number; text: string }[]` (unnamed gaps become `reserved` fields); `formatRegisterValue(value: number, s: DisplaySettings): string`; `formatFields(fields, s): string[]`.

- [ ] **Step 1: Failing tests:** both bundled maps validate and have `verified:false`; DS1307 control register (`0x07`) value `0x93` decodes to `OUT=1`, `SQWE=1`, `RS1=1`, `RS0=1`, reserved bits `0`; `formatRegisterValue(0x93,{radix:2,groupBits:4,msbFirst:true,...})="1001 0011"`, `msbFirst:false` → `"1100 1001"`, radix 16 → `"0x93"`, radix 10 → `"147"`; hiding reserved fields; validation rejects bit overlap (`{from:0,to:3}` and `{from:3,to:4}`), `to < from`, `to > 7`, duplicate address, wrong format; all texts in the JSON files are non-empty.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS. **Step 5:** commit (data files carry `source` = "manufacturer datasheet, entered by hand" and `verified:false`).

### Task 7: CLI commands

**Files:** Modify `packages/cli/src/run.ts`, `i18n.ts`; Test `packages/cli/test/tools.test.ts`; Docs `docs/cli.md`.

**Interfaces:**
- Produces: `t48 calc <expression> [--bits 8|16|32|64] [--signed]` (prints dec/hex/bin/ascii; `--json` gives `{ ok, value, hex, bin, dec, ascii }`); `t48 checksum <file> [--algo a,b,...]` (default: all; `--json` gives `{ ok, size, checksums: { name: value } }`); `t48 diff <fileA> <fileB>` (exit 0 identical, 5 different; JSON `{ ok, identical, ranges, differingBytes }`); `t48 convert <in> <out> [--to bin|hex|srec] [--start N]` (format of `<out>` from `--to` or its extension). These commands need no programmer. Exit 2 for usage errors (`CalcError`, `FormatError` messages included).

- [ ] **Step 1: Failing tests** (in-process like `cli.test.ts`): `calc "0xFF & 0x0F"` → `15`; `calc "1/0"` exit 2 with a message; `calc "-1" --bits 8 --signed --json` has `hex:"FF"`; `checksum` of a temp file with `123456789` gives `crc32 = cbf43926` in JSON; unknown `--algo` exit 2; `diff` of identical files exit 0, different exit 5 with the first range; `convert in.bin out.hex` then `convert out.hex back.bin` round-trips; a corrupt HEX file exit 2 naming the line.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS. **Step 5:** commit.

### Task 8: Application UI

**Files:** Create `packages/app/src/renderer/components/{Tabs,Calculator,Editor,Registers,Inspector,SearchBar}.tsx`, `packages/app/src/renderer/lib/registers-data.ts`; Modify `App.tsx`, `Actions.tsx`, `i18n/{en,de}.ts`, `styles.css`, `packages/core/package.json` (export `./tools`); Test `packages/app/test/tools-ui.test.ts` (pure helpers), E2E in Task 9.

**Interfaces:**
- Consumes: everything from Tasks 1–6 through `@t48/core/tools`.
- Produces: tabs **Chip**, **Editor**, **Calculator**, **Registers**; the shared buffer (`FileBuffer`) is owned by `App` as a `HexEditor`; the Editor tab offers: cursor and selection, typing hex digits or ASCII (mode switch), Undo/Redo (⌘/Ctrl+Z, ⇧⌘/Ctrl+Z), go to offset, find/replace bar (hex or ASCII, wildcards, next/previous, replace all), fill selection, bookmarks list, data inspector for the cursor, diff against a second file or the chip (highlighted ranges, next/previous difference), checksum panel (all algorithms, copy), **Save as…** with format choice BIN / Intel HEX / S-record, and a prompt before discarding unsaved edits; the Calculator tab has an expression field, a bit grid (click toggles a bit), width and signed switches, endianness, and the BIN/OCT/DEC/HEX/ASCII/BCD views; the Registers tab selects a bundled map, takes a value and shows fields with `DisplaySettings` that persist in the app settings (`AppSettings.registerDisplay`); opening a `.hex`/`.srec`/`.s19` file decodes it automatically.
- Pure helper `rowsFor(...)` / `cellEditResult(...)` functions live in `lib/editor-view.ts` and are unit-tested: `typeNibble(editor, offset, nibblePosition, digit)` returns the new byte; `selectionRange(anchor, cursor)` is normalized; `nextCursor(offset, key, length, bytesPerRow)` clamps at both ends.

- [ ] **Step 1: Failing tests** for the pure helpers and i18n parity. **Step 2–4:** run → FAIL, implement components, run → PASS; typecheck, lint, build. **Step 5:** commit.

### Task 9: End-to-end tests, screenshots, docs, release v0.2.0

**Files:** Create `packages/app/e2e/tools.spec.ts`; Modify `screenshots.spec.ts`, `README.md`, `docs/user-guide.md`, `docs/cli.md`, `ROADMAP.md`, `CHANGELOG.md`.

- [ ] **Step 1: Failing E2E** (simulator): the Calculator tab computes `0xFF & 0x0F` = 15 and toggling bit 7 in the grid changes the value; the Editor tab edits a byte by typing, undo restores it, find `DE AD` jumps to the offset, replace-all refuses a different length, the dirty marker appears and a prompt appears before opening a file; opening a `.hex` file decodes it; the diff view lists ranges and jumps to the next one; the checksum panel shows the CRC-32 of the buffer; the Registers tab decodes `0x93` for DS1307 control and the display setting survives a restart; language switch changes the new tabs; no console errors.
- [ ] **Step 2–4:** run → FAIL, fix, run → PASS on this OS; CI on three OSes.
- [ ] **Step 5:** docs and screenshots (generated from the simulator, scanned for personal data); `CHANGELOG` `[0.2.0]`; roadmap marks Phase 3 done and moves "file formats" there.
- [ ] **Step 6:** bump versions to 0.2.0, merge to `main`, tag `v0.2.0`, wait for the pipeline, verify the packaged app (checksum, smoke, real-device read), **publish the release**.

## Self-review notes

- Spec coverage: Phase 3 bullets (calculator, register views, diff, checksums, profiles, history, hex editor) → Tasks 1–8; profiles and dump history are deferred to the next plan (they need persistent storage design) and listed in the roadmap.
- Names checked across tasks: `HexEditor`, `parseSearch`, `findNext`, `diffBuffers`, `decodeImage`, `encodeImage`, `evaluate`, `crc`, `decodeRegister` are defined once.
