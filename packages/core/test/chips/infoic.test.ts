import { describe, expect, it } from "vitest";
import { parseInfoic } from "../../src/chips/infoic";

const ic = (name: string, pinMap: string, extra = "") => `
      <ic
          name="${name}"
          type="1"
          protocol_id="0x01"
          variant="0x1a01"
          read_buffer_size="0x80"
          write_buffer_size="0x20"
          code_memory_size="0x2000"
          data_memory_size="0x00"
          data_memory2_size="0x00"
          page_size="0x0020"
          pages_per_block="0x0000"
          chip_id="0x00000000"
          voltages="0x0000"
          pulse_delay="0x2710"
          flags="0x00100000"
          chip_info="0x0000"
          pin_map="${pinMap}"
          package_details="0x08000b00"
          config="NULL"
          ${extra}
      />`;

const XML = `<?xml version="1.0" encoding="utf-8"?>
<infoic>
  <database type="INFOICT76">
    <manufacturer name="OnlyT76">${ic("T76ONLY", "0x0000806b")}</manufacturer>
  </database>
  <database type="INFOIC2PLUS">
    <manufacturer name="Microchip">
      ${ic("24LC64,24LC64@SOIC8,24LC64@TSSOP8", "0x0000806b")}
      ${ic("T48ONLY", "0x4000806b")}
      ${ic("T56ONLY", "0x1000806b")}
      ${ic("TL866ONLY", "0x2000806b")}
      ${ic("T48AND56", "0x5000806b")}
    </manufacturer>
    <custom name="UserDefined">${ic("CUSTOMCHIP", "0x0000806b")}</custom>
  </database>
</infoic>`;

describe("parseInfoic (T48)", () => {
  const rows = parseInfoic(XML);

  it("reads only the INFOIC2PLUS database and skips custom devices", () => {
    expect(rows.map((r) => r.names)).not.toContain("T76ONLY");
    expect(rows.map((r) => r.names)).not.toContain("CUSTOMCHIP");
  });

  it("keeps entries valid for all programmers or flagged for the T48, drops the others", () => {
    expect(rows.map((r) => r.names)).toEqual([
      "24LC64,24LC64@SOIC8,24LC64@TSSOP8",
      "T48ONLY",
      "T48AND56",
    ]);
  });

  it("converts numeric attributes and keeps the manufacturer", () => {
    expect(rows[0]).toMatchObject({
      manufacturer: "Microchip",
      type: 1,
      protocolId: 1,
      variant: 0x1a01,
      readBuffer: 0x80,
      writeBuffer: 0x20,
      codeSize: 0x2000,
      dataSize: 0,
      dataSize2: 0,
      pageSize: 0x20,
      pagesPerBlock: 0,
      chipId: 0,
      voltages: 0,
      pulseDelay: 0x2710,
      flags: 0x00100000,
      chipInfo: 0,
      pinMap: 0x806b,
      packageDetails: 0x08000b00,
      config: null,
    });
  });
});
