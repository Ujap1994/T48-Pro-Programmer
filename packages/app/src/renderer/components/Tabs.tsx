import { useT } from "../i18n/context";

export type TabId =
  "chip" | "profiles" | "history" | "editor" | "calculator" | "registers" | "diagnostics";
const TABS: TabId[] = [
  "chip",
  "profiles",
  "history",
  "editor",
  "calculator",
  "registers",
  "diagnostics",
];

export function Tabs({
  active,
  onChange,
  modified,
}: {
  active: TabId;
  onChange: (tab: TabId) => void;
  modified: boolean;
}) {
  const t = useT();
  return (
    <nav className="tabs" role="tablist">
      {TABS.map((id) => (
        <button
          key={id}
          role="tab"
          id={`tab-${id}`}
          aria-selected={active === id}
          className={active === id ? "tab active" : "tab"}
          onClick={() => onChange(id)}
        >
          {t(`tab.${id}`)}
          {id === "editor" && modified && (
            <span
              className="dirty-dot"
              title={t("editor.modified")}
              aria-label={t("editor.modified")}
            />
          )}
        </button>
      ))}
    </nav>
  );
}
