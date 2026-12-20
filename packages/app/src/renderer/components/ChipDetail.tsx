import { useT } from "../i18n/context";
import { formatBytes } from "../lib/format";
import { buildInsertionSvg } from "../lib/insertion";
import { decodePackage } from "@t48/core/chips-package";
import { SupportBadge } from "./ChipPicker";
import type { ChipEntry } from "../../shared/api";

/**
 * Packages whose socket placement was confirmed on the real programmer. DIP8: photo of a 24LC64 in the
 * socket, matching the IC symbol printed on the device. Other packages follow the same rule but are
 * not confirmed yet.
 */
const PLACEMENT_VERIFIED = new Set<string>(["DIP8"]);

export function ChipDetail({
  chip,
  favorite,
  onToggleFavorite,
}: {
  chip: ChipEntry | undefined;
  favorite: boolean;
  onToggleFavorite: () => void;
}) {
  const t = useT();
  if (!chip) {
    return (
      <section className="card detail empty-card">
        <p className="muted">{t("chips.select")}</p>
      </section>
    );
  }
  const info = decodePackage({ packageDetails: chip.packageDetails, pinMap: chip.pinMap });
  const svg = buildInsertionSvg(
    {
      label: chip.package,
      pinCount: info.pinCount,
      chipName: chip.name,
      verified: PLACEMENT_VERIFIED.has(chip.package),
    },
    {
      pin1: t("insertion.pin1"),
      lever: t("insertion.lever"),
      adapter: t("insertion.adapter"),
      unverified: t("insertion.unverified"),
    },
  );
  return (
    <section className="card detail" aria-label={chip.name}>
      <div className="detail-info">
        <div className="detail-title">
          <h2>{chip.name}</h2>
          <button
            className="star"
            aria-pressed={favorite}
            aria-label={t("chip.favorite")}
            title={t("chip.favorite")}
            onClick={onToggleFavorite}
          >
            {favorite ? "★" : "☆"}
          </button>
        </div>
        <SupportBadge level={chip.support} />
        <p className="muted">{t(`support.hint.${chip.support}`)}</p>
        <dl>
          <dt>{t("chip.manufacturer")}</dt>
          <dd>{chip.manufacturer}</dd>
          <dt>{t("chip.package")}</dt>
          <dd>{chip.package}</dd>
          <dt>{t("chip.memory")}</dt>
          <dd>{formatBytes(chip.codeSize)}</dd>
          {chip.pageSize > 0 && (
            <>
              <dt>{t("chip.pageSize")}</dt>
              <dd>{formatBytes(chip.pageSize)}</dd>
            </>
          )}
        </dl>
      </div>
      <figure className="insertion-figure">
        <figcaption>{t("insertion.title")}</figcaption>
        <div className="insertion-art" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="muted small">{t("insertion.note")}</p>
      </figure>
    </section>
  );
}
