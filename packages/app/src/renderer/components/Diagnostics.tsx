import { useCallback, useEffect, useRef, useState } from "react";
import { assessUsbVoltage } from "@t48/core/tools";
import { useT } from "../i18n/context";
import { hasKey, type Key } from "../i18n";
import { anomalies, isNoIo, pinGridLayout } from "../lib/diagnostics-view";
import { SelfTestDialog } from "./DiagnosticsDialogs";
import type { DeviceState, PinClass, PullMode, Rails } from "../../shared/api";

const api = window.t48;
const CELLS = pinGridLayout();
const RAILS = ["usb", "vpp", "vcc", "vccio"] as const;
const PULLS: PullMode[] = ["none", "down", "up"];

const volts = (v: number | undefined): string => (v === undefined ? "—" : `${v.toFixed(2)} V`);

export function Diagnostics(props: { device: DeviceState | undefined; jobRunning: boolean }) {
  const t = useT();
  const [live, setLive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [pulls, setPulls] = useState<PullMode>("none");
  const [pins, setPins] = useState<boolean[]>();
  const [overcurrent, setOvercurrent] = useState<boolean>();
  const [rails, setRails] = useState<Rails>();
  const [scan, setScan] = useState<{ classes: PinClass[]; overcurrent: boolean }>();
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [selfTest, setSelfTest] = useState(false);
  const liveRef = useRef(false);
  // The event handler lives as long as the tab: it reads the current language through a ref.
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    const off = api.diagnostics.onEvent((event) => {
      if (event.type === "sample") {
        setPins(event.pins);
        setOvercurrent(event.overcurrent);
        if (event.rails) setRails(event.rails);
      } else if (event.type === "ended") {
        liveRef.current = false;
        setLive(false);
        if (event.reason === "error")
          setNotice(tRef.current("diag.live.ended", { message: event.message ?? "" }));
      }
    });
    return () => {
      off();
      // Leaving the tab ends the live view: the programmer is free for jobs again.
      if (liveRef.current) void api.diagnostics.stop();
    };
  }, []);

  const failureText = (code: string, message: string): string => {
    const key = `error.${code}`;
    return hasKey(key) ? t(key as Key) : message;
  };

  const start = async (): Promise<void> => {
    setStarting(true);
    setNotice(undefined);
    const outcome = await api.diagnostics.start({ pulls });
    setStarting(false);
    if (outcome.ok) {
      liveRef.current = true;
      setLive(true);
    } else {
      setNotice(failureText(outcome.failure.code, outcome.failure.message));
    }
  };
  const stop = async (): Promise<void> => {
    liveRef.current = false;
    setLive(false);
    await api.diagnostics.stop();
  };
  const choosePulls = (mode: PullMode): void => {
    setPulls(mode);
    if (live) void api.diagnostics.setPulls({ pulls: mode });
  };
  const runScan = async (): Promise<void> => {
    setScanning(true);
    setNotice(undefined);
    const outcome = await api.diagnostics.scan();
    setScanning(false);
    if (outcome.ok) setScan({ classes: outcome.classes, overcurrent: outcome.overcurrent });
    else setNotice(failureText(outcome.failure.code, outcome.failure.message));
  };
  const stopForSelfTest = useCallback(() => {
    liveRef.current = false;
    setLive(false);
  }, []);

  const info = props.device?.info;
  const usbLevel = rails ? assessUsbVoltage(rails.usb) : undefined;
  const stuck = scan ? anomalies(scan.classes) : [];

  return (
    <section className="card diagnostics" aria-label={t("diag.title")}>
      <h2>{t("diag.title")}</h2>
      <p className="muted small">{t("diag.intro")}</p>
      {info && (
        <p className="muted small">
          {t("diag.facts", {
            version: info.firmware,
            speed: info.usbSpeedMbps ? `USB ${info.usbSpeedMbps} Mbit/s` : "USB",
          })}
        </p>
      )}
      <div className="button-row">
        {live ? (
          <button onClick={() => void stop()}>{t("diag.live.stop")}</button>
        ) : (
          <button
            className="primary"
            disabled={starting || props.jobRunning || !props.device?.connected}
            onClick={() => void start()}
          >
            {t("diag.live.start")}
          </button>
        )}
        <button
          disabled={scanning || props.jobRunning || !props.device?.connected}
          onClick={() => void runScan()}
        >
          {scanning ? t("diag.scan.running") : t("diag.scan")}
        </button>
        <span className="spacer" />
        <button
          className="danger"
          disabled={props.jobRunning || !props.device?.connected}
          onClick={() => setSelfTest(true)}
        >
          {t("diag.selftest")}
        </button>
      </div>
      {!live && !notice && <p className="muted small">{t("diag.live.off")}</p>}
      {notice && (
        <p className="message error" role="alert">
          {notice}
        </p>
      )}

      <div className="diag-layout">
        <div className="diag-main">
          <h3>{t("diag.rails.title")}</h3>
          <div className="rails">
            {RAILS.map((rail) => (
              <div key={rail} className="rail" data-rail={rail}>
                <span className="label">{t(`diag.rail.${rail}`)}</span>
                <span className="value">{volts(rails?.[rail])}</span>
                {rail === "usb" && usbLevel && (
                  <span className={`verdict ${usbLevel}`}>{t(`diag.usb.${usbLevel}`)}</span>
                )}
              </div>
            ))}
          </div>
          {(usbLevel === "low" || usbLevel === "bad") && (
            <p className="warning small">{t("diag.usb.hint")}</p>
          )}
          <p className="muted small">{t("diag.rails.note")}</p>
          <p className="small">
            {t("diag.overcurrent")}:{" "}
            <span className={`overcurrent ${overcurrent ? "bad" : ""}`}>
              {overcurrent === undefined
                ? "—"
                : t(overcurrent ? "diag.overcurrent.reported" : "diag.overcurrent.none")}
            </span>
          </p>

          <fieldset className="pulls">
            <legend>{t("diag.pulls.title")}</legend>
            {PULLS.map((mode) => (
              <label key={mode} className="check-row">
                <input
                  type="radio"
                  name="pulls"
                  checked={pulls === mode}
                  onChange={() => choosePulls(mode)}
                />
                <span>{t(`diag.pulls.${mode}`)}</span>
              </label>
            ))}
            <small className="muted">{t("diag.pulls.hint")}</small>
          </fieldset>
          {scan && (
            <div className="scan-result" role="status">
              {stuck.length === 0 ? (
                <p>{t("diag.scan.clean")}</p>
              ) : (
                <>
                  <p>{t("diag.scan.found", { count: stuck.length })}</p>
                  <ul>
                    {stuck.map((s) => (
                      <li key={s.pin}>
                        {t("diag.scan.pin", { pin: s.pin, kind: t(`diag.class.${s.class}`) })}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p className="muted small scan-note">{t("diag.scan.note")}</p>
            </div>
          )}
        </div>
        <div className="diag-side">
          <h3>{t("diag.pins.title")}</h3>
          <div className="zif" role="group" aria-label={t("diag.pins.title")}>
            {(["right", "left", "extra"] as const).map((column) => (
              <div key={column} className={`zif-column ${column}`}>
                {CELLS.filter((c) => c.column === column)
                  .sort((a, b) => a.row - b.row)
                  .map((c) => {
                    const level = pins ? (pins[c.pin - 1] ? "high" : "low") : "unknown";
                    const klass = scan?.classes[c.pin - 1];
                    return (
                      <div
                        key={c.pin}
                        className="pin"
                        data-pin={c.pin}
                        data-level={level}
                        data-class={isNoIo(c.pin) ? undefined : klass}
                        data-noio={isNoIo(c.pin) || undefined}
                        title={`${t("diag.pin", { pin: c.pin })}: ${level === "unknown" ? "—" : t(`diag.pins.${level}`)}`}
                      >
                        {c.pin}
                      </div>
                    );
                  })}
              </div>
            ))}
          </div>
          <p className="muted small">{t("diag.pins.hint")}</p>
        </div>
      </div>
      {selfTest && (
        <SelfTestDialog onStopLive={stopForSelfTest} onClose={() => setSelfTest(false)} />
      )}
    </section>
  );
}
