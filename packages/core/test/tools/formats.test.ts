import { describe, expect, it } from "vitest";
import { FormatError, decodeImage, detectFormat, encodeImage } from "../../src/tools/formats";

const text = (s: string) => new TextEncoder().encode(s);
const dec = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const sequence = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + 3) & 0xff);

describe("detectFormat", () => {
  it("recognizes the text formats by their first characters and treats the rest as binary", () => {
    expect(detectFormat(text(":10010000214601360121470136007EFE09D2190140\n"))).toBe("ihex");
    expect(detectFormat(text("S00F000068656C6C6F202020202000003C\n"))).toBe("srec");
    expect(detectFormat(Uint8Array.from([0x00, 0x01, 0xff, 0x3a]))).toBe("bin");
    expect(detectFormat(new Uint8Array())).toBe("bin");
  });
});

describe("Intel HEX", () => {
  it("decodes the classic example record at 0x100", () => {
    const image = decodeImage(text(":10010000214601360121470136007EFE09D2190140\n:00000001FF\n"));
    expect(image.format).toBe("ihex");
    expect(image.start).toBe(0x100);
    expect(Array.from(image.data.subarray(0, 4))).toEqual([0x21, 0x46, 0x01, 0x36]);
    expect(image.data).toHaveLength(16);
  });

  it("encodes with correct checksums and an end record", () => {
    const out = dec(
      encodeImage(
        Uint8Array.from({ length: 16 }, (_, i) => i),
        "ihex",
      ),
    );
    expect(out.split(/\r?\n/).filter(Boolean)).toEqual([
      ":10000000000102030405060708090A0B0C0D0E0F78",
      ":00000001FF",
    ]);
  });

  it("round-trips a buffer larger than 64 KiB through extended-address records", () => {
    const data = sequence(70_000);
    const encoded = encodeImage(data, "ihex");
    expect(dec(encoded)).toContain(":02000004");
    expect(decodeImage(encoded).data).toEqual(data);
  });

  it("fills gaps between records with 0xFF (or the chosen value)", () => {
    const hex = ":0100000011EE\n:0100040022D9\n:00000001FF\n";
    expect(Array.from(decodeImage(text(hex)).data)).toEqual([0x11, 0xff, 0xff, 0xff, 0x22]);
    expect(Array.from(decodeImage(text(hex), { fill: 0 }).data)).toEqual([0x11, 0, 0, 0, 0x22]);
  });

  it.each([
    ["bad checksum", ":10010000214601360121470136007EFE09D2190141\n:00000001FF\n", /checksum/i, 1],
    ["odd digit count", ":1001000021460136012147013600\n:00000001FF\n", /digit|length/i, 1],
    ["missing colon", "10010000214601360121470136007EFE09D2190140\n", /start|":"/i, 1],
    ["data after the end record", ":00000001FF\n:0100000011EE\n", /after the end/i, 2],
    ["unknown record type", ":0100000911E5\n:00000001FF\n", /record type/i, 1],
    ["missing end record", ":0100000011EE\n", /end record/i, undefined],
  ])("rejects %s with a clear message", (_label, source, message, line) => {
    let error: unknown;
    try {
      decodeImage(text(source), { format: "ihex" });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(FormatError);
    expect((error as FormatError).message).toMatch(message);
    expect((error as FormatError).line).toBe(line);
  });
});

describe("Motorola S-record", () => {
  it("round-trips small and large buffers (S1, S2 and S3 chosen by size)", () => {
    for (const size of [10, 70_000]) {
      const data = sequence(size);
      const encoded = encodeImage(data, "srec");
      expect(dec(encoded).startsWith("S0")).toBe(true);
      expect(decodeImage(encoded).data).toEqual(data);
    }
    expect(dec(encodeImage(sequence(10), "srec"))).toMatch(/^S1/m);
    expect(dec(encodeImage(sequence(70_000), "srec"))).toMatch(/^S2/m);
    expect(dec(encodeImage(sequence(10), "srec", { start: 0x1000000 }))).toMatch(/^S3/m); // needs 25 address bits
  });

  it("decodes a known record and verifies its checksum", () => {
    const image = decodeImage(text("S1130000285F245F2212226A000424290008237C2A\nS9030000FC\n"));
    expect(image.format).toBe("srec");
    expect(image.data[0]).toBe(0x28);
    expect(() =>
      decodeImage(text("S1130000285F245F2212226A000424290008237C2B\nS9030000FC\n")),
    ).toThrow(FormatError);
  });
});

describe("binary and options", () => {
  it("passes binary data through unchanged", () => {
    const data = Uint8Array.from([0, 1, 2, 255]);
    expect(decodeImage(data)).toEqual({ format: "bin", data, start: 0 });
    expect(encodeImage(data, "bin")).toEqual(data);
  });

  it("encodes at a start address and decodes it back", () => {
    const data = sequence(40);
    const image = decodeImage(encodeImage(data, "ihex", { start: 0x8000 }));
    expect(image.start).toBe(0x8000);
    expect(image.data).toEqual(data);
  });
});
