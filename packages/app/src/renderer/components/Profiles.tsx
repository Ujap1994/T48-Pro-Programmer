import { useCallback, useEffect, useState } from "react";
import { useLang, useT } from "../i18n/context";
import { formatBytes } from "../lib/format";
import { ConfirmDeleteProfile, RenameProfileDialog } from "./ProfileDialogs";
import type { ChipEntry, ProfileView } from "../../shared/api";

const api = window.t48;

/** The last part of a path, whichever separator the system uses. */
export const baseName = (path: string): string => path.split(/[\\/]/).pop() ?? path;

export function Profiles(props: {
  onNew: () => void;
  onRun: (id: string) => void;
  /** True while a job runs: nothing new can be started then. */
  busy: boolean;
  /** The folder with the profile files. */
  folder: string;
}) {
  const t = useT();
  const lang = useLang();
  const [views, setViews] = useState<ProfileView[]>();
  const [chips, setChips] = useState<Map<string, ChipEntry>>(new Map());
  const [deleting, setDeleting] = useState<ProfileView>();
  const [renaming, setRenaming] = useState<ProfileView>();

  const reload = useCallback(async () => {
    const list = await api.profiles.list();
    setViews(list);
    const found = await api.chips.byIds([...new Set(list.map((v) => v.profile.chipId))]);
    setChips(new Map(found.map((c) => [c.id, c])));
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const replace = (updated: ProfileView | null): void => {
    if (updated) setViews((list) => list?.map((v) => (v.id === updated.id ? updated : v)));
    else void reload();
  };

  const problemText = (view: ProfileView): string | undefined => {
    const problem = view.problem;
    if (!problem) return undefined;
    if (problem.code === "SIZE_MISMATCH") {
      return t("file.sizeMismatch", {
        bytes: view.profile.image?.size ?? 0,
        expected: chips.get(view.profile.chipId)?.codeSize ?? 0,
      });
    }
    return problem.code === "UNKNOWN_CHIP" ? t("error.UNKNOWN_CHIP") : t("error.UNSUPPORTED_CHIP");
  };

  return (
    <section className="card profiles" aria-label={t("profiles.title")}>
      <h2>{t("profiles.title")}</h2>
      <p className="muted small">{t("profiles.intro")}</p>
      <p className="muted small">
        {t("profiles.folder")} <code>{props.folder}</code>
      </p>
      <div className="button-row">
        <button className="primary" onClick={props.onNew}>
          {t("profiles.new")}
        </button>
      </div>
      {views && views.length === 0 && <p className="muted">{t("profiles.empty")}</p>}
      <ul className="profile-list">
        {views?.map((v) => {
          const chip = chips.get(v.profile.chipId);
          const problem = problemText(v);
          const imageState = v.image === "none" ? undefined : v.image;
          const runnable = !v.problem && v.image !== "missing" && !props.busy;
          return (
            <li key={v.id} className="profile-row">
              <div className="what">
                <strong>{v.profile.name}</strong>
                <span className="muted small">
                  {chip?.name ?? v.profile.chipId} · {t(`profiles.badge.${v.profile.action}`)}
                </span>
              </div>
              <div className="image">
                {v.profile.image && imageState ? (
                  <>
                    <span title={v.profile.image.path}>{baseName(v.profile.image.path)}</span>
                    <span className="muted small">
                      {formatBytes(v.profile.image.size)} ·{" "}
                      <span className={`image-state ${imageState}`}>
                        {t(`profiles.image.${imageState}`)}
                      </span>
                    </span>
                  </>
                ) : (
                  <span className="muted small">{t("profiles.noImage")}</span>
                )}
                {problem && <span className="warning small">{problem}</span>}
              </div>
              <span className="last-run muted small">
                {v.profile.lastRun
                  ? t(v.profile.lastRun.ok ? "profiles.lastRun.ok" : "profiles.lastRun.failed", {
                      time: new Date(v.profile.lastRun.at).toLocaleString(lang),
                    })
                  : t("profiles.neverRun")}
              </span>
              <div className="row-actions">
                <button className="primary" disabled={!runnable} onClick={() => props.onRun(v.id)}>
                  {t("profiles.run")}
                </button>
                {v.image === "missing" && (
                  <button onClick={() => void api.profiles.relink(v.id).then(replace)}>
                    {t("profiles.chooseFile")}
                  </button>
                )}
                {v.image === "changed" && (
                  <button onClick={() => void api.profiles.accept(v.id).then(replace)}>
                    {t("profiles.useNew")}
                  </button>
                )}
                <button onClick={() => setRenaming(v)}>{t("profiles.rename")}</button>
                <button className="danger" onClick={() => setDeleting(v)}>
                  {t("profiles.delete")}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {deleting && (
        <ConfirmDeleteProfile
          name={deleting.profile.name}
          onCancel={() => setDeleting(undefined)}
          onConfirm={() => {
            const gone = deleting;
            setDeleting(undefined);
            void api.profiles.remove(gone.id).then(reload);
          }}
        />
      )}
      {renaming && (
        <RenameProfileDialog
          name={renaming.profile.name}
          onCancel={() => setRenaming(undefined)}
          onRename={(name) => {
            const target = renaming;
            setRenaming(undefined);
            void api.profiles.rename(target.id, name).then(replace);
          }}
        />
      )}
    </section>
  );
}
