import { useMemo, useState } from "react";
import {
  CalcError,
  decodeRegister,
  formatFields,
  formatRegisterValue,
  parseInteger,
} from "@t48/core/tools";
import { useT } from "../i18n/context";
import { REGISTER_MAPS } from "../lib/registers-data";
import type { RegisterDisplay } from "../../shared/api";

export function Registers({
  display,
  onDisplay,
  data,
}: {
  display: RegisterDisplay;
  onDisplay: (d: RegisterDisplay) => void;
  data: Uint8Array | undefined;
}) {
  const t = useT();
  const [deviceIndex, setDeviceIndex] = useState(0);
  const map = REGISTER_MAPS[deviceIndex]!;
  const [address, setAddress] = useState(map.registers[0]?.address ?? 0);
  const [text, setText] = useState("0x00");
  const def = map.registers.find((r) => r.address === address) ?? map.registers[0];

  const value = useMemo(() => {
    try {
      const v = parseInteger(text);
      return v >= 0n && v <= 255n ? Number(v) : undefined;
    } catch (error) {
      if (error instanceof CalcError) return undefined;
      throw error;
    }
  }, [text]);
  const fields = def && value !== undefined ? decodeRegister(def, value) : [];
  const set = (patch: Partial<RegisterDisplay>): void => onDisplay({ ...display, ...patch });
  const hex2 = (n: number): string => `0x${n.toString(16).toUpperCase().padStart(2, "0")}`;

  const chooseDevice = (index: number): void => {
    setDeviceIndex(index);
    setAddress(REGISTER_MAPS[index]!.registers[0]?.address ?? 0);
  };
  const bitOn = (bit: number): boolean => value !== undefined && ((value >> bit) & 1) === 1;
  const toggle = (bit: number): void => {
    if (value === undefined) return;
    setText(hex2(value ^ (1 << bit)));
  };

  return (
    <section className="card registers" aria-label={t("reg.title")}>
      <h2>{t("reg.title")}</h2>
      <div className="calc-options">
        <label className="field">
          <span>{t("reg.device")}</span>
          <select value={deviceIndex} onChange={(e) => chooseDevice(Number(e.target.value))}>
            {REGISTER_MAPS.map((m, i) => (
              <option key={m.device} value={i}>
                {m.device}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("reg.register")}</span>
          <select value={def?.address ?? 0} onChange={(e) => setAddress(Number(e.target.value))}>
            {map.registers.map((r) => (
              <option key={r.address} value={r.address}>
                {hex2(r.address)} {r.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("reg.value")}</span>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("reg.valueHint")}
            spellCheck={false}
            aria-invalid={value === undefined}
          />
        </label>
        <button
          disabled={!data || !def || def.address >= data.length}
          title={data ? "" : t("reg.fromBuffer.none")}
          onClick={() => def && data && setText(hex2(data[def.address] ?? 0))}
        >
          {t("reg.fromBuffer")}
        </button>
      </div>
      {!map.verified && <p className="warning small">{t("reg.unverified")}</p>}
      <p className="muted small">{t("reg.source", { source: map.source })}</p>
      {def?.description && <p className="muted small">{def.description}</p>}

      {value === undefined ? (
        <p className="calc-error">{t("reg.invalid")}</p>
      ) : (
        <>
          <div className="bit-grid" role="group" aria-label={t("reg.fields")}>
            {(display.msbFirst ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7]).map(
              (bit, i) => (
                <button
                  key={bit}
                  className={`bit${bitOn(bit) ? " on" : ""}${i === 4 && display.groupBits === 4 ? " gap" : ""}`}
                  aria-pressed={bitOn(bit)}
                  aria-label={`bit ${bit}`}
                  onClick={() => toggle(bit)}
                >
                  <span className="bit-index">{bit}</span>
                  {bitOn(bit) ? 1 : 0}
                </button>
              ),
            )}
          </div>
          <p className="reg-value" data-testid="register-value">
            {formatRegisterValue(value, display)}
          </p>
          <h3>{t("reg.fields")}</h3>
          <ul className="field-list" data-testid="register-fields">
            {formatFields(fields, display).map((line) => (
              <li key={line}>
                <code>{line}</code>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>{t("reg.display")}</h3>
      <div className="calc-options">
        <label className="field">
          <span>{t("reg.radix")}</span>
          <select
            value={display.radix}
            onChange={(e) => set({ radix: Number(e.target.value) as RegisterDisplay["radix"] })}
          >
            <option value={2}>2 (binary)</option>
            <option value={10}>10 (decimal)</option>
            <option value={16}>16 (hex)</option>
          </select>
        </label>
        <label className="field">
          <span>{t("reg.group")}</span>
          <select
            value={display.groupBits}
            onChange={(e) =>
              set({ groupBits: Number(e.target.value) as RegisterDisplay["groupBits"] })
            }
          >
            <option value={4}>4</option>
            <option value={8}>8</option>
          </select>
        </label>
        <label className="check-row inline">
          <input
            type="checkbox"
            checked={display.msbFirst}
            onChange={(e) => set({ msbFirst: e.target.checked })}
          />
          <span>{t("reg.msb")}</span>
        </label>
        <label className="check-row inline">
          <input
            type="checkbox"
            checked={display.showNames}
            onChange={(e) => set({ showNames: e.target.checked })}
          />
          <span>{t("reg.names")}</span>
        </label>
        <label className="check-row inline">
          <input
            type="checkbox"
            checked={display.showReserved}
            onChange={(e) => set({ showReserved: e.target.checked })}
          />
          <span>{t("reg.reserved")}</span>
        </label>
      </div>
    </section>
  );
}
