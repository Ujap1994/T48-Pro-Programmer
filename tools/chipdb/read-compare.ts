/**
 * Compares the requests our read sends with the requests the reference tool (minipro, run against a fake USB
 * layer, see tools/trace/begin-reference.sh) sends for the same chip. No programmer is involved on either side.
 *
 *   npx tsx tools/chipdb/read-compare.ts <minipro-workdir> [--all] [--fixture <out.jsonl>] [--jobs <n>]
 *
 * Default: a stratified sample (every protocol / has-ID / block-size combination, the smallest and the largest
 * chip of up to 2 MiB, and one whose size is not a multiple of the block size), compared request by request over
 * the WHOLE read. `--all`: every readable chip, compared over the first requests only (the preamble: version,
 * power-up, chip ID check, the first blocks), which is where the families differ. `--fixture` writes the sample's
 * digests for the unit test (packages/core/test/t48/read-reference.test.ts). Exit code 1 when a chip differs.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { createChipDatabase } from "../../packages/core/src/chips/database";
import { readChipsFile } from "../../packages/core/src/chips/file";
import type { ChipEntry } from "../../packages/core/src/chips/types";
import { SimulatorTransport } from "../../packages/core/src/simulator/simulator";
import { T48Device } from "../../packages/core/src/t48/device";
import { readChip } from "../../packages/core/src/t48/ops-i2c";
import type { Transport } from "../../packages/core/src/transport/transport";

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};
const fixturePath = option("--fixture");
const all = args.includes("--all");
const jobs = Number(option("--jobs")) || Math.max(2, cpus().length - 1);
const workdir = args.find(
  (a, i) => !a.startsWith("--") && !["--fixture", "--jobs"].includes(args[i - 1] ?? ""),
);
if (!workdir) {
  console.error(
    "usage: read-compare.ts <minipro-workdir> [--all] [--fixture <out.jsonl>] [--jobs <n>]",
  );
  process.exit(2);
}
const HEAD = all ? 24 : Infinity; // requests compared per chip
const SAMPLE_MAX_BYTES = 2 * 1024 * 1024;

const db = createChipDatabase(
  readChipsFile(new URL("../../data/chips.json", import.meta.url).pathname),
);
// The reference finds a chip by name and takes the first entry of that name; its database is in the same order as ours.
const firstOfName = new Map<string, ChipEntry>();
for (const c of db.chips) if (!firstOfName.has(c.name)) firstOfName.set(c.name, c);
const unique = (c: ChipEntry): boolean => firstOfName.get(c.name) === c;

const readable = db.chips.filter((c) => c.canRead);
const candidates = readable.filter(unique);
console.log(
  `${readable.length} readable chips, ${candidates.length} that the reference can be asked for by name (the first entry of a name).`,
);

function pickSample(chips: ChipEntry[]): ChipEntry[] {
  const groups = new Map<string, ChipEntry[]>();
  for (const c of chips) {
    if (c.codeSize > SAMPLE_MAX_BYTES) continue;
    const key = `${c.protocolId}|${c.chipId !== 0}|${c.readBuffer}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(c);
  }
  const picked = new Set<ChipEntry>();
  for (const list of groups.values()) {
    list.sort((a, b) => a.codeSize - b.codeSize);
    picked.add(list[0]!);
    picked.add(list.at(-1)!);
    const odd = list.find((c) => c.codeSize % c.readBuffer !== 0);
    if (odd) picked.add(odd);
  }
  return [...picked];
}
const chips = all ? candidates : pickSample(candidates);
console.log(
  `comparing ${chips.length} chips${all ? ` (first ${HEAD} requests each)` : " (whole reads)"} ...`,
);

/** The requests the reference sends (command endpoint), as hex; stops after `limit` requests. */
function reference(chip: ChipEntry, limit: number): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const out = join(
      tmpdir(),
      `t48-readcmp-${process.pid}-${Math.random().toString(36).slice(2)}.bin`,
    );
    const child = spawn(join(workdir!, "minipro"), ["-p", chip.name, "-r", out, "-y"], {
      env: { ...process.env, MINIPRO_HOME: workdir },
      stdio: ["ignore", "pipe", "ignore"],
    });
    let text = "";
    let found: string[] = [];
    const scan = (final: boolean): void => {
      const matches = [...text.matchAll(/OUT (\d+) ([0-9a-f]+)/g)];
      // The last match may still be growing unless the stream ended.
      found = matches.slice(0, final ? undefined : -1).map((m) => m[2]!);
    };
    child.stdout.on("data", (chunk: Buffer) => {
      text += chunk.toString("latin1");
      if (limit !== Infinity) {
        scan(false);
        if (found.length >= limit) child.kill("SIGKILL");
      }
    });
    child.on("error", reject);
    child.on("close", () => {
      scan(true);
      resolve(found.slice(0, limit));
    });
  });
}

