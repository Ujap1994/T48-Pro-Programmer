import { describe, expect, it } from "vitest";
import { closeDecision } from "../src/main/close-policy";
import {
  validateJobSpec,
  isDownloadUrl,
  sanitizeChipIds,
  validateDumpId,
  validateDiagPulls,
  validateNote,
  validateProfileCreate,
  validateSelfTestRequest,
} from "../src/main/ipc-validate";

describe("closeDecision (Review Focus: closing while a job runs)", () => {
  it("closes immediately when idle", () => {
    expect(closeDecision({ busy: false })).toBe("close");
  });

  it("a live diagnostics session is not a job: closing cancels it without asking", () => {
    expect(closeDecision({ busy: false, live: true })).toBe("cancel-and-close");
    expect(closeDecision({ busy: true, live: true })).toBe("ask"); // a running job (or self-test) still asks
    expect(closeDecision({ busy: true, live: true, confirmed: true })).toBe("cancel-and-close");
    expect(closeDecision({ busy: true, live: true, confirmed: false })).toBe("stay");
    expect(closeDecision({ busy: false, live: false })).toBe("close");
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

describe("validateProfileCreate (the renderer never sends a path)", () => {
  const base = { name: "Clock", chipId: "A/B", action: "write", source: "pick" };

  it("accepts a well-formed request and copies only the known fields", () => {
    const result = validateProfileCreate({ ...base, path: "/etc/passwd", image: { path: "/x" } });
    expect(result).toEqual({ ok: true, request: base });
    const data = new Uint8Array(4);
    expect(
      validateProfileCreate({ ...base, source: "buffer", data, suggestedName: "fw.bin" }),
    ).toEqual({
      ok: true,
      request: { ...base, source: "buffer", data, suggestedName: "fw.bin" },
    });
    expect(validateProfileCreate({ ...base, action: "read", source: "none" })).toMatchObject({
      ok: true,
    });
  });

  it.each([
    [null],
    ["x"],
    [{ ...base, name: 5 }],
    [{ ...base, name: "x".repeat(201) }],
    [{ ...base, chipId: "" }],
    [{ ...base, chipId: "x".repeat(201) }],
    [{ ...base, action: "erase" }],
    [{ ...base, source: "path" }],
    [{ ...base, source: "buffer" }],
    [{ ...base, source: "buffer", data: [1, 2, 3] }],
    [{ ...base, suggestedName: 5 }],
  ])("rejects %j", (raw) => {
    expect(validateProfileCreate(raw)).toMatchObject({ ok: false });
  });

  it("rejects absurdly large buffers", () => {
    expect(
      validateProfileCreate({
        ...base,
        source: "buffer",
        data: new Uint8Array(65 * 1024 * 1024),
      }),
    ).toMatchObject({ ok: false });
  });
});

describe("diagnostics requests from the renderer", () => {
  it("validateDiagPulls accepts only none, up and down", () => {
    for (const mode of ["none", "up", "down"]) {
      expect(validateDiagPulls({ pulls: mode })).toEqual({ ok: true, pulls: mode });
    }
    for (const bad of [null, "up", {}, { pulls: "sideways" }, { pulls: 1 }]) {
      expect(validateDiagPulls(bad)).toMatchObject({ ok: false });
    }
  });

  it("validateSelfTestRequest needs socketEmpty to be exactly true", () => {
    expect(validateSelfTestRequest({ socketEmpty: true })).toEqual({ ok: true, socketEmpty: true });
    for (const bad of [
      null,
      {},
      { socketEmpty: false },
      { socketEmpty: "true" },
      { socketEmpty: 1 },
      "x",
    ]) {
      expect(validateSelfTestRequest(bad)).toMatchObject({ ok: false });
    }
  });
});
