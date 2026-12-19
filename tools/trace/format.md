# USB trace format (`t48-trace/1`)

Traces are recordings of the bytes exchanged with the programmer. They are
used as **replay fixtures**: our implementation must send byte-identical
requests and is fed the recorded responses.

## File format

JSON Lines (`*.trace.jsonl`). The first line is a header, every following line
is one USB transfer:

```jsonl
{"format":"t48-trace/1","source":"minipro@3e2f491","firmware":"0x123","sanitized":true,"note":"24LC64 read"}
{"i":0,"dir":"out","ep":1,"hex":"0000000000"}
{"i":1,"dir":"in","ep":129,"hex":"00013000230107003230..."}
```

| Field | Meaning |
|-------|---------|
| `i` | Zero-based index in the recording |
| `dir` | `"out"` = host to device, `"in"` = device to host |
| `ep` | USB endpoint address as seen on the wire (`0x01` = 1, `0x81` = 129, `0x82` = 130) |
| `hex` | Transfer payload, lower-case hex, no separators |

## Recording

`tools/trace/capture.sh` builds a pinned minipro revision with USB tracing
(`-DDEBUG_USB`, see `src/usb_nix.c`) and runs one operation. The tracing code
only exists in newer minipro sources, not in the 0.7.4 release.

The raw log lines look like:

```
Write 8 bytes on endpoint 0x01
0D 00 80 00 00 00 00 00      ........
Read 128 bytes on endpoint 0x82
FF FF ...
```

ANSI colour escapes must be stripped before parsing; progress text
(`Reading Code... 12%`) can be interleaved on the same line as a `Write`
header and must be ignored.

## Sanitizing (mandatory before committing a trace)

The programmer's answer to the version request (`out` `00 00 00 00 00`,
63-byte `in` on endpoint `0x81`) contains identifying data:

| Offset | Length | Content | Action |
|--------|--------|---------|--------|
| 8 | 16 | manufacturing date (text) | keep |
| 24 | 8 | device code (text) | **zero** |
| 32 | 24 | serial number (text) | **zero** |

The sanitizer is implemented and unit-tested in `packages/core`
(`parseMiniproLog`, `sanitizeTrace`, `serializeTrace`, Phase 1 Task 6;
`tools/trace/convert.ts` is the command-line wrapper). Raw logs and unreviewed
traces stay in the git-ignored `local/` folder.

## First observations (24LC64 read, firmware 0x123)

To be confirmed against `src/t48.c` while implementing the protocol (Task 8):

| Command byte | Direction / size | Meaning (hypothesis) |
|--------------|------------------|----------------------|
| `0x00` | out 5 B, in 63 B (`ep 0x81`) | version / device info request |
| `0x03` | out 64 B | begin transaction: carries chip parameters (protocol id, variant, pin map, sizes, pulse delay) |
| `0x39` | out 8 B, in 32 B | status poll; sent before each block, all zeros while healthy |
| `0x0D` | out 8 B (`0D 00 80 00` + 32-bit LE address), in 128 B (`ep 0x82`) | read one 128-byte block at the address |

A full 8 KiB read is 262 transfers: 1 version request/response, 1 begin
transaction, 65 status polls (each with a response), 64 block reads (each with a
128-byte response) and 1 end-of-transaction (`0x04`) command.
