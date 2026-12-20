import { useT } from "../i18n/context";
import type { ChipEntry, ChipFilter } from "../../shared/api";

const SUPPORT: ChipEntry["support"][] = [
  "hardware-verified",
  "trace-verified",
  "experimental",
  "listed",
];

export function SupportBadge({ level }: { level: ChipEntry["support"] }) {
  const t = useT();
  return <span className={`badge ${level}`}>{t(`support.${level}`)}</span>;
}

export type Scope = "all" | "favorites" | "recent";
const SCOPES: Scope[] = ["all", "favorites", "recent"];

export function ChipPicker(props: {
  query: string;
  onQuery: (q: string) => void;
  filter: ChipFilter;
  onFilter: (f: ChipFilter) => void;
  facets: { manufacturers: string[]; packages: string[] } | undefined;
  result: { total: number; chips: ChipEntry[] } | undefined;
  selectedId: string | undefined;
  onSelect: (chip: ChipEntry) => void;
  scope: Scope;
  onScope: (scope: Scope) => void;
  /** The starred chips (ids). */
  favorites: ReadonlySet<string>;
  onToggleFavorite: (chip: ChipEntry) => void;
  /** Favourites or recents are selected and there are none at all (not: none match the search). */
  scopeEmpty: boolean;
}) {
  const t = useT();
  const { filter, onFilter, result } = props;
  const select = (
    label: string,
    value: string | undefined,
    options: string[],
    set: (v: string | undefined) => void,
    render?: (v: string) => string,
  ) => (
    <label className="field">
      <span>{label}</span>
      <select value={value ?? ""} onChange={(e) => set(e.target.value || undefined)}>
        <option value="">{t("chips.all")}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {render ? render(o) : o}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="card picker" aria-label={t("chips.title")}>
      <h2>{t("chips.title")}</h2>
      <input
        type="search"
        className="search"
        value={props.query}
        placeholder={t("chips.search")}
        aria-label={t("chips.search")}
        onChange={(e) => props.onQuery(e.target.value)}
        autoFocus
      />
      <div className="scope" role="radiogroup" aria-label={t("chips.scope.label")}>
        {SCOPES.map((scope) => (
          <button
            key={scope}
            role="radio"
            aria-checked={props.scope === scope}
            onClick={() => props.onScope(scope)}
          >
            {t(`chips.scope.${scope}`)}
          </button>
        ))}
      </div>
      {props.scope === "all" && (
        <div className="filters">
          {select(
            t("chips.manufacturer"),
            filter.manufacturer,
            props.facets?.manufacturers ?? [],
            (v) => onFilter({ ...filter, manufacturer: v }),
          )}
          {select(t("chips.package"), filter.package, props.facets?.packages ?? [], (v) =>
            onFilter({ ...filter, package: v }),
          )}
          {select(
            t("chips.support"),
            filter.support,
            SUPPORT,
            (v) => onFilter({ ...filter, support: v as ChipFilter["support"] }),
            (v) => t(`support.${v as ChipEntry["support"]}`),
          )}
        </div>
      )}
      <p className="muted count" aria-live="polite">
        {result ? t("chips.count", { count: result.total }) : t("chips.loading")}
        {result && result.total > result.chips.length
          ? ` · ${t("chips.limited", { shown: result.chips.length })}`
          : ""}
      </p>
      <ul className="chip-list" role="listbox" aria-label={t("chips.title")}>
        {result?.chips.map((chip) => (
          <li
            key={chip.id}
            className="chip-item"
            role="option"
            aria-selected={chip.id === props.selectedId}
          >
            <button
              className={`chip-row${chip.id === props.selectedId ? " selected" : ""}`}
              onClick={() => props.onSelect(chip)}
            >
              <span className="chip-name" title={chip.name}>
                {chip.name}
              </span>
              <span className="chip-meta">
                {chip.manufacturer} · {chip.package}
              </span>
              <SupportBadge level={chip.support} />
            </button>
            <button
              className="star"
              aria-pressed={props.favorites.has(chip.id)}
              aria-label={t(
                props.favorites.has(chip.id) ? "chips.favorite.remove" : "chips.favorite.add",
                {
                  name: chip.name,
                },
              )}
              onClick={() => props.onToggleFavorite(chip)}
            >
              {props.favorites.has(chip.id) ? "★" : "☆"}
            </button>
          </li>
        ))}
        {result && result.chips.length === 0 && (
          <li className="empty">
            {props.scopeEmpty
              ? t(props.scope === "favorites" ? "chips.noFavorites" : "chips.noRecent")
              : t("chips.none")}
          </li>
        )}
      </ul>
    </section>
  );
}
