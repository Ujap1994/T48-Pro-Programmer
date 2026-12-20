import { useT } from "../i18n/context";
import { formatBytes, progressPercent } from "../lib/format";
import { PreflightList } from "./PreflightList";
import { HexView } from "./HexView";
import type { ChipEntry, DeviceState, JobPhase, PreflightReport } from "../../shared/api";

export interface FileBuffer {
  name: string;
  data: Uint8Array;
}
export interface JobView {
  kind: "read" | "write" | "verify";
  phase: JobPhase | "read";
  done: number;
  total: number;
}
export interface Message {
  tone: "ok" | "error" | "info";
  text: string;
  detail?: string;
  preflight?: PreflightReport;
}

export function Actions(props: {
  chip: ChipEntry | undefined;
  device: DeviceState | undefined;
  buffer: FileBuffer | undefined;
  job: JobView | undefined;
  message: Message | undefined;
  onRead: () => void;
  onOpen: () => void;
  onSave: () => void;
  onWrite: () => void;
  onVerify: () => void;
  onSaveProfile: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const { chip, device, buffer, job } = props;
  const running = job !== undefined;
  const needChip = !chip;
  const needDevice = !device?.connected;
  const needFile = !buffer;
  const mismatch = chip && buffer && buffer.data.length !== chip.codeSize;
  const canRead = !running && !needChip && !needDevice;
  const canWrite = canRead && !needFile && !mismatch && chip?.support !== "listed";
  const reason = needChip ? t("actions.needChip") : needDevice ? t("actions.needDevice") : "";
  const fileReason = reason || (needFile ? t("actions.needFile") : "");
  const percent = job ? progressPercent(job.done, job.total) : 0;

  return (
    <section className="card actions" aria-label={t("actions.title")}>
      <h2>{t("actions.title")}</h2>
      <div className="button-row">
        <button className="primary" disabled={!canRead} title={reason} onClick={props.onRead}>
          {t("actions.read")}
        </button>
        <button disabled={running} onClick={props.onOpen}>
          {t("actions.openFile")}
        </button>
        <button disabled={running || !buffer} onClick={props.onSave}>
          {t("actions.saveFile")}
        </button>
        <button
          disabled={running || needChip}
          title={needChip ? t("actions.needChip") : undefined}
          onClick={props.onSaveProfile}
        >
          {t("actions.saveProfile")}
        </button>
        <span className="spacer" />
        <button className="danger" disabled={!canWrite} title={fileReason} onClick={props.onWrite}>
          {t("actions.write")}
        </button>
        <button disabled={!canWrite} title={fileReason} onClick={props.onVerify}>
          {t("actions.verify")}
        </button>
      </div>

      {buffer && (
        <p className="file-line">
          {t("file.loaded", { name: buffer.name, size: formatBytes(buffer.data.length) })}
          {mismatch && chip && (
            <span className="warning">
              {" "}
              {t("file.sizeMismatch", { bytes: buffer.data.length, expected: chip.codeSize })}
            </span>
          )}
        </p>
      )}

      {job && (
        <div className="job" aria-live="polite">
          <div className="job-line">
            <span>{t(`job.phase.${job.phase}`)}</span>
            <span className="muted">{percent}%</span>
            <button onClick={props.onCancel}>{t("actions.cancel")}</button>
          </div>
          <div
            className="progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div style={{ width: `${percent}%` }} />
          </div>
        </div>
      )}

      <div aria-live="polite">
        {props.message && (
          <div className={`message ${props.message.tone}`}>
            <strong>{props.message.text}</strong>
            {props.message.detail && (
              <details>
                <summary>{t("job.details")}</summary>
                <p className="small">{props.message.detail}</p>
              </details>
            )}
            {props.message.preflight && <PreflightList report={props.message.preflight} />}
          </div>
        )}
      </div>

      <h3 className="data-title">{t("hex.title")}</h3>
      <HexView data={buffer?.data} />
    </section>
  );
}
