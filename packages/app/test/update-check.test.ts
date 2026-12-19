import { describe, expect, it } from "vitest";
import { checkForUpdate, compareVersions, releaseFetcher } from "../src/main/update-check";

const release = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag,
  body: `Notes for ${tag}`,
  html_url: `https://github.com/Ujap1994/T48-Pro-Programmer/releases/tag/${tag}`,
  prerelease: false,
  draft: false,
  ...extra,
});
const check = (current: string, payload: unknown, skipped: string[] = []) =>
  checkForUpdate(current, async () => payload, skipped);

describe("compareVersions", () => {
  it.each([
    ["1.2.3", "1.2.4", -1],
    ["1.10.0", "1.9.9", 1],
    ["v2.0.0", "2.0.0", 0],
    ["1.0.0-rc.1", "1.0.0", -1],
    ["1.0.0-rc.2", "1.0.0-rc.10", -1],
    ["0.1.0-beta", "0.1.0-alpha", 1],
  ])("%s vs %s -> %i", (a, b, expected) => {
    expect(Math.sign(compareVersions(a, b)!)).toBe(expected);
  });

  it("returns undefined for text that is not a version", () => {
    expect(compareVersions("garbage", "1.0.0")).toBeUndefined();
  });
});

describe("checkForUpdate", () => {
  it("offers a newer release with its notes and page", async () => {
    expect(await check("0.1.0", release("v0.2.0"))).toEqual({
      version: "0.2.0",
      notes: "Notes for v0.2.0",
      url: "https://github.com/Ujap1994/T48-Pro-Programmer/releases/tag/v0.2.0",
    });
  });

  it("offers nothing when up to date or ahead", async () => {
    expect(await check("0.2.0", release("v0.2.0"))).toBeNull();
    expect(await check("0.3.0", release("v0.2.0"))).toBeNull();
  });

  it("never offers a version the user skipped, but offers a later one", async () => {
    expect(await check("0.1.0", release("v0.2.0"), ["0.2.0"])).toBeNull();
    expect(await check("0.1.0", release("v0.3.0"), ["0.2.0"])).toMatchObject({ version: "0.3.0" });
  });

  it("stays silent for offline, rate limit and malformed answers", async () => {
    const failing = checkForUpdate("0.1.0", () => Promise.reject(new Error("offline")), []);
    expect(await failing).toBeNull();
    for (const payload of [
      null,
      undefined,
      "text",
      42,
      {},
      { tag_name: 7 },
      release("not-a-version"),
      { message: "API rate limit exceeded" },
    ]) {
      expect(await check("0.1.0", payload), JSON.stringify(payload)).toBeNull();
    }
  });

  it("refuses release pages outside github.com and drafts", async () => {
    expect(
      await check("0.1.0", release("v0.2.0", { html_url: "https://evil.example/x" })),
    ).toBeNull();
    expect(await check("0.1.0", release("v0.2.0", { draft: true }))).toBeNull();
  });

  it("offers pre-releases only to users already on a pre-release", async () => {
    const pre = release("v0.2.0-rc.1", { prerelease: true });
    expect(await check("0.1.0", pre)).toBeNull();
    expect(await check("0.1.0-rc.1", pre)).toMatchObject({ version: "0.2.0-rc.1" });
  });

  it("picks the newest eligible release from a list", async () => {
    const list = [
      release("v0.2.0-rc.1", { prerelease: true }),
      release("v0.1.5"),
      release("v0.1.9"),
      release("v0.0.1"),
    ];
    expect(await check("0.1.0", list)).toMatchObject({ version: "0.1.9" });
    expect(await check("0.1.0-rc.1", list)).toMatchObject({ version: "0.2.0-rc.1" });
  });
});

describe("releaseFetcher", () => {
  it("uses a generic User-Agent, no identifiers, and the right endpoint per channel", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string> });
      return { ok: true, json: async () => ({}) } as Response;
    }) as unknown as typeof fetch;
    await releaseFetcher("0.1.0", fake)();
    await releaseFetcher("0.1.0-rc.1", fake)();
    expect(seen[0]!.url).toMatch(/\/releases\/latest$/);
    expect(seen[1]!.url).toMatch(/\/releases\?per_page=10$/);
    expect(seen[0]!.headers["User-Agent"]).toBe("t48-pro-programmer");
    expect(Object.keys(seen[0]!.headers).sort()).toEqual(["Accept", "User-Agent"]);
  });

  it("can be pointed at another API base (used by the end-to-end tests)", async () => {
    let seen = "";
    const fake = (async (url: string) => {
      seen = url;
      return { ok: true, json: async () => ({}) } as Response;
    }) as unknown as typeof fetch;
    await releaseFetcher("0.1.0", fake, "http://127.0.0.1:1234/repos/x/y")();
    expect(seen).toBe("http://127.0.0.1:1234/repos/x/y/releases/latest");
  });

  it("treats an HTTP error as a failure", async () => {
    const fake = (async () => ({ ok: false, status: 403 }) as Response) as unknown as typeof fetch;
    await expect(releaseFetcher("0.1.0", fake)()).rejects.toThrow(/403/);
  });
});
