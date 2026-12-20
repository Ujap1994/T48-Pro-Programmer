import { scanPins, type PinClass, type T48Device } from "@t48/core";
import type { DiagEvent, PullMode } from "../shared/api";

/** Pins are read this often; the voltage conversion alone takes about 30 ms on the device. */
export const LIVE_PINS_MS = 200;
/** The rails are measured on every fifth pin sample: about once a second. */
export const LIVE_RAILS_EVERY = 5;

/**
 * One diagnostics session: the programmer stays open, the pins are read about five times a second and the rails
 * about once a second, until the session is stopped or the programmer fails. All access to the device is
 * serialised, so a pull change or a scan never overlaps with a sample.
 */
export class LiveSession {
  private timer: ReturnType<typeof setInterval> | undefined;
  private chain: Promise<unknown> = Promise.resolve();
  private samples = 0;
  private busy = false;
  private ended = false;

  constructor(
    private readonly device: T48Device,
    private pulls: PullMode,
    private readonly emit: (event: DiagEvent) => void,
    /** Called once when the session ends by itself (the programmer failed). */
    private readonly onFailed: (error: unknown) => void,
  ) {}

  async start(): Promise<void> {
    await this.applyPulls(this.pulls);
    this.timer = setInterval(() => void this.tick(), LIVE_PINS_MS);
    void this.tick();
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work, work);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async applyPulls(mode: PullMode): Promise<void> {
    if (mode === "none") {
      if (this.samples > 0 || this.pulls !== "none") await this.device.resetPinDrivers();
    } else {
      await this.device.setPulls(mode);
    }
  }

  private async tick(): Promise<void> {
    if (this.busy || this.ended) return; // never queue samples behind a slow one
    this.busy = true;
    try {
      await this.serial(async () => {
        if (this.ended) return;
        const sample = await this.device.readPins();
        const rails =
          this.samples % LIVE_RAILS_EVERY === 0 ? await this.device.measureRails() : undefined;
        this.samples++;
        this.emit({
          type: "sample",
          pins: sample.levels,
          overcurrent: sample.overcurrent,
          ...(rails ? { rails } : {}),
          at: Date.now(),
        });
      });
    } catch (error) {
      await this.fail(error);
    } finally {
      this.busy = false;
    }
  }

  async setPulls(mode: PullMode): Promise<void> {
    await this.serial(async () => {
      if (this.ended) return;
      await this.applyPulls(mode);
      this.pulls = mode;
    });
  }

  /** Scans the pins on the live device; the live pull is put back afterwards. */
  scan(): Promise<{ classes: PinClass[]; overcurrent: boolean }> {
    return this.serial(async () => {
      const result = await scanPins(this.device);
      if (this.pulls !== "none") await this.device.setPulls(this.pulls);
      return result;
    });
  }

  private async fail(error: unknown): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    if (this.timer) clearInterval(this.timer);
    // Even a failed session releases the pin drivers and pulls if the programmer still listens.
    await this.device.resetPinDrivers().catch(() => undefined);
    await this.device.close().catch(() => undefined);
    this.onFailed(error);
  }

  /** Ends the session: the pin drivers are released and the programmer is closed. */
  async stop(): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    if (this.timer) clearInterval(this.timer);
    await this.chain; // let a sample in flight finish
    await this.device.resetPinDrivers().catch(() => undefined);
    await this.device.close().catch(() => undefined);
    this.emit({ type: "ended", reason: "stopped" });
  }
}
