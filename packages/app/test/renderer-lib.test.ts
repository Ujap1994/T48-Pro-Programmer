import { describe, expect, it } from "vitest";
import { de } from "../src/renderer/i18n/de";
import { en } from "../src/renderer/i18n/en";
import { pickLanguage, translate } from "../src/renderer/i18n";
import {
  formatBytes,
  formatHexRow,
  progressPercent,
  visibleRows,
} from "../src/renderer/lib/format";
import { buildInsertionSvg, insertionKind } from "../src/renderer/lib/insertion";
import { MAX_FAVORITES, filterChips, toggleFavorite } from "../src/renderer/lib/chip-lists";
import { formatAddress, shortHash, summariseDiff } from "../src/renderer/lib/history-view";
import { baseName } from "../src/renderer/lib/paths";
import { anomalies, checkKind, isNoIo, pinGridLayout } from "../src/renderer/lib/diagnostics-view";

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

describe("i18n", () => {
  it("has exactly the same keys and placeholders in English and German", () => {
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(placeholders(de[key]), key).toEqual(placeholders(en[key]));
      expect(en[key].trim(), `en ${key}`).not.toBe("");
      expect(de[key].trim(), `de ${key}`).not.toBe("");
    }
  });

  it("fills placeholders and falls back to English for a missing German key", () => {
    expect(translate("en", "chips.count", { count: 5 })).toContain("5");
    expect(translate("de", "chips.count", { count: 5 })).toContain("5");
    expect(translate("de", "does.not.exist" as never)).toBe("does.not.exist");
  });

  it("follows the system language by default and respects an explicit choice", () => {
    expect(pickLanguage("auto", "de-DE")).toBe("de");
    expect(pickLanguage("auto", "en-US")).toBe("en");
    expect(pickLanguage("auto", "fr-FR")).toBe("en");
    expect(pickLanguage("de", "en-US")).toBe("de");
    expect(pickLanguage("en", "de-DE")).toBe("en");
  });
});

describe("insertion graphic", () => {
  const labels = {
    pin1: "Pin 1",
    lever: "Lever",
    adapter: "Needs an adapter",
    unverified: "Placement not verified",
  };

  it("draws a DIP8 chip with eight numbered pins and a marked pin 1", () => {
    const svg = buildInsertionSvg(
      { label: "DIP8", pinCount: 8, chipName: "24LC64", verified: true },
      labels,
    );
    expect(svg.startsWith("<svg")).toBe(true);
    expect((svg.match(/data-pin="\d+"/g) ?? []).length).toBe(8);
    expect(svg).toContain('data-pin1="true"');
    expect(svg).toContain("Pin 1");
    expect(svg).not.toContain("unverified");
  });

  it("places a DIP like the real socket (photo of a 24LC64): lower end, notch and pin 1 at the lower end, pin 1 in the right column", () => {
    const svg = buildInsertionSvg(
      { label: "DIP8", pinCount: 8, chipName: "24LC64", verified: true },
      labels,
    );
    const pin = (n: number) => {
      const m = new RegExp(`<rect data-pin="${n}" x="([\\d.]+)" y="([\\d.]+)"`).exec(svg)!;
      return { x: Number(m[1]), y: Number(m[2]) };
    };
    // Pins 1-4 run up the right column, pins 5-8 down the left column.
    expect(pin(2).x).toBe(pin(1).x);
    expect(pin(4).x).toBe(pin(1).x);
    expect(pin(1).y).toBeGreaterThan(pin(2).y);
    expect(pin(3).y).toBeGreaterThan(pin(4).y);
    expect(pin(5).x).toBeLessThan(pin(1).x);
    expect(pin(5).y).toBeLessThan(pin(6).y);
    expect(pin(8).y).toBe(pin(1).y); // pin 8 sits opposite pin 1
    // The notch is on the lower edge of the body and the pin 1 dot in its lower right part.
    const body =
      /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="3" class="chip"\/>/.exec(
        svg,
      )!;
    const [bx, by, bw, bh] = [1, 2, 3, 4].map((i) => Number(body[i]));
    const notch = /<path d="M ([\d.]+) ([\d.]+) a [^"]*" class="notch"\/>/.exec(svg)!;
    expect(Number(notch[2])).toBe(by! + bh!);
    const dot = /data-pin1="true" cx="([\d.]+)" cy="([\d.]+)"/.exec(svg)!;
    expect(Number(dot[1])).toBeGreaterThan(bx! + bw! / 2);
    expect(Number(dot[2])).toBeGreaterThan(by! + bh! / 2);
  });

  it("warns when the placement is not verified", () => {
    const svg = buildInsertionSvg(
      { label: "DIP8", pinCount: 8, chipName: "24LC64", verified: false },
      labels,
    );
    expect(svg).toContain("unverified");
    expect(svg).toContain("Placement not verified");
  });

  it("escapes the chip name so it can never inject markup", () => {
    const svg = buildInsertionSvg(
      { label: "DIP8", pinCount: 8, chipName: 'A&B<script>"x"', verified: true },
      labels,
    );
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("A&amp;B&lt;script&gt;");
  });

  it("shortens long chip names before escaping, never cutting an entity in half", () => {
    const svg = buildInsertionSvg(
      { label: "DIP8", pinCount: 8, chipName: "AAAAAAAAAAAAAA&&&&&&", verified: true },
      labels,
    );
    const shown = /class="chip-name">([^<]*)</.exec(svg)![1]!;
    expect(shown).toBe("AAAAAAAAAAAAAA&amp;…");
  });

  it("explains that surface-mount packages need an adapter instead of drawing a socket placement", () => {
    expect(insertionKind("SOIC8")).toEqual({ kind: "adapter", label: "SOIC8" });
    expect(insertionKind("DIP28")).toEqual({ kind: "direct", pins: 28 });
    const svg = buildInsertionSvg(
      { label: "SOIC8", pinCount: 8, chipName: "24LC64@SOIC8", verified: false },
      labels,
    );
    expect(svg).toContain("Needs an adapter");
    expect(svg).not.toContain("data-pin=");
  });

  it("handles the largest DIP (48 pins) without leaving the drawing", () => {
    const svg = buildInsertionSvg(
      { label: "DIP48", pinCount: 48, chipName: "X", verified: true },
      labels,
    );
    expect((svg.match(/data-pin="\d+"/g) ?? []).length).toBe(48);
  });
});

