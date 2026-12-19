export class T48Error extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** The connected programmer is not a T48. */
export class NotAT48Error extends T48Error {}

/** The programmer runs its bootloader (no valid firmware); the app never touches it. */
export class BootloaderModeError extends T48Error {}

/** The programmer reported over-current right after power-up or during a job. */
export class OvercurrentError extends T48Error {}

/** The programmer stopped answering during a job (unplugged, power loss, USB error). */
export class DeviceLostError extends T48Error {}

/** The job was cancelled by the user. */
export class JobAbortedError extends T48Error {}

/** The chip is outside what this implementation can drive. */
export class UnsupportedChipError extends T48Error {}

/** The data to write does not fit the chip (for example a file of the wrong size). */
export class InvalidDataError extends T48Error {}

/** Data read back differs from the data written (or from the expected file). */
export class VerifyError extends T48Error {
  constructor(
    public readonly address: number,
    public readonly expected: number | undefined,
    public readonly actual: number | undefined,
  ) {
    super(
      `Verification failed at address 0x${address.toString(16)}` +
        (expected === undefined || actual === undefined
          ? "."
          : `: expected 0x${expected.toString(16).padStart(2, "0")}, found 0x${actual.toString(16).padStart(2, "0")}.`),
    );
  }
}

/** The programmer answered in a way the protocol does not allow. */
export class ProtocolError extends T48Error {}
