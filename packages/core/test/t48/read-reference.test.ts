import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createChipDatabase } from "../../src/chips/database";
import { readChipsFile } from "../../src/chips/file";
import { SimulatorTransport } from "../../src/simulator/simulator";
import { T48Device } from "../../src/t48/device";
import { readChip } from "../../src/t48/ops-i2c";
import { Recorder } from "../helpers/recorder";

/**
 * The reference tool (minipro, run against a fake USB layer, no programmer) was asked to read 128 chips, a sample
 * of every protocol, block size and "has an ID" combination of the readable families. Its requests are kept as
 * digests (tools/chipdb/read-compare.ts). Our read has to send exactly the same requests.
 */
interface Reference {
  id: string;
  requests: number;
  sha256: string;
  head: string[];
  tail: string[];
}
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const references: Reference[] = readFileSync(here("../fixtures/read-reference.jsonl"), "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line) as Reference);
const db = createChipDatabase(readChipsFile(here("../../../../data/chips.json")));
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

describe("reads send the reference tool's requests", () => {
  it("covers every protocol that can be read, with and without a chip ID", () => {
    const chips = references.map((r) => db.get(r.id)!);
    expect(chips.every(Boolean)).toBe(true);
    const protocols = new Set(chips.map((c) => c.protocolId));
    for (const p of [0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0d]) {
      expect(protocols.has(p), `protocol 0x${p.toString(16)}`).toBe(true);
    }
    expect(chips.some((c) => (c.flags & 0x20) !== 0)).toBe(true);
    expect(chips.some((c) => (c.flags & 0x20) === 0)).toBe(true);
    expect(chips.some((c) => (c.flags & 0x2000) !== 0)).toBe(true); // word addressed
  });

  it.each(references.map((r) => [r.id, r] as const))("%s", async (_id, reference) => {
    const chip = db.get(reference.id)!;
    const recorder = new Recorder(new SimulatorTransport({ id: { value: chip.chipId } }));
    await readChip(await T48Device.connect(recorder), chip);
    const requests = recorder.writes.filter((w) => w.endpoint === 0x01).map((w) => hex(w.data));
    expect(requests).toHaveLength(reference.requests);
    expect(requests.slice(0, reference.head.length)).toEqual(reference.head);
    expect(requests.slice(-reference.tail.length)).toEqual(reference.tail);
    expect(createHash("sha256").update(requests.join("\n")).digest("hex")).toBe(reference.sha256);
  });
});
