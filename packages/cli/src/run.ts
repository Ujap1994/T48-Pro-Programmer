import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  DeviceAccessError,
  DeviceBusyError,
  DeviceLostError,
  DeviceNotFoundError,
  InvalidDataError,
  JobAbortedError,
  OvercurrentError,
  PreflightFailedError,
  T48Device,
  TransportError,
  UnsupportedChipError,
  VerifyError,
  checkWriteSize,
  createChipDatabase,
  preflight,
  readChip,
  safeWrite,
  verifyChip,
  type ChipDatabase,
  type ChipEntry,
  type JobEvents,
  type Transport,
} from "@t48/core";
import { readChipsFile } from "@t48/core/chips-file";
import { detectLang, translator } from "./i18n";

export interface CliIo {
  stdout(text: string): void;
  stderr(text: string): void;
  /** Optional live progress line (only used outside --json and --quiet). */
  progress?(text: string): void;
}

export interface CliDeps {
  createTransport(options: { simulator: boolean }): Transport;
  loadChips?(): ChipDatabase;
  signal?: AbortSignal;
  env?: Record<string, string | undefined>;
}

class UsageError extends Error {}

const OPTIONS = {
  json: { type: "boolean" },
  simulator: { type: "boolean" },
  quiet: { type: "boolean" },
  help: { type: "boolean" },
  force: { type: "boolean" },
  "dry-run": { type: "boolean" },
  lang: { type: "string" },
  chip: { type: "string" },
  out: { type: "string" },
  in: { type: "string" },
  "backup-dir": { type: "string" },
  manufacturer: { type: "string" },
  type: { type: "string" },
  package: { type: "string" },
  support: { type: "string" },
  limit: { type: "string" },
} as const;

function defaultChips(env: Record<string, string | undefined>): ChipDatabase {
  const candidates = [
    env.T48_CHIPS_FILE,
    fileURLToPath(new URL("../../../data/chips.json", import.meta.url)),
    fileURLToPath(new URL("./chips.json", import.meta.url)),
  ];
  const path = candidates.find((c) => c && existsSync(c));
  if (!path) throw new Error("Chip list not found. Set T48_CHIPS_FILE to the path of chips.json.");
  return createChipDatabase(readChipsFile(path));
}

function resolveChip(db: ChipDatabase, spec: string | undefined): ChipEntry {
  if (!spec) throw new UsageError("Missing --chip. Search with: t48 chips <query>");
  const byId = db.get(spec);
  if (byId) return byId;
  const byName = db.chips.filter((c) => c.name.toLowerCase() === spec.toLowerCase());
  if (byName.length === 1) return byName[0]!;
  if (byName.length > 1) {
    const ids = byName.slice(0, 10).map((c) => c.id);
    throw new UsageError(
      `"${spec}" exists for several manufacturers. Use the full id, for example: ${ids.join(", ")}${byName.length > 10 ? ", ..." : ""}`,
    );
  }
  throw new UsageError(`Unknown chip "${spec}". Search with: t48 chips <query>`);
}

interface Failure {
  code: string;
  exit: number;
  message: string;
  extra?: Record<string, unknown>;
}

function toFailure(error: unknown): Failure {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof UsageError) return { code: "USAGE", exit: 2, message };
  if (error instanceof InvalidDataError) return { code: "INVALID_DATA", exit: 2, message };
  if (error instanceof UnsupportedChipError) return { code: "UNSUPPORTED_CHIP", exit: 2, message };
  if (error instanceof DeviceNotFoundError) return { code: "DEVICE_NOT_FOUND", exit: 3, message };
  if (error instanceof DeviceBusyError) return { code: "DEVICE_BUSY", exit: 3, message };
  if (error instanceof DeviceAccessError) return { code: "DEVICE_ACCESS", exit: 3, message };
  if (error instanceof DeviceLostError) return { code: "DEVICE_LOST", exit: 3, message };
  if (error instanceof TransportError) return { code: "TRANSPORT", exit: 3, message };
  if (error instanceof PreflightFailedError)
    return { code: "PREFLIGHT_FAILED", exit: 4, message, extra: { preflight: error.report } };
  if (error instanceof VerifyError)
    return { code: "VERIFY_FAILED", exit: 5, message, extra: { address: error.address } };
  if (error instanceof OvercurrentError) return { code: "OVERCURRENT", exit: 6, message };
  if (error instanceof JobAbortedError) return { code: "ABORTED", exit: 130, message };
  return { code: "ERROR", exit: 1, message };
}

