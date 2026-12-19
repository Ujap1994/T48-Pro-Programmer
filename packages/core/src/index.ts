export const CORE_NAME = "t48-core";

export {
  DeviceAccessError,
  DeviceBusyError,
  DeviceNotFoundError,
  TransportError,
  TransportTimeoutError,
  type Transport,
} from "./transport/transport";
export {
  T48_USB_IDS,
  UsbTransport,
  classifyUsbError,
  type UsbBackend,
  type UsbErrorKind,
  type UsbPort,
} from "./transport/usb";

export {
  checkWriteSize,
  createChipDatabase,
  expectedSize,
  rowsToFile,
  type ChipDatabase,
  type ChipsFile,
} from "./chips/database";
export { decodePackage, packageLabel, type PackageInfo } from "./chips/package";
export type { ChipEntry, ChipFilter, ChipType, SupportLevel } from "./chips/types";
