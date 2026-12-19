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

export function ChipPicker(props: {
  query: string;
  onQuery: (q: string) => void;
  filter: ChipFilter;
  onFilter: (f: ChipFilter) => void;
  facets: { manufacturers: string[]; packages: string[] } | undefined;
  result: { total: number; chips: ChipEntry[] } | undefined;
  selectedId: string | undefined;
  onSelect: (chip: ChipEntry) => void;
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
      <p className="muted count" aria-live="polite">
        {result ? t("chips.count", { count: result.total }) : t("chips.loading")}
        {result && result.total > result.chips.length
          ? ` · ${t("chips.limited", { shown: result.chips.length })}`
          : ""}
      </p>
      <ul className="chip-list" role="listbox" aria-label={t("chips.title")}>
        {result?.chips.map((chip) => (
          <li key={chip.id} role="option" aria-selected={chip.id === props.selectedId}>
            <button
              className={`chip-row${chip.id === props.selectedId ? " selected" : ""}`}
              onClick={() => props.onSelect(chip)}
            >
              <span className="chip-name">{chip.name}</span>
              <span className="chip-meta">
                {chip.manufacturer} · {chip.package}
              </span>
              <SupportBadge level={chip.support} />
            </button>
          </li>
        ))}
        {result && result.chips.length === 0 && <li className="empty">{t("chips.none")}</li>}
      </ul>
    </section>
  );
}
