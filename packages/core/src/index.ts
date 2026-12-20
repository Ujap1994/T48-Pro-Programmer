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

export { T48Device } from "./t48/device";
export {
  ChipIdMismatchError,
  checkChipId,
  compareChipId,
  idByteCount,
  parseReadIdReply,
  type ChipIdCheck,
} from "./t48/chip-id";
export {
  assessUsbVoltage,
  classifyPin,
  scanPins,
  type PinClass,
  type UsbLevel,
} from "./diagnostics/analysis";
export {
  SelfTestOvercurrentError,
  SelfTestRefusedError,
  runSelfTest,
  type SelfTestCheck,
  type SelfTestGroup,
  type SelfTestOptions,
  type SelfTestReport,
} from "./diagnostics/selftest";
export {
  ALL_PINS,
  DiagCmd,
  GND_PINS,
  VCC_PINS,
  VPP_PINS,
  ZIF_PINS,
  buildDriverRequest,
  buildMeasureRequest,
  buildReadPinsRequest,
  buildSetOut,
  parseMeasureReply,
  parseReadPinsReply,
  type PinDriver,
  type PinSample,
  type Rails,
} from "./t48/diagnostics";
export type { DeviceInfo, DeviceStatus } from "./t48/commands";
export {
  BootloaderModeError,
  DeviceLostError,
  InvalidDataError,
  JobAbortedError,
  NotAT48Error,
  OvercurrentError,
  ProtocolError,
  T48Error,
  UnsupportedChipError,
  VerifyError,
} from "./t48/errors";
export { readChip, verifyChip, writeChip, type JobEvents } from "./t48/ops-i2c";
export { ReplayTransport, TraceMismatchError } from "./transport/replay";
export { parseTrace, serializeTrace, type Trace, type TraceEntry } from "./transport/trace";

export {
  preflight,
  PreflightFailedError,
  VERIFIED_FIRMWARE,
  type CheckId,
  type CheckStatus,
  type PreflightCheck,
  type PreflightReport,
} from "./safety/checks";
export { backupFileName, saveBackup, type SavedBackup } from "./safety/backup";
export {
  DUMP_SCHEMA,
  DumpHistory,
  DumpNotFoundError,
  isDumpId,
  type DumpKind,
  type DumpRecord,
} from "./history/dumps";
export {
  PROFILE_SCHEMA,
  MAX_IMAGE_BYTES,
  ProfileError,
  checkImage,
  checkProfileForChip,
  describeImage,
  parseProfile,
  serializeProfile,
  type ImageCheck,
  type Profile,
  type ProfileAction,
  type ProfileImage,
} from "./profiles/profile";
export { safeWrite, type SafeWriteOptions, type SafeWriteResult } from "./safety/safe-write";
export type { JobPhase, VerifyResult } from "./t48/ops-i2c";

export { SimulatorTransport, type SimulatorOptions } from "./simulator/simulator";

export { describeFailure, type Failure } from "./failure";
