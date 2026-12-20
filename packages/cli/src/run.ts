import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  DeviceNotFoundError,
  InvalidDataError,
  describeFailure,
  SelfTestRefusedError,
  T48Device,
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
import { CalcError, FormatError } from "@t48/core/tools";
import { UsageError, readInput } from "./common";
import { parsePulls, readDiagnostics, runCliSelfTest } from "./diag";
import { ProfileProblem, prepareJob } from "./job";
import { detectLang, translator } from "./i18n";
import { toolCommand } from "./tools-commands";

export interface CliIo {
  stdout(text: string): void;
  stderr(text: string): void;
  /** Optional live progress line (only used outside --json and --quiet). */
  progress?(text: string): void;
}

export interface CliDeps {
  /** `chip`: the chip of the command, so that a simulated programmer can answer that chip's ID. */
  createTransport(options: { simulator: boolean; chip?: ChipEntry }): Transport;
  loadChips?(): ChipDatabase;
  signal?: AbortSignal;
  env?: Record<string, string | undefined>;
}

const OPTIONS = {
  json: { type: "boolean" },
  simulator: { type: "boolean" },
  quiet: { type: "boolean" },
  help: { type: "boolean" },
  force: { type: "boolean" },
  "ignore-chip-id": { type: "boolean" },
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
  bits: { type: "string" },
  signed: { type: "boolean" },
  algo: { type: "string" },
  to: { type: "string" },
  start: { type: "string" },
  "accept-changed": { type: "boolean" },
  pulls: { type: "string" },
  scan: { type: "boolean" },
  "socket-empty": { type: "boolean" },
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

const EXIT_CODES: Readonly<Record<string, number>> = {
  USAGE: 2,
  SELFTEST_REFUSED: 2,
  INVALID_DATA: 2,
  UNSUPPORTED_CHIP: 2,
  DEVICE_NOT_FOUND: 3,
  DEVICE_BUSY: 3,
  DEVICE_ACCESS: 3,
  DEVICE_LOST: 3,
  TRANSPORT: 3,
  PREFLIGHT_FAILED: 4,
  CHIP_ID_MISMATCH: 4,
  VERIFY_FAILED: 5,
  OVERCURRENT: 6,
  ABORTED: 130,
};

function toFailure(error: unknown): Failure {
  if (error instanceof UsageError) return { code: "USAGE", exit: 2, message: error.message };
  if (error instanceof CalcError) return { code: "CALC_ERROR", exit: 2, message: error.message };
  if (error instanceof FormatError)
    return { code: "FORMAT_ERROR", exit: 2, message: error.message };
  if (error instanceof ProfileProblem) return { code: error.code, exit: 2, message: error.message };
  const failure = describeFailure(error);
  return { ...failure, exit: EXIT_CODES[failure.code] ?? 1 };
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
    chipId: values["ignore-chip-id"] ? "ignore" : "check",
    onProgress:
      json || values.quiet || !io.progress
        ? undefined
        : (done, total) => io.progress?.(`${Math.floor((done / total) * 100)}%`),
  });

  const connect = (chip?: ChipEntry): Promise<T48Device> =>
    T48Device.connect(deps.createTransport({ simulator: values.simulator === true, chip }));
  const withDevice = async <T>(
    work: (device: T48Device) => Promise<T>,
    chip?: ChipEntry,
  ): Promise<T> => {
    const device = await connect(chip);
    try {
      return await work(device);
    } finally {
      await device.close().catch(() => undefined);
    }
  };
  const loadChips = (): ChipDatabase => (deps.loadChips ?? (() => defaultChips(env)))();

  const doRead = async (
    chip: ChipEntry,
    out: string,
    extra: Record<string, unknown> = {},
  ): Promise<number> => {
    const data = await withDevice((d) => readChip(d, chip, events()), chip);
    await writeFile(out, data);
    emit(
      { ok: true, command, ...extra, chip: chip.id, bytes: data.length, file: out },
      t("read.done", { bytes: data.length, chip: chip.name, file: out }),
    );
    return 0;
  };

  const doVerify = async (
    chip: ChipEntry,
    expected: Uint8Array,
    extra: Record<string, unknown> = {},
  ): Promise<number> => {
    const result = await withDevice((d) => verifyChip(d, chip, expected, events()), chip);
    if (result.ok) {
      emit({ ok: true, command, ...extra }, t("verify.ok"));
      return 0;
    }
    emit(
      {
        ok: false,
        command,
        ...extra,
        firstMismatch: result.firstMismatch,
        expected: result.expected,
        actual: result.actual,
      },
      t("verify.mismatch", { address: result.firstMismatch.toString(16) }),
    );
    return 5;
  };

  const doWrite = async (
    chip: ChipEntry,
    data: Uint8Array,
    force: boolean,
    extra: Record<string, unknown> = {},
  ): Promise<number> => {
    const fit = checkWriteSize(chip, data.length);
    if (!fit.ok) throw new InvalidDataError(fit.reason);
    if (values["dry-run"]) {
      const report = await withDevice(
        (d) =>
          preflight(d, chip, {
            operation: "write",
            chipId: values["ignore-chip-id"] ? "ignore" : "check",
          }),
        chip,
      );
      emit(
        {
          ok: report.ok,
          command,
          ...extra,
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
    const result = await withDevice(
      (d) =>
        safeWrite(d, chip, data, {
          ...events(),
          backupDir: values["backup-dir"] ?? "t48-backups",
          force,
          ignoreChipId: values["ignore-chip-id"] === true,
        }),
      chip,
    );
    emit(
      {
        ok: true,
        command,
        ...extra,
        chip: chip.id,
        verified: true,
        backup: result.backup.fileName,
        preflight: result.report,
      },
      t("write.done", { chip: chip.name, backup: result.backup.fileName }),
    );
    return 0;
  };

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
        if (!values.out) throw new UsageError("Missing --out FILE.");
        return await doRead(chip, values.out);
      }
      case "verify": {
        const chip = resolveChip(loadChips(), values.chip);
        return await doVerify(chip, await readInput(values.in));
      }
      case "write": {
        const chip = resolveChip(loadChips(), values.chip);
        const data = await readInput(values.in);
        const fit = checkWriteSize(chip, data.length);
        if (!fit.ok) throw new InvalidDataError(fit.reason);
        return await doWrite(chip, data, values.force === true);
      }
      case "diag": {
        const pulls = parsePulls(values.pulls);
        const reading = await withDevice((d) =>
          readDiagnostics(d, { pulls, scan: values.scan === true }),
        );
        const level = t(`diag.usb.${reading.usb.level}`);
        const high = reading.pins.flatMap((p, i) => (p ? [i + 1] : []));
        const lines = [
          t("diag.device", {
            firmware: reading.device.firmware,
            speed: reading.device.usbSpeedMbps ?? "?",
          }),
          t("diag.usb", { volts: reading.rails.usb.toFixed(2), level }),
          t("diag.rails"),
          t("diag.rail", { name: "VPP", volts: reading.rails.vpp.toFixed(2) }),
          t("diag.rail", { name: "VCC", volts: reading.rails.vcc.toFixed(2) }),
          t("diag.rail", { name: "VCCIO", volts: reading.rails.vccio.toFixed(2) }),
          t("diag.overcurrent", {
            state: reading.overcurrent ? t("diag.reported") : t("diag.none"),
          }),
          t("diag.pins", {
            pulls: reading.pulls,
            list: high.length ? high.join(", ") : t("diag.nothing"),
          }),
        ];
        const scan = reading.scan;
        if (scan) {
          if (scan.stuck.length === 0) lines.push(t("diag.scan.clean"));
          else {
            lines.push(t("diag.scan.found", { count: scan.stuck.length }));
            for (const s of scan.stuck)
              lines.push(t("diag.scan.pin", { pin: s.pin, kind: s.class.replace("-", " ") }));
          }
          lines.push(t("diag.scan.note"));
        }
        const out: Record<string, unknown> = {
          ok: true,
          command,
          ...reading,
          ...(scan ? { scan: { ...scan, note: "This is not a contact test." } } : {}),
        };
        emit(out, lines.join("\n"));
        if (reading.overcurrent) return 6;
        return scan && scan.stuck.length > 0 ? 5 : 0;
      }
      case "selftest": {
        // The self-test drives voltages onto every pin: the caller must say the socket is empty.
        if (values["socket-empty"] !== true) {
          throw new SelfTestRefusedError(
            "The self-test drives voltages onto every pin of the socket. Remove any chip and run again with --socket-empty.",
          );
        }
        const report = await withDevice((d) => runCliSelfTest(d, true, deps.signal));
        const failed = report.checks.filter((c) => !c.ok);
        const lines = report.ok
          ? [t("selftest.passed", { total: report.checks.length })]
          : [
              t("selftest.failed", { errors: report.errors, total: report.checks.length }),
              ...failed.map((c) =>
                t("selftest.item", {
                  group: c.group,
                  pin: c.pin !== undefined ? ` pin ${c.pin}` : "",
                  message: c.message,
                }),
              ),
            ];
        emit(
          {
            ok: report.ok,
            command,
            errors: report.errors,
            total: report.checks.length,
            failed,
          },
          lines.join("\n"),
        );
        return report.ok ? 0 : 5;
      }
      case "job": {
        // A profile can never switch safety checks off, so --force and --ignore-chip-id are refused here.
        if (values.force || values["ignore-chip-id"]) {
          throw new UsageError(
            `A profile cannot be run with ${values.force ? "--force" : "--ignore-chip-id"}: its safety checks cannot be switched off.`,
          );
        }
        const file = rest[0];
        if (!file) throw new UsageError("Missing the profile file. Usage: t48 job FILE.json");
        const { profile, chip, data } = await prepareJob(file, loadChips(), {
          acceptChanged: values["accept-changed"] === true,
        });
        const extra = { profile: profile.name, action: profile.action };
        if (profile.action === "read") {
          if (!values.out) throw new UsageError("A read profile needs --out FILE.");
          return await doRead(chip, values.out, extra);
        }
        if (profile.action === "verify") return await doVerify(chip, data!, extra);
        return await doWrite(chip, data!, false, extra);
      }
      case "calc":
      case "checksum":
      case "diff":
      case "convert":
        return await toolCommand(command, rest, values, emit);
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
