import { useT } from "../i18n/context";
import { hasKey } from "../i18n";
import type { PreflightReport } from "../../shared/api";

export function PreflightList({ report }: { report: PreflightReport }) {
  const t = useT();
  return (
    <div className="preflight">
      <h3>{t("preflight.title")}</h3>
      <ul>
        {report.checks.map((check) => (
          <li key={check.id} className={`check ${check.status}`}>
            <span className="check-status">{t(`preflight.status.${check.status}`)}</span>
            <span className="check-name">
              {hasKey(`preflight.id.${check.id}`)
                ? t(`preflight.id.${check.id}` as never)
                : check.id}
            </span>
            <span className="muted small">{check.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
