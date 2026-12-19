import { describe, expect, it } from "vitest";
import { ReplayTransport, TraceMismatchError } from "../../src/transport/replay";
import type { TraceEntry } from "../../src/transport/trace";

const trace: TraceEntry[] = [
  { i: 0, dir: "out", ep: 0x01, hex: "0d00800000000000" },
  { i: 1, dir: "in", ep: 0x82, hex: "ffee" },
  { i: 2, dir: "out", ep: 0x01, hex: "39" },
];

async function opened(entries: TraceEntry[] = trace): Promise<ReplayTransport> {
  const t = new ReplayTransport(entries);
  await t.open();
  return t;
}

describe("ReplayTransport", () => {
  it("accepts the recorded writes and returns the recorded reads in order", async () => {
    const t = await opened();
    await t.write(0x01, Uint8Array.from([0x0d, 0, 0x80, 0, 0, 0, 0, 0]));
    expect(Array.from(await t.read(0x82, 128))).toEqual([0xff, 0xee]);
    expect(t.isFinished()).toBe(false);
    await t.write(0x01, Uint8Array.from([0x39]));
    expect(t.isFinished()).toBe(true);
  });

  it("throws TraceMismatchError naming index, expected and actual bytes on a differing write", async () => {
    const t = await opened();
    const error = await t
      .write(0x01, Uint8Array.from([0x0d, 0, 0x80, 0, 0x80, 0, 0, 0]))
      .catch((e) => e);
    expect(error).toBeInstanceOf(TraceMismatchError);
    expect(error.message).toContain("entry 0");
    expect(error.message).toContain("0d00800000000000");
    expect(error.message).toContain("0d00800080000000");
  });

  it("rejects a write to a different endpoint than recorded", async () => {
    const t = await opened();
    await expect(
      t.write(0x02, Uint8Array.from([0x0d, 0, 0x80, 0, 0, 0, 0, 0])),
    ).rejects.toBeInstanceOf(TraceMismatchError);
  });

  it("rejects a read when the next recorded entry is a write, or on the wrong endpoint", async () => {
    await expect((await opened()).read(0x82, 16)).rejects.toBeInstanceOf(TraceMismatchError);
    const t = await opened();
    await t.write(0x01, Uint8Array.from([0x0d, 0, 0x80, 0, 0, 0, 0, 0]));
    await expect(t.read(0x81, 16)).rejects.toBeInstanceOf(TraceMismatchError);
  });

  it("rejects a read whose recorded data is longer than the requested length", async () => {
    const t = await opened();
    await t.write(0x01, Uint8Array.from([0x0d, 0, 0x80, 0, 0, 0, 0, 0]));
    await expect(t.read(0x82, 1)).rejects.toBeInstanceOf(TraceMismatchError);
  });

  it("reports an exhausted trace as a mismatch", async () => {
    const t = await opened([]);
    await expect(t.write(0x01, Uint8Array.from([0]))).rejects.toThrow(/exhausted/i);
  });
});
