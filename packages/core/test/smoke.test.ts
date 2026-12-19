import { describe, expect, it } from "vitest";
import { CORE_NAME, DeviceBusyError, T48_USB_IDS, UsbTransport } from "../src/index";

describe("core package", () => {
  it("exposes its name", () => {
    expect(CORE_NAME).toBe("t48-core");
  });

  it("exposes the transport API from the package entry", () => {
    expect(typeof UsbTransport).toBe("function");
    expect(new DeviceBusyError("x")).toBeInstanceOf(Error);
    expect(T48_USB_IDS).toEqual({ vid: 0xa466, pid: 0x0a53 });
  });
});
