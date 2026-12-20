import { bytesToAscii } from "./numbers";

export interface Inspection {
  int8?: number;
  uint8?: number;
  int16le?: number;
  uint16le?: number;
  int16be?: number;
  uint16be?: number;
  int32le?: number;
  uint32le?: number;
  int32be?: number;
  uint32be?: number;
  int64le?: bigint;
  int64be?: bigint;
  float32le?: number;
  float64le?: number;
  ascii: string;
}

/** The bytes at `offset` read as every common data type; what does not fit before the end is left out. */
export function inspect(data: Uint8Array, offset: number): Inspection {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const left = data.length - offset;
  const when = <T>(size: number, read: () => T): T | undefined =>
    offset >= 0 && left >= size ? read() : undefined;
  return {
    int8: when(1, () => view.getInt8(offset)),
    uint8: when(1, () => view.getUint8(offset)),
    int16le: when(2, () => view.getInt16(offset, true)),
    uint16le: when(2, () => view.getUint16(offset, true)),
    int16be: when(2, () => view.getInt16(offset, false)),
    uint16be: when(2, () => view.getUint16(offset, false)),
    int32le: when(4, () => view.getInt32(offset, true)),
    uint32le: when(4, () => view.getUint32(offset, true)),
    int32be: when(4, () => view.getInt32(offset, false)),
    uint32be: when(4, () => view.getUint32(offset, false)),
    int64le: when(8, () => view.getBigInt64(offset, true)),
    int64be: when(8, () => view.getBigInt64(offset, false)),
    float32le: when(4, () => view.getFloat32(offset, true)),
    float64le: when(8, () => view.getFloat64(offset, true)),
    ascii: offset >= 0 ? bytesToAscii(data.subarray(offset, offset + 8)) : "",
  };
}