class Capture implements Transport {
  readonly requests: string[] = [];
  constructor(
    private readonly inner: Transport,
    private readonly limit: number,
  ) {}
  open = () => this.inner.open();
  close = () => this.inner.close();
  async write(endpoint: number, data: Uint8Array, timeoutMs?: number): Promise<void> {
    if (endpoint === 0x01) {
      this.requests.push(Buffer.from(data).toString("hex"));
      if (this.requests.length > this.limit) throw new Stop();
    }
    await this.inner.write(endpoint, data, timeoutMs);
  }
  read = (endpoint: number, length: number, timeoutMs?: number) =>
    this.inner.read(endpoint, length, timeoutMs);
}
class Stop extends Error {}

/** The requests our read sends, with the simulator answering the right chip ID. */
async function ours(chip: ChipEntry, limit: number): Promise<string[]> {
  const sim = new SimulatorTransport({ id: { value: chip.chipId } });
  const capture = new Capture(sim, limit);
  const device = await T48Device.connect(capture);
  try {
    await readChip(device, chip);
  } catch (error) {
    if (!(error instanceof Stop) && !(error instanceof Error && error.cause instanceof Stop))
      throw error;
  }
  return capture.requests.slice(0, limit);
}

interface Result {
  chip: ChipEntry;
  same: boolean;
  firstDifference?: number;
  reference: string[];
  ours: string[];
}

async function compare(chip: ChipEntry): Promise<Result> {
  const [ref, mine] = await Promise.all([reference(chip, HEAD), ours(chip, HEAD)]);
  const length = Math.max(ref.length, mine.length);
  let at = -1;
  for (let i = 0; i < length; i++) {
    if (ref[i] !== mine[i]) {
      at = i;
      break;
    }
  }
  return {
    chip,
    same: at === -1,
    firstDifference: at === -1 ? undefined : at,
    reference: ref,
    ours: mine,
  };
}

const results: Result[] = [];
let next = 0;
let done = 0;
await Promise.all(
  Array.from({ length: jobs }, async () => {
    while (next < chips.length) {
      const chip = chips[next++]!;
      results.push(await compare(chip));
      if (++done % 500 === 0) console.log(`  ${done}/${chips.length}`);
    }
  }),
);

const different = results.filter((r) => !r.same);
const byProtocol = new Map<number, { same: number; different: number }>();
for (const r of results) {
  const e = byProtocol.get(r.chip.protocolId) ?? { same: 0, different: 0 };
  if (r.same) e.same++;
  else e.different++;
  byProtocol.set(r.chip.protocolId, e);
}
for (const [p, e] of [...byProtocol].sort((a, b) => a[0] - b[0])) {
  console.log(
    `  protocol 0x${p.toString(16).padStart(2, "0")}: ${e.same} identical, ${e.different} different`,
  );
}
console.log(
  `${results.length - different.length} of ${results.length} chips send exactly the reference's requests.`,
);
for (const r of different.slice(0, 25)) {
  const i = r.firstDifference!;
  console.log(
    `DIFF ${r.chip.id} (proto 0x${r.chip.protocolId.toString(16)}, id ${r.chip.chipId.toString(16)}) at request ${i} of ${r.reference.length}/${r.ours.length}\n    ref:  ${r.reference[i] ?? "(none)"}\n    ours: ${r.ours[i] ?? "(none)"}`,
  );
}

if (fixturePath && !all) {
  const lines = results
    .sort((a, b) => a.chip.id.localeCompare(b.chip.id))
    .map((r) =>
      JSON.stringify({
        id: r.chip.id,
        requests: r.reference.length,
        sha256: createHash("sha256").update(r.reference.join("\n")).digest("hex"),
        head: r.reference.slice(0, 8),
        tail: r.reference.slice(-2),
      }),
    );
  writeFileSync(fixturePath, lines.join("\n") + "\n");
  console.log(`wrote ${lines.length} fixture lines to ${fixturePath}`);
}
process.exit(different.length > 0 ? 1 : 0);
