/** Number engine behind the programmer's calculator. Pure TypeScript, no Node imports. */

export type Bits = 8 | 16 | 32 | 64;
export type Radix = 2 | 8 | 10 | 16;

export class CalcError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CalcError";
  }
}

const MAX_LITERAL = 128;
const MAX_EXPRESSION = 2000;
const MAX_SHIFT = 4096;

const mask = (bits: Bits): bigint => (1n << BigInt(bits)) - 1n;

/** Reduces `value` to the width; with `signed` the top bit is the sign. */
export function wrap(value: bigint, bits: Bits, signed: boolean): bigint {
  const modulus = 1n << BigInt(bits);
  let v = ((value % modulus) + modulus) % modulus;
  if (signed && v >= modulus >> 1n) v -= modulus;
  return v;
}

export function parseInteger(text: string): bigint {
  const t = text.trim();
  if (t === "") throw new CalcError("Empty number.");
  if (t.length > MAX_LITERAL) throw new CalcError("The number is too long.");
  const char = /^'(.)'$/u.exec(t);
  if (char) {
    const code = char[1]!.codePointAt(0)!;
    if (code > 0xff) throw new CalcError("Only characters up to U+00FF are supported.");
    return BigInt(code);
  }
  const m = /^(-?)(?:(0[xX])([0-9a-fA-F_]+)|(0[bB])([01_]+)|(0[oO])([0-7_]+)|([0-9][0-9_]*))$/.exec(
    t,
  );
  if (!m) throw new CalcError(`"${t.slice(0, 20)}" is not a valid number.`);
  const digits = (m[3] ?? m[5] ?? m[7] ?? m[8]!).replace(/_/g, "");
  if (digits === "") throw new CalcError(`"${t.slice(0, 20)}" is not a valid number.`);
  const prefix = m[2] ? "0x" : m[4] ? "0b" : m[6] ? "0o" : "";
  const value = BigInt(prefix + digits);
  return m[1] ? -value : value;
}

export function formatInteger(
  value: bigint,
  o: { base: Radix; bits: Bits; signed: boolean; group?: boolean },
): string {
  const w = wrap(value, o.bits, o.signed);
  if (o.base === 10) return w.toString();
  const pattern = w & mask(o.bits);
  let s = pattern.toString(o.base).toUpperCase();
  if (o.base === 2) s = s.padStart(o.bits, "0");
  if (o.base === 16) s = s.padStart(o.bits / 4, "0");
  return o.group && (o.base === 2 || o.base === 16) ? groupFromRight(s) : s;
}

/** Groups in blocks of four counted from the right, so the last block is always complete. */
function groupFromRight(digits: string): string {
  const parts: string[] = [];
  for (let end = digits.length; end > 0; end -= 4)
    parts.unshift(digits.slice(Math.max(0, end - 4), end));
  return parts.join(" ");
}

export function toBytes(value: bigint, bits: Bits, endian: "le" | "be"): Uint8Array {
  const pattern = wrap(value, bits, false);
  const count = bits / 8;
  const bytes = new Uint8Array(count);
  for (let i = 0; i < count; i++)
    bytes[endian === "le" ? i : count - 1 - i] = Number((pattern >> BigInt(8 * i)) & 0xffn);
  return bytes;
}

export function fromBytes(bytes: Uint8Array, endian: "le" | "be", signed: boolean): bigint {
  let value = 0n;
  const ordered = endian === "le" ? Array.from(bytes).reverse() : Array.from(bytes);
  for (const b of ordered) value = (value << 8n) | BigInt(b);
  if (!signed || bytes.length === 0) return value;
  const bits = bytes.length * 8;
  return value >= 1n << BigInt(bits - 1) ? value - (1n << BigInt(bits)) : value;
}

export function swapEndian(value: bigint, bits: Bits): bigint {
  return fromBytes(toBytes(value, bits, "le"), "be", false);
}

export function bcdEncode(value: bigint): bigint {
  if (value < 0n) throw new CalcError("BCD cannot represent a negative number.");
  let result = 0n;
  let shift = 0n;
  for (let rest = value; ; rest /= 10n) {
    result |= (rest % 10n) << shift;
    shift += 4n;
    if (rest < 10n) break;
  }
  return result;
}

export function bcdDecode(value: bigint): bigint {
  if (value < 0n) throw new CalcError("BCD cannot be negative.");
  let result = 0n;
  let place = 1n;
  for (let rest = value; rest > 0n; rest >>= 4n) {
    const digit = rest & 0xfn;
    if (digit > 9n) throw new CalcError("Not valid BCD: a nibble is above 9.");
    result += digit * place;
    place *= 10n;
  }
  return result;
}

export function bytesToAscii(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => (b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : ".")).join("");
}

export function asciiToBytes(text: string): Uint8Array {
  return Uint8Array.from(Array.from(text), (ch) => {
    const code = ch.codePointAt(0)!;
    if (code > 0xff) throw new CalcError(`"${ch}" is above U+00FF and has no single byte.`);
    return code;
  });
}

// ---- expression evaluator (recursive descent over BigInt) ----

type Token = { t: "num"; v: bigint } | { t: "id"; v: string } | { t: "op"; v: string };

