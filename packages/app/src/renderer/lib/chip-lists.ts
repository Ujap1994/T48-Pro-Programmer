import type { ChipEntry } from "../../shared/api";

/** The most chips that can be starred. */
export const MAX_FAVORITES = 200;

/** Stars the chip, or takes the star away. A full list does not grow. */
export function toggleFavorite(list: readonly string[], id: string): string[] {
  if (list.includes(id)) return list.filter((entry) => entry !== id);
  if (list.length >= MAX_FAVORITES) return [...list];
  return [...list, id];
}

/** The chips whose name or manufacturer contains the text (ignoring case); the order is kept. */
export function filterChips<T extends Pick<ChipEntry, "name" | "manufacturer">>(
  chips: readonly T[],
  query: string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [...chips];
  return chips.filter((c) => `${c.name} ${c.manufacturer}`.toLowerCase().includes(needle));
}
