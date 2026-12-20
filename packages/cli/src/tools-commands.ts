import { writeFile } from "node:fs/promises";
import {
  allChecksums,
  bytesToAscii,
  decodeImage,
  diffBuffers,
  encodeImage,
  evaluate,
  formatInteger,
  parseInteger,
  toBytes,
  type Bits,
  type ImageFormat,
} from "@t48/core/tools";
import { UsageError, readFileOrFail } from "./common";

type Emit = (result: Record<string, unknown>, text: string) => void;
interface Values {
  bits?: string;
  signed?: boolean;
  algo?: string;
  to?: string;
  start?: string;
}

const hex = (n: number): string => `0x${n.toString(16).toUpperCase()}`;

function parseBits(value: string | undefined): Bits {
  if (value === undefined) return 32;
  if (value === "8" || value === "16" || value === "32" || value === "64")
    return Number(value) as Bits;
  throw new UsageError("--bits must be 8, 16, 32 or 64.");
}

const EXTENSIONS: Record<string, ImageFormat> = {
  bin: "bin",
  rom: "bin",
  hex: "ihex",
  ihx: "ihex",
  ihex: "ihex",
  srec: "srec",
  s19: "srec",
  s28: "srec",
  s37: "srec",
  mot: "srec",
};

function targetFormat(out: string, to: string | undefined): ImageFormat {
  const wanted = to ?? EXTENSIONS[out.split(".").pop()?.toLowerCase() ?? ""];
  if (wanted === "bin" || wanted === "ihex" || wanted === "srec") return wanted;
  throw new UsageError(
    "Cannot tell the target format: use --to bin|ihex|srec or a known extension (.bin, .hex, .srec, .s19).",
  );
}

/** calc, checksum, diff and convert: they work on numbers and files and need no programmer. */
export async function toolCommand(
  command: string,
  rest: string[],
  values: Values,
  emit: Emit,
): Promise<number> {
  switch (command) {
    case "calc": {
      const expression = rest.join(" ");
      if (expression.trim() === "")
        throw new UsageError('Missing expression, for example: t48 calc "0xFF & 0x0F"');
      const bits = parseBits(values.bits);
      const signed = values.signed === true;
      const value = evaluate(expression, { bits, signed });
      const f = (base: 2 | 8 | 10 | 16): string => formatInteger(value, { base, bits, signed });
      const ascii = bytesToAscii(toBytes(value, bits, "be"));
      emit(
        {
          ok: true,
          command,
          expression,
          bits,
          signed,
          value: value.toString(),
          dec: f(10),
          hex: f(16),
          oct: f(8),
          bin: f(2),
          ascii,
        },
        [
          `dec: ${f(10)}`,
          `hex: 0x${f(16)}`,
          `oct: 0${f(8)}`,
          `bin: ${f(2)}`,
          `ascii: ${ascii}`,
        ].join("\n"),
      );
      return 0;
    }
    case "checksum": {
      const file = rest[0];
      if (!file) throw new UsageError("Missing file: t48 checksum <file> [--algo crc32,md5]");
      const data = await readFileOrFail(file);
      const all = allChecksums(data);
      const wanted = values.algo
        ?.split(",")
        .map((a) => a.trim())
        .filter(Boolean);
      const chosen = wanted
        ? wanted.map((name) => {
            const hit = all.find((c) => c.name === name);
            if (!hit)
              throw new UsageError(
                `Unknown algorithm "${name}". Known: ${all.map((c) => c.name).join(", ")}`,
              );
            return hit;
          })
        : all;
      emit(
        {
          ok: true,
          command,
          size: data.length,
          checksums: Object.fromEntries(chosen.map((c) => [c.name, c.value])),
        },
        [`size: ${data.length} bytes`, ...chosen.map((c) => `${c.name}: ${c.value}`)].join("\n"),
      );
      return 0;
    }
    case "diff": {
      const [fileA, fileB] = rest;
      if (!fileA || !fileB) throw new UsageError("Usage: t48 diff <fileA> <fileB>");
      const d = diffBuffers(await readFileOrFail(fileA), await readFileOrFail(fileB));
      const shown = d.ranges.slice(0, 1000);
      emit(
        {
          ok: d.identical,
          command,
          identical: d.identical,
          ranges: shown,
          truncated: d.ranges.length > shown.length,
          differingBytes: d.differingBytes,
          lengthDiff: d.lengthDiff,
        },
        d.identical
          ? "The files are identical."
          : [
              `${d.differingBytes} bytes differ in ${d.ranges.length} range(s):`,
              ...d.ranges.slice(0, 20).map((r) => `  ${hex(r.start)}  ${r.length} byte(s)`),
              ...(d.lengthDiff
                ? [`The files differ in length by ${Math.abs(d.lengthDiff)} byte(s).`]
                : []),
            ].join("\n"),
      );
      return d.identical ? 0 : 5;
    }
    case "convert": {
      const [input, output] = rest;
      if (!input || !output)
        throw new UsageError("Usage: t48 convert <in> <out> [--to bin|ihex|srec] [--start N]");
      const format = targetFormat(output, values.to);
      const image = decodeImage(await readFileOrFail(input));
      const start = values.start !== undefined ? Number(parseInteger(values.start)) : image.start;
      await writeFile(output, encodeImage(image.data, format, { start }));
      emit(
        { ok: true, command, from: image.format, to: format, bytes: image.data.length, start },
        `Converted ${image.data.length} bytes from ${image.format} to ${format}: ${output}`,
      );
      return 0;
    }
  }
  throw new UsageError(`Unknown command "${command}".`);
}