export async function run(argv: string[], io: CliIo, deps: CliDeps): Promise<number> {
  const env = deps.env ?? {};
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    io.stderr(`${(error as Error).message}\n`);
    return 2;
  }
  const { values, positionals } = parsed;
  const t = translator(detectLang(values.lang, env));
  const json = values.json === true;
  const emit = (result: Record<string, unknown>, text: string): void => {
    io.stdout(json ? `${JSON.stringify(result)}\n` : `${text}\n`);
  };
  const [command, ...rest] = positionals;

  if (values.help || !command) {
    io.stderr(`${t("usage")}\n`);
    return values.help ? 0 : 2;
  }

  const events = (): JobEvents => ({
    signal: deps.signal,
    onProgress:
      json || values.quiet || !io.progress
        ? undefined
        : (done, total) => io.progress?.(`${Math.floor((done / total) * 100)}%`),
  });

  const connect = (): Promise<T48Device> =>
    T48Device.connect(deps.createTransport({ simulator: values.simulator === true }));
  const withDevice = async <T>(work: (device: T48Device) => Promise<T>): Promise<T> => {
    const device = await connect();
    try {
      return await work(device);
    } finally {
      await device.close().catch(() => undefined);
    }
  };
  const loadChips = (): ChipDatabase => (deps.loadChips ?? (() => defaultChips(env)))();

  try {
    switch (command) {
      case "chips": {
        const db = loadChips();
        const query = rest.join(" ");
        const hits = db.search(query, {
          manufacturer: values.manufacturer,
          type: values.type as ChipEntry["type"] | undefined,
          package: values.package,
          support: values.support as ChipEntry["support"] | undefined,
        });
        const limit = Number(values.limit ?? (json ? 200 : 25));
        const shown = hits.slice(0, limit);
        const lines = shown.map((c) => `${c.id}  [${c.package}, ${c.support}]`);
        emit(
          { ok: true, command, total: hits.length, chips: shown },
          [t("chips.found", { count: hits.length, shown: shown.length }), ...lines].join("\n"),
        );
        return 0;
      }
      case "devices": {
        try {
          const info = await withDevice(async (d) => d.info);
          emit(
            { ok: true, command, devices: [{ model: info.model, firmware: info.firmware }] },
            `${info.model} ${info.firmware}`,
          );
        } catch (error) {
          if (!(error instanceof DeviceNotFoundError)) throw error;
          emit({ ok: true, command, devices: [] }, t("devices.none"));
        }
        return 0;
      }
      case "info": {
        const info = await withDevice(async (d) => d.info);
        emit(
          { ok: true, command, device: info },
          [
            `${t("device.model")}: ${info.model}`,
            `${t("device.firmware")}: ${info.firmware}`,
            `${t("device.voltage")}: ${info.supplyVoltage.toFixed(2)} V`,
            `${t("device.speed")}: ${info.usbSpeedMbps ?? "?"} Mbit/s`,
          ].join("\n"),
        );
        return 0;
      }
      case "read": {
        const chip = resolveChip(loadChips(), values.chip);
        const out = values.out;
        if (!out) throw new UsageError("Missing --out FILE.");
        const data = await withDevice((d) => readChip(d, chip, events()));
        await writeFile(out, data);
        emit(
          { ok: true, command, chip: chip.id, bytes: data.length, file: out },
          t("read.done", { bytes: data.length, chip: chip.name, file: out }),
        );
        return 0;
      }
      case "verify": {
        const chip = resolveChip(loadChips(), values.chip);
        const expected = await readInput(values.in);
        const result = await withDevice((d) => verifyChip(d, chip, expected, events()));
        if (result.ok) {
          emit({ ok: true, command }, t("verify.ok"));
          return 0;
        }
        emit(
          {
            ok: false,
            command,
            firstMismatch: result.firstMismatch,
            expected: result.expected,
            actual: result.actual,
          },
          t("verify.mismatch", { address: result.firstMismatch.toString(16) }),
        );
        return 5;
      }
      case "write": {
        const chip = resolveChip(loadChips(), values.chip);
        const data = await readInput(values.in);
        const fit = checkWriteSize(chip, data.length);
        if (!fit.ok) throw new InvalidDataError(fit.reason);
        if (values["dry-run"]) {
          const report = await withDevice((d) => preflight(d, chip));
          emit(
            {
              ok: report.ok,
              command,
              dryRun: true,
              chip: chip.id,
              bytes: data.length,
              preflight: report,
            },
            [
              t("write.dryrun"),
              ...report.checks.map((c) => `  ${c.id}: ${c.status} - ${c.message}`),
            ].join("\n"),
          );
          return report.ok ? 0 : 4;
        }
        const result = await withDevice((d) =>
          safeWrite(d, chip, data, {
            ...events(),
            backupDir: values["backup-dir"] ?? "t48-backups",
            force: values.force === true,
          }),
        );
        emit(
          {
            ok: true,
            command,
            chip: chip.id,
            verified: true,
            backup: result.backup.fileName,
            preflight: result.report,
          },
          t("write.done", { chip: chip.name, backup: result.backup.fileName }),
        );
        return 0;
      }
      default:
        throw new UsageError(`Unknown command "${command}". Run: t48 --help`);
    }
  } catch (error) {
    const failure = toFailure(error);
    if (json) {
      io.stdout(
        `${JSON.stringify({ ok: false, command, error: { code: failure.code, message: failure.message }, ...failure.extra })}\n`,
      );
    } else {
      io.stderr(`${failure.message}\n`);
    }
    return failure.exit;
  }
}

async function readInput(path: string | undefined): Promise<Uint8Array> {
  if (!path) throw new UsageError("Missing --in FILE.");
  try {
    return new Uint8Array(await readFile(path));
  } catch {
    throw new UsageError(`Cannot read the file "${path}".`);
  }
}
