/** Register descriptions (decoded bit by bit) and their display settings. Pure TypeScript. */

export interface RegisterBit {
  name: string;
  from: number;
  to: number;
  description?: string;
  values?: Record<string, string>;
}

export interface RegisterDef {
  address: number;
  name: string;
  description?: string;
  bits: RegisterBit[];
}

export interface RegisterMap {
  format: "t48-registers/1";
  device: string;
  description?: string;
  source: string;
  /** False until a person has checked the map against the datasheet and a device. */
  verified: boolean;
  width: 8;
  registers: RegisterDef[];
}

export interface DisplaySettings {
  radix: 2 | 10 | 16;
  groupBits: 4 | 8;
  msbFirst: boolean;
  showNames: boolean;
  showReserved: boolean;
}

export const DEFAULT_DISPLAY: DisplaySettings = {
  radix: 2,
  groupBits: 4,
  msbFirst: true,
  showNames: true,
  showReserved: true,
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function text(v: unknown, what: string): string {
  if (typeof v !== "string" || v.trim() === "")
    throw new Error(`${what} must be a non-empty text.`);
  return v;
}

export function validateRegisterMap(raw: unknown): RegisterMap {
  if (!isObject(raw)) throw new Error("A register map must be an object.");
  if (raw.format !== "t48-registers/1")
    throw new Error(`Unsupported register map format: ${String(raw.format)}`);
  if (raw.width !== 8) throw new Error("Only 8-bit registers are supported.");
  if (typeof raw.verified !== "boolean") throw new Error('"verified" must be true or false.');
  const device = text(raw.device, "device");
  const source = text(raw.source, "source");
  if (!Array.isArray(raw.registers)) throw new Error('"registers" must be a list.');
  const seen = new Set<number>();
  const registers: RegisterDef[] = raw.registers.map((r: unknown) => {
    if (!isObject(r)) throw new Error("A register must be an object.");
    const name = text(r.name, "A register name");
    const address = r.address;
    if (
      typeof address !== "number" ||
      !Number.isInteger(address) ||
      address < 0 ||
      address > 0xff
    ) {
      throw new Error(`Register ${name}: the address must be a whole number from 0 to 255.`);
    }
    if (seen.has(address))
      throw new Error(`Register ${name}: the address 0x${address.toString(16)} is used twice.`);
    seen.add(address);
    if (!Array.isArray(r.bits)) throw new Error(`Register ${name}: "bits" must be a list.`);
    const used = new Array<boolean>(8).fill(false);
    const bits: RegisterBit[] = r.bits.map((b: unknown) => {
      if (!isObject(b)) throw new Error(`Register ${name}: a bit field must be an object.`);
      const bitName = text(b.name, `Register ${name}: a bit field name`);
      const { from, to } = b;
      if (
        typeof from !== "number" ||
        typeof to !== "number" ||
        !Number.isInteger(from) ||
        !Number.isInteger(to) ||
        from < 0 ||
        to > 7 ||
        to < from
      ) {
        throw new Error(
          `Register ${name}, field ${bitName}: bits must satisfy 0 <= from <= to <= 7.`,
        );
      }
      for (let i = from; i <= to; i++) {
        if (used[i])
          throw new Error(`Register ${name}, field ${bitName}: bit ${i} belongs to two fields.`);
        used[i] = true;
      }
      const field: RegisterBit = { name: bitName, from, to };
      if (typeof b.description === "string") field.description = b.description;
      if (isObject(b.values))
        field.values = Object.fromEntries(Object.entries(b.values).map(([k, v]) => [k, String(v)]));
      return field;
    });
    return {
      address,
      name,
      description: typeof r.description === "string" ? r.description : undefined,
      bits,
    };
  });
  return {
    format: "t48-registers/1",
    device,
    description: typeof raw.description === "string" ? raw.description : undefined,
    source,
    verified: raw.verified,
    width: 8,
    registers,
  };
}

export interface DecodedField {
  name: string;
  from: number;
  to: number;
  value: number;
  text: string;
}

/** Splits `value` into the described fields; bits without a description become `reserved` fields. */
export function decodeRegister(def: RegisterDef, value: number): DecodedField[] {
  const fields: DecodedField[] = [];
  const push = (name: string, from: number, to: number, values?: Record<string, string>): void => {
    const v = (value >> from) & ((1 << (to - from + 1)) - 1);
    fields.push({ name, from, to, value: v, text: values?.[String(v)] ?? String(v) });
  };
  const owner = new Array<RegisterBit | undefined>(8);
  for (const b of def.bits) for (let i = b.from; i <= b.to; i++) owner[i] = b;
  for (let i = 7; i >= 0;) {
    const b = owner[i];
    if (b) {
      push(b.name, b.from, b.to, b.values);
      i = b.from - 1;
    } else {
      let low = i;
      while (low > 0 && !owner[low - 1]) low--;
      push("reserved", low, i);
      i = low - 1;
    }
  }
  return fields;
}

const group = (digits: string, size: number): string => {
  const parts: string[] = [];
  for (let end = digits.length; end > 0; end -= size)
    parts.unshift(digits.slice(Math.max(0, end - size), end));
  return parts.join(" ");
};

export function formatRegisterValue(value: number, s: DisplaySettings): string {
  const v = value & 0xff;
  if (s.radix === 16) return `0x${v.toString(16).toUpperCase().padStart(2, "0")}`;
  if (s.radix === 10) return String(v);
  let bits = v.toString(2).padStart(8, "0");
  if (!s.msbFirst) bits = [...bits].reverse().join("");
  return group(bits, s.groupBits);
}

/** One text line per field, honouring the display settings. */
export function formatFields(fields: DecodedField[], s: DisplaySettings): string[] {
  return fields
    .filter((f) => s.showReserved || f.name !== "reserved")
    .map((f) => {
      const range =
        f.from === f.to
          ? `[${f.from}]`
          : s.msbFirst
            ? `[${f.to}:${f.from}]`
            : `[${f.from}:${f.to}]`;
      const width = f.to - f.from + 1;
      const value =
        s.radix === 2
          ? f.value.toString(2).padStart(width, "0")
          : s.radix === 16
            ? `0x${f.value.toString(16).toUpperCase()}`
            : String(f.value);
      const meaning = f.text !== String(f.value) ? ` (${f.text})` : "";
      return `${s.showNames ? `${f.name} ` : ""}${range} = ${value}${meaning}`;
    });
}
