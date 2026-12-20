import { useMemo, useState } from "react";
import {
  CalcError,
  bcdDecode,
  bytesToAscii,
  encodeDs1307Time,
  evaluate,
  formatInteger,
  swapEndian,
  toBytes,
  wrap,
  type Bits,
} from "@t48/core/tools";
import { useT } from "../i18n/context";

const WIDTHS: Bits[] = [8, 16, 32, 64];

function localInputValue(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}

function Row({
  label,
  value,
  copy,
  mono = true,
}: {
  label: string;
  value: string;
  copy: string;
  mono?: boolean;
}) {
  return (
    <div className="calc-row">
      <span className="calc-label">{label}</span>
      <code className={mono ? "calc-value" : "calc-value plain"} data-testid={`calc-${label}`}>
        {value}
      </code>
      <button
        className="small"
        onClick={() => void navigator.clipboard?.writeText(value)}
        aria-label={`${copy}: ${label}`}
      >
        {copy}
      </button>
    </div>
  );
}

export function Calculator() {
  const t = useT();
  const [expression, setExpression] = useState("0xFF & (1 << 4)");
  const [bits, setBits] = useState<Bits>(32);
  const [signed, setSigned] = useState(false);
  const [endian, setEndian] = useState<"le" | "be">("le");
  const [when, setWhen] = useState(() => localInputValue(new Date()));
  const [hours12, setHours12] = useState(false);

  const result = useMemo(() => {
    try {
      return { value: evaluate(expression, { bits, signed }) };
    } catch (error) {
      return { error: error instanceof CalcError ? error.message : String(error) };
    }
  }, [expression, bits, signed]);

  const value = result.value;
  const fmt = (base: 2 | 8 | 10 | 16, group = false): string =>
    value === undefined ? "" : formatInteger(value, { base, bits, signed, group });
  const bytes = value === undefined ? undefined : toBytes(value, bits, endian);
  const bcd = (() => {
    if (value === undefined) return "";
    try {
      return bcdDecode(wrap(value, bits, false)).toString();
    } catch {
      return t("calc.bcd.invalid");
    }
  })();

  const toggle = (bit: number): void => {
    if (value === undefined) return;
    const flipped = wrap(value ^ (1n << BigInt(bit)), bits, false);
    setExpression(`0x${formatInteger(flipped, { base: 16, bits, signed: false })}`);
  };
  const unsigned = value === undefined ? 0n : wrap(value, bits, false);
  const rtc = useMemo(() => {
    const date = new Date(when);
    return Number.isNaN(date.getTime())
      ? undefined
      : Array.from(encodeDs1307Time(date, { hours12 }), (b) =>
          b.toString(16).toUpperCase().padStart(2, "0"),
        ).join(" ");
  }, [when, hours12]);

  return (
    <section className="card calculator" aria-label={t("calc.title")}>
      <h2>{t("calc.title")}</h2>
      <label className="field">
        <span>{t("calc.expression")}</span>
        <input
          className="calc-input"
          value={expression}
          onChange={(e) => setExpression(e.target.value)}
          placeholder={t("calc.placeholder")}
          spellCheck={false}
          aria-invalid={result.error !== undefined}
          autoFocus
        />
      </label>
      <p className={result.error ? "calc-error" : "muted small"} role="status">
        {result.error ?? t("calc.help")}
      </p>
      <div className="calc-options">
        <label className="field">
          <span>{t("calc.width")}</span>
          <select value={bits} onChange={(e) => setBits(Number(e.target.value) as Bits)}>
            {WIDTHS.map((w) => (
              <option key={w} value={w}>
                {w} bit
              </option>
            ))}
          </select>
        </label>
        <label className="check-row inline">
          <input type="checkbox" checked={signed} onChange={(e) => setSigned(e.target.checked)} />
          <span>{t("calc.signed")}</span>
        </label>
        <label className="field">
          <span>{t("calc.endian")}</span>
          <select value={endian} onChange={(e) => setEndian(e.target.value as "le" | "be")}>
            <option value="le">{t("calc.endian.le")}</option>
            <option value="be">{t("calc.endian.be")}</option>
          </select>
        </label>
      </div>

      {value !== undefined && bytes && (
        <>
          <div className="calc-results">
            <Row label={t("calc.dec")} value={fmt(10)} copy={t("calc.copy")} />
            <Row label={t("calc.hex")} value={`0x${fmt(16, true)}`} copy={t("calc.copy")} />
            <Row label={t("calc.bin")} value={fmt(2, true)} copy={t("calc.copy")} />
            <Row label={t("calc.oct")} value={fmt(8)} copy={t("calc.copy")} />
            <Row
              label={t("calc.ascii")}
              value={bytesToAscii(toBytes(value, bits, "be"))}
              copy={t("calc.copy")}
            />
            <Row label={t("calc.bcd")} value={bcd} copy={t("calc.copy")} />
            <Row
              label={t("calc.bytes")}
              value={Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, "0")).join(
                " ",
              )}
              copy={t("calc.copy")}
            />
            <Row
              label={t("calc.swapped")}
              value={`0x${formatInteger(swapEndian(value, bits), { base: 16, bits, signed: false })}`}
              copy={t("calc.copy")}
            />
          </div>
          <h3>{t("calc.bits")}</h3>
          <div className="bit-grid" role="group" aria-label={t("calc.bits")}>
            {Array.from({ length: bits }, (_, i) => bits - 1 - i).map((bit) => (
              <button
                key={bit}
                className={`bit${((unsigned >> BigInt(bit)) & 1n) === 1n ? " on" : ""}${bit % 8 === 7 && bit !== bits - 1 ? " gap" : ""}`}
                aria-pressed={((unsigned >> BigInt(bit)) & 1n) === 1n}
                aria-label={`bit ${bit}`}
                onClick={() => toggle(bit)}
              >
                <span className="bit-index">{bit}</span>
                {((unsigned >> BigInt(bit)) & 1n) === 1n ? 1 : 0}
              </button>
            ))}
          </div>
        </>
      )}

      <h3>{t("calc.rtc.title")}</h3>
      <div className="calc-options">
        <label className="field">
          <span>{t("calc.rtc.date")}</span>
          <input
            type="datetime-local"
            step={1}
            value={when}
            onChange={(e) => setWhen(e.target.value)}
          />
        </label>
        <button onClick={() => setWhen(localInputValue(new Date()))}>{t("calc.rtc.now")}</button>
        <label className="check-row inline">
          <input type="checkbox" checked={hours12} onChange={(e) => setHours12(e.target.checked)} />
          <span>{t("calc.rtc.hours12")}</span>
        </label>
      </div>
      {rtc && <Row label={t("calc.rtc.registers")} value={rtc} copy={t("calc.copy")} />}
    </section>
  );
}
