"use client";
import { Fragment, ReactNode, createContext, useContext, useState } from "react";
import { Lang, LANG_COOKIE, setLang } from "@/lib/i18n";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const Ctx = createContext<{ lang: Lang; change: (l: Lang) => void }>({ lang: "en", change: () => {} });
export const useLang = () => useContext(Ctx);

export function LangProvider({ initial, children }: { initial: Lang; children: ReactNode }) {
  const [lang, set] = useState<Lang>(initial);
  setLang(lang); // synchronous so t() / L / formatters see the new language in this render pass
  const change = (l: Lang) => {
    document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`; // also sent to the API for translated errors
    document.documentElement.lang = l;
    setLang(l); set(l);
  };
  return <Ctx.Provider value={{ lang, change }}><Fragment key={lang}>{children}</Fragment></Ctx.Provider>;
}

export function LangSwitch() {
  const { lang, change } = useLang();
  return <ToggleGroup type="single" variant="outline" size="sm" value={lang} onValueChange={(v) => v && change(v as Lang)} aria-label="Language / Sprache">
    <ToggleGroupItem value="en" aria-label="English">EN</ToggleGroupItem>
    <ToggleGroupItem value="de" aria-label="Deutsch">DE</ToggleGroupItem>
  </ToggleGroup>;
}
