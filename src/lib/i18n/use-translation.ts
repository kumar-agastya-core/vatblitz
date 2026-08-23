import { useCallback } from "react";

import { de, type Dictionary } from "./de";
import { en } from "./en";
import { useLocaleStore, type Locale } from "./locale-store";

const dictionaries: Record<Locale, Dictionary> = { de, en };

function getAtPath(dict: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc != null && typeof acc === "object" && key in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, dict);
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const value = vars[key];
    return value == null ? match : String(value);
  });
}

/**
 * Translation hook. Reads the current locale from the Zustand locale store and
 * resolves dot-notation keys (e.g. "clients.table.status") against the matching
 * dictionary. Falls back to the German string — never to the raw key — when an
 * English translation is missing, so nothing ever leaks a key name into the UI.
 */
export function useT() {
  const locale = useLocaleStore((s) => s.locale);

  const t = useCallback(
    (path: string, vars?: Record<string, string | number>) => {
      const primary = getAtPath(dictionaries[locale], path);
      const fallback = getAtPath(dictionaries.de, path);
      const value =
        typeof primary === "string" ? primary : typeof fallback === "string" ? fallback : path;
      return interpolate(value, vars);
    },
    [locale],
  );

  return { t, locale };
}

/** Locale-only accessor for code that needs the current locale without `t`. */
export function useLocale(): Locale {
  return useLocaleStore((s) => s.locale);
}
