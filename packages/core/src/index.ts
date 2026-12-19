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
