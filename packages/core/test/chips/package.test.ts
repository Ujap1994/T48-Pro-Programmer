import { describe, expect, it } from "vitest";
import { decodePackage, packageLabel } from "../../src/chips/package";

// Values taken from the 24LC64 entry of the chip database (verified on the real chip).
const LC64 = { packageDetails: 0x08000b00, pinMap: 0x0000806b };

describe("decodePackage", () => {
  it("decodes the 24LC64 entry", () => {
    expect(decodePackage(LC64)).toEqual({
      pinCount: 8,
      plcc: false,
      adapterCode: 0,
      icspCode: 0x0b,
      smd: false,
      firmwarePinMap: 0x6b,
      supportedBy: { tl866ii: true, t48: true, t56: true },
    });
  });

  it("maps PLCC adapter codes in the pin-count field to real pin counts", () => {
    expect(decodePackage({ packageDetails: 0x3d000000, pinMap: 0 })).toMatchObject({
      pinCount: 44,
      plcc: true,
    });
    expect(decodePackage({ packageDetails: 0x38000000, pinMap: 0 }).pinCount).toBe(20);
    expect(decodePackage({ packageDetails: 0x3e000000, pinMap: 0 }).pinCount).toBe(28);
    expect(decodePackage({ packageDetails: 0x3f000000, pinMap: 0 }).pinCount).toBe(32);
  });

  it("reads the supported-programmer flags and the SMD flag", () => {
    const t48Only = decodePackage({ packageDetails: 0x88000b00, pinMap: 0x4000806b });
    expect(t48Only.supportedBy).toEqual({ tl866ii: false, t48: true, t56: false });
    expect(t48Only.smd).toBe(true);
  });
});

describe("packageLabel", () => {
  const info = decodePackage(LC64);

  it("uses the @suffix of the chip name when present", () => {
    expect(packageLabel("24LC64@SOIC8", info)).toBe("SOIC8");
  });

  it("falls back to DIP<n> for a plain name and PLCC<n> for PLCC devices", () => {
    expect(packageLabel("24LC64", info)).toBe("DIP8");
    const plcc = decodePackage({ packageDetails: 0x3d000000, pinMap: 0 });
    expect(packageLabel("27C400", plcc)).toBe("PLCC44");
  });
});
