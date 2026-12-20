import { useState } from "react";
import { Modal } from "./Modal";
import { useT } from "../i18n/context";
import { hasKey, type Key } from "../i18n";
import type { ChipEntry, ProfileAction } from "../../shared/api";

const api = window.t48;
const ACTIONS: ProfileAction[] = ["write", "verify", "read"];

/** The error text for a failed create: translated where a text exists, the server's message else. */
function createError(t: (key: Key) => string, code: string, message: string): string {
  const key = `error.${code}`;
  return hasKey(key) ? t(key) : message;
}

export function NewProfileDialog(props: {
  chip: ChipEntry | undefined;
  /** The data in the editor, when there is some. */
  editorData: Uint8Array | undefined;
  fileName: string;
  initialSource: "pick" | "buffer";
  onClose: () => void;
  onCreated: () => void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const [action, setAction] = useState<ProfileAction>("write");
  const [source, setSource] = useState<"pick" | "buffer">(
    props.initialSource === "buffer" && props.editorData ? "buffer" : "pick",
  );
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const needsImage = action !== "read";

  const create = async (): Promise<void> => {
    if (!props.chip) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.profiles.create({
        name,
        chipId: props.chip.id,
        action,
        source: needsImage ? source : "none",
        ...(needsImage && source === "buffer"
          ? { data: props.editorData, suggestedName: props.fileName || "image.bin" }
          : {}),
      });
      if (result.ok) props.onCreated();
      else if (result.code !== "CANCELLED") setError(createError(t, result.code, result.message));
    } catch {
      setError(t("profiles.new.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t("profiles.new.title")} onClose={props.onClose} wide>
      <label className="field">
        <span>{t("profiles.new.name")}</span>
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      <p className="muted small">
        {t("profiles.new.chip")}: <strong>{props.chip?.name ?? t("profiles.new.noChip")}</strong>
      </p>
      <fieldset className="choices">
        <legend>{t("profiles.new.action")}</legend>
        {ACTIONS.map((a) => (
          <label key={a} className="check-row">
            <input
              type="radio"
              name="action"
              checked={action === a}
              onChange={() => setAction(a)}
            />
            <span>{t(`actions.${a}`)}</span>
          </label>
        ))}
      </fieldset>
      {needsImage && (
        <fieldset className="choices">
          <legend>{t("profiles.new.image")}</legend>
          <label className="check-row">
            <input
              type="radio"
              name="source"
              checked={source === "pick"}
              onChange={() => setSource("pick")}
            />
            <span>{t("profiles.new.pick")}</span>
          </label>
          <label className="check-row">
            <input
              type="radio"
              name="source"
              checked={source === "buffer"}
              disabled={!props.editorData}
              onChange={() => setSource("buffer")}
            />
            <span>
              {t("profiles.new.buffer")}
              <small className="muted">{t("profiles.new.bufferHint")}</small>
            </span>
          </label>
        </fieldset>
      )}
      {error && (
        <p className="message error" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <button onClick={props.onClose}>{t("confirm.cancel")}</button>
        <button
          className="primary"
          disabled={busy || !props.chip || name.trim() === ""}
          onClick={() => void create()}
        >
          {t("profiles.new.create")}
        </button>
      </div>
    </Modal>
  );
}

export function ChangedImageDialog(props: {
  profile: string;
  file: string;
  onUse: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <Modal title={t("profiles.changed.title")} onClose={props.onCancel}>
      <p>{t("profiles.changed.body", { name: props.file, profile: props.profile })}</p>
      <div className="modal-actions">
        <button onClick={props.onCancel}>{t("confirm.cancel")}</button>
        <button className="primary" onClick={props.onUse}>
          {t("profiles.changed.use")}
        </button>
      </div>
    </Modal>
  );
}

export function ConfirmDeleteProfile(props: {
  name: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <Modal title={t("profiles.delete.title")} onClose={props.onCancel}>
      <p>{t("profiles.delete.body", { name: props.name })}</p>
      <div className="modal-actions">
        <button onClick={props.onCancel}>{t("confirm.cancel")}</button>
        <button className="primary danger" onClick={props.onConfirm}>
          {t("profiles.delete.confirm")}
        </button>
      </div>
    </Modal>
  );
}

export function RenameProfileDialog(props: {
  name: string;
  onRename: (name: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(props.name);
  return (
    <Modal title={t("profiles.rename.title")} onClose={props.onCancel}>
      <label className="field">
        <span>{t("profiles.new.name")}</span>
        <input
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && name.trim() && props.onRename(name)}
          autoFocus
        />
      </label>
      <div className="modal-actions">
        <button onClick={props.onCancel}>{t("confirm.cancel")}</button>
        <button
          className="primary"
          disabled={name.trim() === ""}
          onClick={() => props.onRename(name)}
        >
          {t("profiles.rename.confirm")}
        </button>
      </div>
    </Modal>
  );
}
