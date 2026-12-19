import { de } from "./de";
import { en } from "./en";

export type Lang = "en" | "de";
export type Key = keyof typeof en;
export type Params = Record<string, string | number>;

const catalogues: Record<Lang, Record<string, string>> = { en, de };

/** "auto" follows the system language; German is used for every `de*` locale, English otherwise. */
export function pickLanguage(setting: "auto" | Lang, systemLocale: string): Lang {
  if (setting !== "auto") return setting;
  return systemLocale.toLowerCase().startsWith("de") ? "de" : "en";
}

/** Looks a key up, falls back to English, then to the key itself; fills `{name}` placeholders. */
export function translate(lang: Lang, key: Key, params: Params = {}): string {
  const text = catalogues[lang][key] ?? catalogues.en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ""));
}

export const hasKey = (key: string): key is Key => key in en;