describe("hex view helpers", () => {
  it("formats a 16-byte row with offset, hex and printable ASCII", () => {
    const data = Uint8Array.from([0x48, 0x69, 0x00, 0xff, ...new Array(12).fill(0x41)]);
    expect(formatHexRow(data, 0)).toEqual({
      offset: "00000000",
      hex: ["48", "69", "00", "ff", ...new Array(12).fill("41")],
      ascii: "Hi..AAAAAAAAAAAA",
    });
  });

  it("pads the last short row", () => {
    const row = formatHexRow(Uint8Array.from([1, 2, 3]), 0);
    expect(row.hex).toHaveLength(3);
    expect(row.ascii).toBe("...");
  });

  it("renders only the rows in view (plus a margin) for a large buffer", () => {
    const range = visibleRows({
      scrollTop: 0,
      rowHeight: 20,
      viewportHeight: 400,
      totalRows: 100_000,
      overscan: 5,
    });
    expect(range).toEqual({ first: 0, last: 25 });
    expect(
      visibleRows({
        scrollTop: 2000,
        rowHeight: 20,
        viewportHeight: 400,
        totalRows: 100_000,
        overscan: 5,
      }),
    ).toEqual({ first: 95, last: 125 });
    expect(
      visibleRows({ scrollTop: 0, rowHeight: 20, viewportHeight: 400, totalRows: 3, overscan: 5 }),
    ).toEqual({ first: 0, last: 3 });
  });
});

describe("number formatting", () => {
  it("formats sizes and progress", () => {
    expect(formatBytes(8192)).toBe("8 KiB");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1_048_576)).toBe("1 MiB");
    expect(progressPercent(64, 128)).toBe(50);
    expect(progressPercent(0, 0)).toBe(0);
    expect(progressPercent(200, 100)).toBe(100);
  });
});

describe("chip lists (favourites and recents)", () => {
  it("toggleFavorite adds, removes and never grows beyond the cap", () => {
    expect(toggleFavorite([], "A/B")).toEqual(["A/B"]);
    expect(toggleFavorite(["A/B", "C/D"], "A/B")).toEqual(["C/D"]);
    const full = Array.from({ length: MAX_FAVORITES }, (_, i) => `M/${i}`);
    expect(toggleFavorite(full, "NEW/ONE")).toEqual(full);
    expect(toggleFavorite(full, "M/3")).toHaveLength(MAX_FAVORITES - 1);
  });

  it("filterChips matches name or manufacturer, ignoring case, and keeps the order", () => {
    const chips = [
      { name: "24LC64", manufacturer: "MICROCHIP memory" },
      { name: "W25Q64", manufacturer: "WINBOND" },
      { name: "AT24C02", manufacturer: "ATMEL" },
    ] as never[];
    expect(filterChips(chips, "").map((c: { name: string }) => c.name)).toEqual([
      "24LC64",
      "W25Q64",
      "AT24C02",
    ]);
    expect(filterChips(chips, "24c").map((c: { name: string }) => c.name)).toEqual(["AT24C02"]);
    expect(filterChips(chips, "winb").map((c: { name: string }) => c.name)).toEqual(["W25Q64"]);
    expect(filterChips(chips, "  64 ").map((c: { name: string }) => c.name)).toEqual([
      "24LC64",
      "W25Q64",
    ]);
  });
});

