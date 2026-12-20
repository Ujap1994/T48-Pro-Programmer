# Reference request sequence of the self-test (no hardware)

`packages/core/test/fixtures/selftest-minipro.requests.jsonl` holds every request that the reference tool
(minipro, `t48_hardware_check`, started with `minipro -t`) sends to a healthy T48 with an empty socket. The
self-test of this project must send exactly these bytes (see `packages/core/test/diagnostics/selftest.test.ts`).

How it was made, without touching a programmer:

1. Take the minipro source (the same commit as the other traces, `3e2f491`).
2. Replace `src/usb_nix.c` by [`minipro-fake-usb.c`](minipro-fake-usb.c) (`USB = src/usb_fake.o` in the Makefile).
   It logs every outgoing message, answers the version query with a recorded and sanitized T48 reply, and
   answers the pin reads from a tiny model of a healthy programmer with an empty socket.
3. `./minipro -t > out.txt 2> err.txt`. The run ends with *Hardware test completed successfully!*; the `OUT` lines
   of `out.txt` are the requests.

Findings worth knowing: the test sends **no BEGIN_TRANSACTION and no voltage commands**. The VPP and VCC pin
drivers connect the programmer's supply rails (at idle about 11 V and 3.4 V) to the pins, which is why the
test must only ever run with an empty socket.
