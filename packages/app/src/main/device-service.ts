import {
  T48Device,
  checkWriteSize,
  describeFailure,
  readChip,
  safeWrite,
  verifyChip,
  type ChipDatabase,
  type JobEvents,
  type Transport,
} from "@t48/core";
import type { DeviceState, JobEvent, JobOutcome, JobSpec } from "../shared/api";

/** A second job was requested while one is still running. */
export class JobBusyError extends Error {
  constructor() {
    super("Another job is already running.");
    this.name = "JobBusyError";
  }
}

export interface DeviceServiceDeps {
  createTransport(): Transport;
  chips: ChipDatabase;
  backupDir(): string;
  now?(): Date;
}

/**
 * Owns all access to the programmer. The USB interface is held only while a
 * job runs (or for a split second when probing), so other programs can use the
 * programmer in between. Exactly one job runs at a time.
 */
export class DeviceService {
  private controller: AbortController | undefined;
  private lastState: DeviceState = { connected: false };
  /** The probe that is running right now; the interface is exclusive, so jobs wait for it. */
  private probing: Promise<DeviceState> | undefined;

  constructor(private readonly deps: DeviceServiceDeps) {}

  get busy(): boolean {
    return this.controller !== undefined;
  }

  /** Is a T48 reachable? While a job runs the last known state is returned. */
  probe(): Promise<DeviceState> {
    if (this.busy) return Promise.resolve(this.lastState);
    this.probing ??= this.probeOnce().finally(() => {
      this.probing = undefined;
    });
    return this.probing;
  }

  private async probeOnce(): Promise<DeviceState> {
    try {
      const device = await T48Device.connect(this.deps.createTransport());
      const info = device.info;
      await device.close().catch(() => undefined);
      this.lastState = { connected: true, info };
    } catch (error) {
      const { code, message } = describeFailure(error);
      this.lastState = { connected: false, error: { code, message } };
    }
    return this.lastState;
  }

  cancel(): void {
    this.controller?.abort();
  }

  async runJob(spec: JobSpec, emit: (event: JobEvent) => void): Promise<JobOutcome> {
    if (this.controller) throw new JobBusyError();
    const controller = new AbortController();
    this.controller = controller;
    try {
      await this.probing; // never claim the interface while a probe still holds it
      const chip = this.deps.chips.get(spec.chipId);
      if (!chip) {
        return fail("UNKNOWN_CHIP", `Unknown chip "${spec.chipId}".`);
      }
      if (spec.kind !== "read") {
        const fit = checkWriteSize(chip, spec.data.length);
        if (!fit.ok) return fail("INVALID_DATA", fit.reason);
      }
      emit({ type: "started", kind: spec.kind, chipId: spec.chipId });
      const events: JobEvents = {
        signal: controller.signal,
        onPhase: (phase) => emit({ type: "phase", phase }),
        onProgress: (done, total) => emit({ type: "progress", done, total }),
      };
      const device = await T48Device.connect(this.deps.createTransport());
      try {
        switch (spec.kind) {
          case "read":
            return {
              ok: true,
              result: { kind: "read", data: await readChip(device, chip, events) },
            };
          case "verify": {
            const result = await verifyChip(device, chip, spec.data, events);
            return { ok: true, result: { kind: "verify", ...result } };
          }
          case "write": {
            const written = await safeWrite(device, chip, spec.data, {
              ...events,
              backupDir: this.deps.backupDir(),
              force: spec.force === true,
              now: this.deps.now?.(),
            });
            return {
              ok: true,
              result: {
                kind: "write",
                backupFileName: written.backup.fileName,
                backupPath: written.backup.path,
                verified: true,
                preflight: written.report,
              },
            };
          }
        }
      } finally {
        await device.close().catch(() => undefined);
      }
    } catch (error) {
      const failure = describeFailure(error);
      if (failure.code.startsWith("DEVICE_") || failure.code === "TRANSPORT") {
        this.lastState = {
          connected: false,
          error: { code: failure.code, message: failure.message },
        };
      }
      return { ok: false, failure };
    } finally {
      this.controller = undefined;
    }
  }
}

function fail(code: string, message: string): JobOutcome {
  return { ok: false, failure: { code, message } };
}
