import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SimulatorTransport } from "@t48/core";
import { run } from "../src/run";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "t48-cli-tools-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function cli(args: string[]) {
  let stdout = "";
  let stderr = "";
  const code = await run(
    args,
    { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t) },
    { createTransport: () => new SimulatorTransport() },
  );
  return { code, stdout, stderr, json: () => JSON.parse(stdout) };
}
const write = async (name: string, content: string | Uint8Array): Promise<string> => {
  const path = join(dir, name);
  await writeFile(path, content);
  return path;
};

describe("t48 calc", () => {
  it("evaluates an expression and shows the result in every base", async () => {
    const r = await cli(["calc", "0xFF", "&", "0x0F", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({
      ok: true,
      command: "calc",
      dec: "15",
      hex: "0000000F",
      bin: "00000000000000000000000000001111",
    });
  });

  it("uses the width and sign options", async () => {
    const r = await cli(["calc", "--bits", "8", "--signed", "--json", "--", "-1"]);
    expect(r.json()).toMatchObject({ hex: "FF", dec: "-1", bin: "11111111" });
  });

  it("reports calculator errors as usage errors", async () => {
    const r = await cli(["calc", "1/0", "--json"]);
    expect(r.code).toBe(2);
    expect(r.json()).toMatchObject({ ok: false, error: { code: "CALC_ERROR" } });
    expect((await cli(["calc", "--bits", "12", "1"])).code).toBe(2);
    expect((await cli(["calc"])).code).toBe(2);
  });

  it("prints plain text without --json", async () => {
    const r = await cli(["calc", "'A'", "+", "1", "--bits", "8"]);
    expect(r.stdout).toMatch(/66/);
    expect(r.stdout).toMatch(/0x42/i);
  });
});

describe("t48 checksum", () => {
  it("computes the requested checksums", async () => {
    const file = await write("check.bin", "123456789");
    const r = await cli(["checksum", file, "--algo", "crc32,md5", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({
      ok: true,
      size: 9,
      checksums: { crc32: "cbf43926", md5: "25f9e794323b453885f5181f1b624d0b" },
    });
  });

  it("computes all checksums by default and refuses unknown names", async () => {
    const file = await write("check.bin", "123456789");
    expect(Object.keys((await cli(["checksum", file, "--json"])).json().checksums)).toContain(
      "sha256",
    );
    expect((await cli(["checksum", file, "--algo", "crc99"])).code).toBe(2);
    expect((await cli(["checksum", join(dir, "missing.bin")])).code).toBe(2);
  });
});

describe("t48 diff", () => {
  it("exits 0 for identical files and 5 for different files, listing the ranges", async () => {
    const a = await write("a.bin", Uint8Array.from([1, 2, 3, 4, 5]));
    const same = await write("same.bin", Uint8Array.from([1, 2, 3, 4, 5]));
    const other = await write("other.bin", Uint8Array.from([1, 9, 9, 4, 8]));
    expect((await cli(["diff", a, same, "--json"])).json()).toMatchObject({
      ok: true,
      identical: true,
    });
    const r = await cli(["diff", a, other, "--json"]);
    expect(r.code).toBe(5);
    expect(r.json()).toMatchObject({
      ok: false,
      identical: false,
      differingBytes: 3,
      ranges: [
        { start: 1, length: 2 },
        { start: 4, length: 1 },
      ],
    });
  });
});

describe("t48 convert", () => {
  it("converts binary to Intel HEX and back without loss", async () => {
    const data = Uint8Array.from({ length: 300 }, (_, i) => (i * 11) & 0xff);
    const bin = await write("in.bin", data);
    const hex = join(dir, "out.hex");
    const back = join(dir, "back.bin");
    expect((await cli(["convert", bin, hex])).code).toBe(0);
    expect(await readFile(hex, "utf8")).toMatch(/^:/);
    expect((await cli(["convert", hex, back, "--json"])).json()).toMatchObject({
      ok: true,
      bytes: 300,
    });
    expect(Buffer.from(await readFile(back)).equals(Buffer.from(data))).toBe(true);
  });

  it("writes S-records when asked and honours --start", async () => {
    const bin = await write("in.bin", Uint8Array.from([1, 2, 3]));
    const out = join(dir, "out.dat");
    expect((await cli(["convert", bin, out, "--to", "srec", "--start", "0x8000"])).code).toBe(0);
    expect(await readFile(out, "utf8")).toMatch(/^S0/);
  });

  it("rejects a corrupt HEX file and names the line", async () => {
    const bad = await write(
      "bad.hex",
      ":10010000214601360121470136007EFE09D2190141\n:00000001FF\n",
    );
    const r = await cli(["convert", bad, join(dir, "x.bin"), "--json"]);
    expect(r.code).toBe(2);
    expect(r.json().error).toMatchObject({ code: "FORMAT_ERROR" });
    expect(r.json().error.message).toMatch(/line 1/i);
  });

  it("needs to know the target format", async () => {
    const bin = await write("in.bin", Uint8Array.from([1]));
    expect((await cli(["convert", bin, join(dir, "out.unknown")])).code).toBe(2);
  });
});