describe("history view helpers", () => {
  it("summariseDiff: identical buffers", () => {
    expect(summariseDiff(Uint8Array.from([1, 2, 3]), Uint8Array.from([1, 2, 3]))).toEqual({
      identical: true,
      differingBytes: 0,
      ranges: 0,
      first: undefined,
      lengthDiff: 0,
    });
  });

  it("summariseDiff: counts differing bytes and ranges and names the first address", () => {
    const a = Uint8Array.from([0, 0, 5, 5, 0, 9]);
    const b = Uint8Array.from([0, 0, 0, 0, 0, 0]);
    expect(summariseDiff(a, b)).toEqual({
      identical: false,
      differingBytes: 3,
      ranges: 2,
      first: 2,
      lengthDiff: 0,
    });
  });

  it("summariseDiff: a longer buffer differs from where the shorter one ends", () => {
    expect(summariseDiff(Uint8Array.from([1, 2, 3, 4]), Uint8Array.from([1, 2]))).toMatchObject({
      identical: false,
      first: 2,
      differingBytes: 2,
      lengthDiff: 2,
    });
  });

  it("shortHash and formatAddress", () => {
    expect(shortHash("a1b2c3d4e5f6".padEnd(64, "0"))).toBe("a1b2c3d4");
    expect(shortHash(null)).toBe("—");
    expect(formatAddress(31)).toBe("0x0000001F");
  });
});

describe("baseName (paths shown in the profile list)", () => {
  it("takes the last part of a path with either separator", () => {
    expect(baseName("/Users/someone/fw/clock.bin")).toBe("clock.bin");
    expect(baseName("C:\\Users\\someone\\fw\\clock.bin")).toBe("clock.bin");
    expect(baseName("clock.bin")).toBe("clock.bin");
    expect(baseName("")).toBe("");
  });
});

describe("diagnostics view helpers", () => {
  it("pinGridLayout places pins 1-56 once: 1 at the bottom of the right column, 25 at the top of the left", () => {
    const cells = pinGridLayout();
    expect(cells.map((c) => c.pin).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 56 }, (_, i) => i + 1),
    );
    const at = (pin: number) => cells.find((c) => c.pin === pin)!;
    expect(at(1)).toMatchObject({ column: "right", row: 23 });
    expect(at(24)).toMatchObject({ column: "right", row: 0 });
    expect(at(25)).toMatchObject({ column: "left", row: 0 });
    expect(at(48)).toMatchObject({ column: "left", row: 23 });
    expect(at(49)).toMatchObject({ column: "extra", row: 0 });
    expect(at(56)).toMatchObject({ column: "extra", row: 7 });
  });

  it("pins without an I/O line are 52, 54 and 56", () => {
    expect([49, 50, 51, 52, 53, 54, 55, 56].filter(isNoIo)).toEqual([52, 54, 56]);
  });

  it("anomalies lists the pins that do not follow the pulls, never the pins without an I/O line", () => {
    const classes = Array.from({ length: 56 }, () => "follows") as (
      "follows" | "held-low" | "held-high" | "unstable"
    )[];
    classes[4] = "held-low";
    classes[8] = "held-high";
    classes[51] = "held-low"; // pin 52: no I/O line
    expect(anomalies(classes)).toEqual([
      { pin: 5, class: "held-low" },
      { pin: 9, class: "held-high" },
    ]);
  });
});

describe("plural forms", () => {
  it("uses the .one variant of a key when count is 1", () => {
    expect(translate("en", "chips.count", { count: 1 })).toBe("1 chip");
    expect(translate("en", "chips.count", { count: 0 })).toBe("0 chips");
    expect(translate("en", "chips.count", { count: 2 })).toBe("2 chips");
    expect(translate("de", "chips.count", { count: 1 })).toBe("1 Chip");
    expect(translate("de", "chips.count", { count: 29735 })).toBe("29735 Chips");
    expect(translate("en", "diag.scan.found", { count: 1 })).toBe(
      "1 pin does not follow the pulls:",
    );
    expect(translate("de", "diag.scan.found", { count: 1 })).toBe("1 Pin folgt den Pulls nicht:");
  });

  it("every .one key has a plural base key and the same placeholders in English and German", () => {
    for (const lang of [en, de] as Record<string, string>[]) {
      for (const key of Object.keys(lang).filter((k) => k.endsWith(".one"))) {
        const base = key.slice(0, -4);
        expect(lang[base], `${key} needs ${base}`).toBeDefined();
        expect(placeholders(lang[key]!)).toEqual(placeholders(lang[base]!));
      }
    }
    expect(
      Object.keys(en)
        .filter((k) => k.endsWith(".one"))
        .sort(),
    ).toEqual(
      Object.keys(de)
        .filter((k) => k.endsWith(".one"))
        .sort(),
    );
  });
});

describe("self-test check kinds (shown in the user's language)", () => {
  it("tells apart a pin that showed the wrong level, a short, and the protection", () => {
    expect(checkKind({ id: "vpp-31", group: "vpp" })).toBe("pin");
    expect(checkKind({ id: "logic1-20", group: "logic1" })).toBe("pin");
    expect(checkKind({ id: "gnd-4-short-12", group: "gnd" })).toBe("short");
    expect(checkKind({ id: "logic0-7-short-9", group: "logic0" })).toBe("short");
    expect(checkKind({ id: "ocp-vpp", group: "ocp-vpp" })).toBe("ocp");
    expect(checkKind({ id: "ocp-vcc", group: "ocp-vcc" })).toBe("ocp");
  });
});
