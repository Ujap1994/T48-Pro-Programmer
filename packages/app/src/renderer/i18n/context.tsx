import { createContext, useContext, useMemo, type ReactNode } from "react";
import { translate, type Key, type Lang, type Params } from "./index";

type Translate = (key: Key, params?: Params) => string;

const Context = createContext<{ lang: Lang; t: Translate }>({
  lang: "en",
  t: (key, params) => translate("en", key, params),
});

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value = useMemo(
    () => ({ lang, t: ((key, params) => translate(lang, key, params)) as Translate }),
    [lang],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useT = (): Translate => useContext(Context).t;
export const useLang = (): Lang => useContext(Context).lang;
