import { describe, expect, it } from "vitest";
import { CORE_NAME } from "../src/index";

describe("core package", () => {
  it("exposes its name", () => {
    expect(CORE_NAME).toBe("t48-core");
  });
});
