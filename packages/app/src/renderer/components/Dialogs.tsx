import { Modal } from "./Modal";
import { useT } from "../i18n/context";
import type { AppSettings, UpdateInfo } from "../../shared/api";

export function ConfirmWrite({
  chip,
  bytes,
  profile,
  onConfirm,
  onCancel,
}: {
  chip: string;
  bytes: string;
  /** The profile this write was started from, if any. */
  profile?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <Modal title={t("confirm.write.title")} onClose={onCancel}>
      {profile && <p className="muted">{t("confirm.write.profile", { name: profile })}</p>}
      <p>{t("confirm.write.body", { bytes, chip })}</p>
      <p className="warning">{t("confirm.write.notChecked")}</p>
      <div className="modal-actions">
        <button onClick={onCancel}>{t("confirm.cancel")}</button>
        <button className="primary danger" onClick={onConfirm}>
          {t("confirm.write.confirm")}
        </button>
      </div>
    </Modal>
  );
}

export function ConfirmDiscard({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <Modal title={t("editor.discard.title")} onClose={onCancel}>
      <p>{t("editor.discard.body")}</p>
      <div className="modal-actions">
        <button onClick={onCancel}>{t("confirm.cancel")}</button>
        <button className="primary danger" onClick={onConfirm}>
          {t("editor.discard.confirm")}
        </button>
      </div>
    </Modal>
  );
}

export function UpdateDialog({
  update,
  current,
  onCancel,
  onDownload,
  onSkip,
}: {
  update: UpdateInfo;
  current: string;
  onCancel: () => void;
  onDownload: () => void;
  onSkip: () => void;
}) {
  const t = useT();
  return (
    <Modal title={t("update.title")} onClose={onCancel} wide>
      <p>{t("update.line", { version: update.version, current })}</p>
      {update.notes && (
        <>
          <h3>{t("update.notes")}</h3>
          {/* Plain text on purpose: release notes are never rendered as HTML. */}
          <pre className="notes">{update.notes}</pre>
        </>
      )}
      <div className="modal-actions">
        <button onClick={onCancel}>{t("update.cancel")}</button>
        <button onClick={onSkip}>{t("update.skip")}</button>
        <button className="primary" onClick={onDownload}>
          {t("update.download")}
        </button>
      </div>
    </Modal>
  );
}

export function ConfirmDeleteDump({
  name,
  backup,
  onConfirm,
  onCancel,
}: {
  name: string;
  backup: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <Modal title={t("history.delete.title")} onClose={onCancel}>
      <p>{t("history.delete.body", { name })}</p>
      {backup && <p className="warning">{t("history.delete.backup")}</p>}
      <div className="modal-actions">
        <button onClick={onCancel}>{t("confirm.cancel")}</button>
        <button className="primary danger" onClick={onConfirm}>
          {t("history.delete.confirm")}
        </button>
      </div>
    </Modal>
  );
}

export function SettingsDialog({
  settings,
  version,
  backupDir,
  onChange,
  onClose,
}: {
  settings: AppSettings;
  version: string;
  backupDir: string;
  onChange: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Modal title={t("settings.title")} onClose={onClose} wide>
      <label className="field row">
        <span>{t("settings.language")}</span>
        <select
          value={settings.language}
          onChange={(e) => onChange({ language: e.target.value as AppSettings["language"] })}
        >
          <option value="auto">{t("settings.language.auto")}</option>
          <option value="en">English</option>
          <option value="de">Deutsch</option>
        </select>
      </label>
      <label className="check-row">
        <input
          type="checkbox"
          checked={settings.updateCheck}
          onChange={(e) => onChange({ updateCheck: e.target.checked })}
        />
        <span>
          {t("settings.updateCheck")}
          <small className="muted">{t("settings.updateCheck.hint")}</small>
        </span>
      </label>
      <label className="field row">
        <span>{t("settings.keepReads")}</span>
        <input
          type="number"
          min={0}
          max={1000}
          step={1}
          value={settings.historyKeepReads}
          onChange={(e) => {
            const n = e.target.valueAsNumber;
            if (Number.isInteger(n) && n >= 0 && n <= 1000) onChange({ historyKeepReads: n });
          }}
        />
      </label>
      <p className="muted small">{t("settings.keepReads.hint")}</p>
      <p className="muted small">
        {t("settings.backupDir")}: <code>{backupDir}</code>
      </p>
      <h3>{t("settings.about")}</h3>
      <p>
        {t("app.title")} · {t("settings.version", { version })}
      </p>
      <p className="muted small">{t("settings.license")}</p>
      <h3>{t("settings.disclaimer.title")}</h3>
      <p className="muted small">{t("settings.disclaimer.body")}</p>
      <div className="modal-actions">
        <button className="primary" onClick={onClose}>
          {t("settings.close")}
        </button>
      </div>
    </Modal>
  );
}
