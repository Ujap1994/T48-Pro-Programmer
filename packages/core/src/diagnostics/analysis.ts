import { classifyPin, type PinClass } from "../tools/diagnostics";
import type { T48Device } from "../t48/device";
import { ALL_PINS } from "../t48/diagnostics";

export { assessUsbVoltage, classifyPin, type PinClass, type UsbLevel } from "../tools/diagnostics";

/**
 * Samples every pin with a pull-down and with a pull-up (resistors only, nothing is driven) and classifies it.
 * A pin that does not follow the pulls is held by something: a short, a bridge, or a driven circuit. This is not a
 * contact test and says nothing about whether a chip sits correctly. The pin drivers are released afterwards.
 */
export async function scanPins(
  device: T48Device,
): Promise<{ classes: PinClass[]; overcurrent: boolean }> {
  try {
    await device.setPulls("down");
    const down = await device.readPins();
    await device.setPulls("up");
    const up = await device.readPins();
    return {
      classes: Array.from({ length: ALL_PINS }, (_, i) =>
        classifyPin(down.levels[i] ?? false, up.levels[i] ?? false),
      ),
      overcurrent: down.overcurrent || up.overcurrent,
    };
  } finally {
    await device.resetPinDrivers().catch(() => undefined);
  }
}
