// Source strings are written in German (the spec's UI language); EN maps German -> English.
// DE_OVERRIDES covers keys whose source text is not German (codes, English-source labels).
import { EN, DE_OVERRIDES } from "./i18n-dict";

export type Lang = "de" | "en";
export const LANG_COOKIE = "vb_lang";
export const DEFAULT_LANG: Lang = "en";

let current: Lang = DEFAULT_LANG; // client-side current language (set by LangProvider during render)
export const setLang = (l: Lang) => { current = l; };
export const getLang = () => current;
export const parseLang = (v: string | undefined | null): Lang => (v === "de" || v === "en" ? v : DEFAULT_LANG);

const warned = new Set<string>();
export function tr(lang: Lang, s: string, vars?: Record<string, string | number>): string {
  let out = lang === "en" ? EN[s] : DE_OVERRIDES[s];
  if (out === undefined) {
    out = s;
    if (lang === "en" && process.env.NODE_ENV !== "production" && !warned.has(s) && /[A-Za-zÄÖÜäöüß]{3}/.test(s)) { warned.add(s); console.warn(`[i18n] missing EN: ${JSON.stringify(s)}`); }
  }
  return vars ? out.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? "")) : out;
}
export const t = (s: string, vars?: Record<string, string | number>) => tr(current, s, vars);

/** Exception descriptions are stored as text; known generated patterns are re-rendered in the current language. */
export function trDesc(s: string): string {
  if (s.startsWith("i18n:")) { try { const j = JSON.parse(s.slice(5)); const p = Object.fromEntries(Object.entries(j.p ?? {}).map(([k, v]) => [k, typeof v === "string" && v in EN ? t(v) : v])); return t(j.k, p as Record<string, string | number>); } catch { return s; } } // parameter values that are dictionary keys (ja/nein, category names…) follow the UI language
  const m = s.match(/^Bankbuchung €([\d.,]+) nicht zugeordnet seit (.+)$/) ?? s.match(/^Bank txn €([\d.,]+) unmatched since (.+)$/);
  return m ? t("Bankbuchung €{a} nicht zugeordnet seit {d}", { a: m[1], d: m[2] }) : t(s);
}
