import { createChipDatabase, rowsToFile } from "../../src/chips/database";

const base = {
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
  flags: 0,
  chipInfo: 0,
  pinMap: 0x806b,
  packageDetails: 0x08000b00,
  config: null,
};

/** Test chips: a 24LC64 (programmable), and one the app can list but not program. */
export const testChips = createChipDatabase(
  rowsToFile(
    [
      { ...base, names: "24LC64,24LC64@SOIC8" },
      {
        ...base,
        manufacturer: "Acme",
        names: "FLASH1",
        type: 2,
        protocolId: 0x77,
        codeSize: 0x100,
      },
    ],
    "test",
  ),
);
