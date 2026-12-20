import { describe, expect, it } from "vitest";
import { closeDecision } from "../src/main/close-policy";
import {
  validateJobSpec,
  isDownloadUrl,
  sanitizeChipIds,
  validateDumpId,
  validateNote,
} from "../src/main/ipc-validate";

describe("closeDecision (Review Focus: closing while a job runs)", () => {
  it("closes immediately when idle", () => {
    expect(closeDecision({ busy: false })).toBe("close");
  });

  it("asks when a job runs; confirming cancels the job before closing, declining keeps the window", () => {
    expect(closeDecision({ busy: true })).toBe("ask");
    expect(closeDecision({ busy: true, confirmed: true })).toBe("cancel-and-close");
    expect(closeDecision({ busy: true, confirmed: false })).toBe("stay");
  });
});

describe("validateJobSpec (the renderer is not trusted)", () => {
  it("accepts well-formed requests", () => {
    expect(validateJobSpec({ kind: "read", chipId: "A/B" })).toEqual({
      ok: true,
      spec: { kind: "read", chipId: "A/B" },
    });
    const data = new Uint8Array(4);
    expect(validateJobSpec({ kind: "write", chipId: "A/B", data, force: true })).toMatchObject({
      ok: true,
    });
    expect(validateJobSpec({ kind: "verify", chipId: "A/B", data })).toMatchObject({ ok: true });
  });

  it.each([
    [null],
    ["read"],
    [{}],
    [{ kind: "format", chipId: "A/B" }],
    [{ kind: "read", chipId: "" }],
    [{ kind: "read", chipId: 5 }],
    [{ kind: "read", chipId: "x".repeat(500) }],
    [{ kind: "write", chipId: "A/B" }],
    [{ kind: "write", chipId: "A/B", data: [1, 2, 3] }],
    [{ kind: "write", chipId: "A/B", data: new Uint8Array(4), force: "yes" }],
  ])("rejects %j", (raw) => {
    expect(validateJobSpec(raw)).toMatchObject({ ok: false });
  });

  it("rejects absurdly large payloads", () => {
    expect(
      validateJobSpec({ kind: "write", chipId: "A/B", data: new Uint8Array(65 * 1024 * 1024) }),
    ).toMatchObject({ ok: false });
  });

  it("copies only known fields", () => {
    const result = validateJobSpec({ kind: "read", chipId: "A/B", evil: "x" });
    expect(result).toEqual({ ok: true, spec: { kind: "read", chipId: "A/B" } });
  });
});

describe("isDownloadUrl", () => {
  it("allows only https release pages on github.com", () => {
    expect(
      isDownloadUrl("https://github.com/Ujap1994/T48-Pro-Programmer/releases/tag/v1.0.0"),
    ).toBe(true);
    for (const bad of [
      "http://github.com/x",
      "https://evil.example/",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "https://github.com.evil.example/",
      5,
      null,
    ]) {
      expect(isDownloadUrl(bad), String(bad)).toBe(false);
    }
  });
});

describe("sanitizeChipIds (chips:byIds comes from the renderer)", () => {
  it("keeps strings, drops the rest and caps the list", () => {
    expect(sanitizeChipIds(["A/B", 5, null, "", "C/D"])).toEqual(["A/B", "C/D"]);
    expect(sanitizeChipIds("A/B")).toEqual([]);
    expect(sanitizeChipIds(undefined)).toEqual([]);
    expect(sanitizeChipIds(["x".repeat(300)])).toEqual([]);
    expect(sanitizeChipIds(Array.from({ length: 1000 }, (_, i) => `M/${i}`))).toHaveLength(300);
  });
});

describe("validateDumpId (history ids come from the renderer)", () => {
  it("accepts a plain file name", () => {
    expect(validateDumpId("24LC64_20261219-140509_read")).toEqual({
      ok: true,
      id: "24LC64_20261219-140509_read",
    });
  });

  it.each([
    ["../x"],
    ["a/b"],
    ["a\\b"],
    ["C:\\x"],
    ["x\0y"],
    [""],
    [".."],
    [5],
    [null],
    [undefined],
  ])("rejects %j", (raw) => {
    expect(validateDumpId(raw)).toMatchObject({ ok: false });
  });
});

describe("validateNote", () => {
  it("accepts text up to 500 characters and rejects the rest", () => {
    expect(validateNote("before the firmware change")).toEqual({
      ok: true,
      note: "before the firmware change",
    });
    expect(validateNote("")).toEqual({ ok: true, note: "" });
    expect(validateNote("x".repeat(501))).toMatchObject({ ok: false });
    expect(validateNote(5)).toMatchObject({ ok: false });
  });
});
