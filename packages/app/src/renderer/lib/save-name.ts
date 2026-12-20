import type { ImageFormat } from "@t48/core/tools";

const EXTENSION: Record<ImageFormat, string> = { bin: "bin", ihex: "hex", srec: "srec" };

/** A suggested file name: the current one with the extension of the chosen format. */
export function saveName(fileName: string, format: ImageFormat): string {
  const stem = fileName.replace(/\.[^./\\]*$/, "");
  return `${stem === "" ? "data" : stem}.${EXTENSION[format]}`;
}
