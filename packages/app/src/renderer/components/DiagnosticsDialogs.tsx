import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import { useT } from "../i18n/context";
import { hasKey, type Key } from "../i18n";
import { checkKind } from "../lib/diagnostics-view";
import { progressPercent } from "../lib/format";
import type { SelfTestOutcome, SelfTestReport } from "../../shared/api";

const api = window.t48;

function Failed({ report }: { report: SelfTestReport }) {
  const t = useT();
  const failed = report.checks.filter((c) => !c.ok);
  return (
    <ul className="selftest-failed">
      {failed.slice(0, 40).map((c) => (
        <li key={c.id}>
          <strong>
            {t(`diag.group.${c.group}`)}
            {c.pin !== undefined ? ` · ${t("diag.pin", { pin: c.pin })}` : ""}
          </strong>{" "}
          {t(`diag.check.${checkKind(c)}`, { pin: c.pin ?? 0 })}{" "}
          <span className="muted small">{c.message}</span>
        </li>
      ))}
      {failed.length > 40 && (
        <li className="muted">{t("diag.selftest.more", { count: failed.length - 40 })}</li>
      )}
    </ul>
  );
}

/**
 * The self-test drives voltages onto every pin of the socket: it only runs after the user confirms that the
 * socket is empty (the main process refuses without it, too).
 */
export function SelfTestDialog(props: { onStopLive: () => void; onClose: () => void }) {
  const t = useT();
  const [confirmed, setConfirmed] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [outcome, setOutcome] = useState<SelfTestOutcome>();

  useEffect(
    () =>
      api.diagnostics.onEvent((event) => {
        if (event.type === "selftest-progress")
          setProgress({ done: event.done, total: event.total });
      }),
    [],
  );

  const run = async (): Promise<void> => {
    if (!confirmed) return;
    setRunning(true);
    setOutcome(undefined);
    props.onStopLive();
    await api.diagnostics.stop();
    setOutcome(await api.diagnostics.selfTest({ socketEmpty: true }));
    setRunning(false);
  };

  const failure = outcome && !outcome.ok ? outcome.failure : undefined;
  const partial = failure?.extra?.report as SelfTestReport | undefined;
  const errorKey = failure ? `error.${failure.code}` : "";
  return (
    <Modal
      title={t("diag.selftest.title")}
      onClose={running ? () => undefined : props.onClose}
      wide
    >
      <p>
        <span className="badge experimental">{t("diag.selftest.experimental")}</span>{" "}
        <span className="muted small">{t("diag.selftest.experimentalHint")}</span>
      </p>
      <p className="warning">{t("diag.selftest.warning")}</p>
      {!outcome && (
        <label className="check-row">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={running}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          <span>{t("diag.selftest.confirm")}</span>
        </label>
      )}
      {running && (
        <div className="job" aria-live="polite">
          <div className="job-line">
            <span>
              {t("diag.selftest.running", {
                done: progress?.done ?? 0,
                total: progress?.total ?? 0,
              })}
            </span>
            <button onClick={() => void api.job.cancel()}>{t("confirm.cancel")}</button>
          </div>
          <div
            className="progress"
            role="progressbar"
            aria-valuenow={progressPercent(progress?.done ?? 0, progress?.total ?? 0)}
          >
            <div
              style={{ width: `${progressPercent(progress?.done ?? 0, progress?.total ?? 0)}%` }}
            />
          </div>
        </div>
      )}
      {outcome?.ok && outcome.report.ok && (
        <div className="message ok" role="status">
          <strong>{t("diag.selftest.passed")}</strong>
          <p>{t("diag.selftest.passedDetail", { count: outcome.report.checks.length })}</p>
        </div>
      )}
      {outcome?.ok && !outcome.report.ok && (
        <div className="message error" role="status">
          <strong>{t("diag.selftest.problems")}</strong>
          <p>
            {t("diag.selftest.problemsDetail", {
              errors: outcome.report.errors,
              count: outcome.report.checks.length,
            })}
          </p>
          <Failed report={outcome.report} />
        </div>
      )}
      {failure && (
        <div className="message error" role="status">
          <strong>
            {failure.code === "OVERCURRENT"
              ? t("diag.selftest.stopped")
              : failure.code === "ABORTED"
                ? t("job.cancelled")
                : t(hasKey(errorKey) ? (errorKey as Key) : "error.ERROR")}
          </strong>
          {failure.code !== "ABORTED" && <p className="small">{failure.message}</p>}
          {partial && <Failed report={partial} />}
        </div>
      )}
      <div className="modal-actions">
        {outcome ? (
          <button className="primary" onClick={props.onClose}>
            {t("settings.close")}
          </button>
        ) : (
          <>
            <button disabled={running} onClick={props.onClose}>
              {t("confirm.cancel")}
            </button>
            <button
              className="primary danger"
              disabled={!confirmed || running}
              onClick={() => void run()}
            >
              {t("diag.selftest.run")}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