const OPERATORS = ["<<", ">>", "+", "-", "*", "/", "%", "&", "|", "^", "~", "(", ")", ","];

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (c === "'") {
      const close = source.indexOf("'", i + 1);
      if (close < 0) throw new CalcError("Unterminated character literal.");
      tokens.push({ t: "num", v: parseInteger(source.slice(i, close + 1)) });
      i = close + 1;
    } else if (/[0-9]/.test(c)) {
      let j = i;
      while (j < source.length && /[0-9a-zA-Z_]/.test(source[j]!)) j++;
      tokens.push({ t: "num", v: parseInteger(source.slice(i, j)) });
      i = j;
    } else if (/[a-zA-Z_]/.test(c)) {
      let j = i;
      while (j < source.length && /[a-zA-Z0-9_]/.test(source[j]!)) j++;
      tokens.push({ t: "id", v: source.slice(i, j) });
      i = j;
    } else {
      const op = OPERATORS.find((o) => source.startsWith(o, i));
      if (!op) throw new CalcError(`Unexpected character "${c}".`);
      tokens.push({ t: "op", v: op });
      i += op.length;
    }
  }
  return tokens;
}

export function evaluate(expression: string, o: { bits: Bits; signed: boolean }): bigint {
  if (expression.length > MAX_EXPRESSION) throw new CalcError("The expression is too long.");
  const tokens = tokenize(expression);
  if (tokens.length === 0) throw new CalcError("Empty expression.");
  let pos = 0;
  const peek = (): Token | undefined => tokens[pos];
  const isOp = (v: string): boolean => {
    const t = peek();
    return t?.t === "op" && t.v === v;
  };
  const expectOp = (v: string): void => {
    if (!isOp(v)) throw new CalcError(`Expected "${v}".`);
    pos++;
  };
  const unsigned = (v: bigint): bigint => wrap(v, o.bits, false);
  const shiftCount = (v: bigint): bigint => {
    if (v < 0n || v > BigInt(MAX_SHIFT)) throw new CalcError("The shift count is out of range.");
    return v;
  };

  const fn: Record<string, (args: bigint[]) => bigint> = {
    rol: ([v, n]) => rotate(unsigned(v!), n!, o.bits, "l"),
    ror: ([v, n]) => rotate(unsigned(v!), n!, o.bits, "r"),
    swap: ([v]) => swapEndian(v!, o.bits),
    bcd: ([v]) => bcdEncode(v!),
    unbcd: ([v]) => bcdDecode(v!),
  };
  const arity: Record<string, number> = { rol: 2, ror: 2, swap: 1, bcd: 1, unbcd: 1 };

  const primary = (): bigint => {
    const t = peek();
    if (!t) throw new CalcError("The expression ends too early.");
    pos++;
    if (t.t === "num") return t.v;
    if (t.t === "op" && t.v === "(") {
      const v = orExpr();
      expectOp(")");
      return v;
    }
    if (t.t === "id") {
      const f = fn[t.v];
      if (!f) throw new CalcError(`Unknown name "${t.v}".`);
      expectOp("(");
      const args: bigint[] = [orExpr()];
      while (isOp(",")) {
        pos++;
        args.push(orExpr());
      }
      expectOp(")");
      if (args.length !== arity[t.v])
        throw new CalcError(`${t.v}() needs ${arity[t.v]} argument(s).`);
      return f(args);
    }
    throw new CalcError(`Unexpected "${t.v}".`);
  };
  const unary = (): bigint => {
    if (isOp("-")) {
      pos++;
      return -unary();
    }
    if (isOp("~")) {
      pos++;
      return ~unary();
    }
    return primary();
  };
  const level =
    (next: () => bigint, ops: string[], apply: (op: string, a: bigint, b: bigint) => bigint) =>
    (): bigint => {
      let left = next();
      for (;;) {
        const t = peek();
        if (t?.t === "op" && ops.includes(t.v)) {
          pos++;
          left = apply(t.v, left, next());
        } else return left;
      }
    };
  const mulExpr = level(unary, ["*", "/", "%"], (op, a, b) => {
    if (op === "*") return a * b;
    if (b === 0n) throw new CalcError("Division by zero.");
    return op === "/" ? a / b : a % b;
  });
  const addExpr = level(mulExpr, ["+", "-"], (op, a, b) => (op === "+" ? a + b : a - b));
  const shiftExpr = level(addExpr, ["<<", ">>"], (op, a, b) =>
    op === "<<" ? a << shiftCount(b) : a >> shiftCount(b),
  );
  const andExpr = level(shiftExpr, ["&"], (_, a, b) => a & b);
  const xorExpr = level(andExpr, ["^"], (_, a, b) => a ^ b);
  const orExpr = level(xorExpr, ["|"], (_, a, b) => a | b);

  const result = orExpr();
  if (pos < tokens.length)
    throw new CalcError(`Unexpected "${(tokens[pos] as { v: unknown }).v}".`);
  return wrap(result, o.bits, o.signed);
}

function rotate(value: bigint, count: bigint, bits: Bits, dir: "l" | "r"): bigint {
  const width = BigInt(bits);
  const n = ((count % width) + width) % width;
  const k = dir === "l" ? n : (width - n) % width;
  return ((value << k) | (value >> (width - k))) & mask(bits);
}
