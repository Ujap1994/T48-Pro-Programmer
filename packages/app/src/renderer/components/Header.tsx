import icon from "../../../assets/icon.svg";
import { useT } from "../i18n/context";
import { hasKey } from "../i18n";
import type { DeviceState } from "../../shared/api";

export function Header({
  device,
  simulator,
  onRetry,
  onSettings,
}: {
  device: DeviceState | undefined;
  simulator: boolean;
  onRetry: () => void;
  onSettings: () => void;
}) {
  const t = useT();
  const hintKey = device?.error ? `device.hint.${device.error.code}` : "";
  const hint =
    device && !device.connected ? t(hasKey(hintKey) ? hintKey : "device.hint.other") : "";
  const tone = !device ? "wait" : device.connected ? "ok" : "bad";
  // Only the USB interface is taken: say so instead of "not found".
  const inUse = device?.error?.code === "DEVICE_BUSY";
  return (
    <header className="header">
      <div className="brand">
        <img src={icon} alt="" width={36} height={36} />
        <div>
          <h1>{t("app.title")}</h1>
          <p>{t("app.tagline")}</p>
        </div>
      </div>
      <div className="device" aria-live="polite">
        <span className={`dot ${tone}`} aria-hidden="true" />
        <span className="device-text">
          {!device
            ? t("device.checking")
            : device.connected
              ? t("device.connected")
              : inUse
                ? t("device.busy")
                : t("device.disconnected")}
          {simulator && <span className="pill sim">{t("device.simulator")}</span>}
          {device?.info && (
            <span className="muted">
              {" "}
              · {t("device.firmware", { version: device.info.firmware })}
            </span>
          )}
        </span>
        {device && !device.connected && (
          <button className="link" onClick={onRetry}>
            {t("device.retry")}
          </button>
        )}
        {hint && (
          <span className="hint" role="status">
            {hint}
          </span>
        )}
      </div>
      <button
        className="ghost"
        onClick={onSettings}
        aria-label={t("settings.open")}
        title={t("settings.open")}
      >
        ⚙
      </button>
    </header>
  );
}
