import { de } from "@/lib/i18n/de";
import { en } from "@/lib/i18n/en";
import { useLocaleStore, type Locale } from "@/lib/i18n/locale-store";

const NUMBER_LOCALE: Record<Locale, string> = {
  de: "de-DE",
  en: "en-US",
};

function currentLocale(locale?: Locale): Locale {
  return locale ?? useLocaleStore.getState().locale;
}

function formatsFor(locale: Locale) {
  return locale === "en" ? en.formats : de.formats;
}

function interpolate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const value = vars[key];
    return value == null ? match : String(value);
  });
}

// Amounts stay in EUR regardless of UI language (this is German bookkeeping
// data) — only the thousands/decimal separator formatting follows the locale.
export function formatEur(value: number | null | undefined, locale?: Locale): string {
  const l = currentLocale(locale);
  return new Intl.NumberFormat(NUMBER_LOCALE[l], { style: "currency", currency: "EUR" }).format(
    value ?? 0,
  );
}

// AI token cost is genuinely in USD (that's what Anthropic bills in) — shown
// as USD rather than converted to EUR, since a made-up FX rate would just
// replace one fabricated number with another. See computeCostUsd in ai-cost.ts.
export function formatUsd(value: number | null | undefined, locale?: Locale): string {
  const l = currentLocale(locale);
  return new Intl.NumberFormat(NUMBER_LOCALE[l], { style: "currency", currency: "USD" }).format(
    value ?? 0,
  );
}

export function formatNumber(value: number | null | undefined, locale?: Locale): string {
  const l = currentLocale(locale);
  return new Intl.NumberFormat(NUMBER_LOCALE[l]).format(value ?? 0);
}

export function formatPercent(value: number | null | undefined, locale?: Locale): string {
  if (value == null || Number.isNaN(value)) return "–";
  const l = currentLocale(locale);
  return `${new Intl.NumberFormat(NUMBER_LOCALE[l], { maximumFractionDigits: 0 }).format(value * 100)} %`;
}

export function formatDate(iso: string | null | undefined, locale?: Locale): string {
  if (!iso) return "–";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "–";
  const l = currentLocale(locale);
  if (l === "en") {
    return d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
  }
  return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function formatDateTime(iso: string | null | undefined, locale?: Locale): string {
  if (!iso) return "–";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "–";
  const l = currentLocale(locale);
  if (l === "en") {
    return d.toLocaleString("en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return d.toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDuration(
  startedAt: string | null | undefined,
  finishedAt: string | null | undefined,
  locale?: Locale,
): string {
  if (!startedAt) return "–";
  const l = currentLocale(locale);
  const f = formatsFor(l);
  const start = new Date(startedAt).getTime();
  const end = finishedAt ? new Date(finishedAt).getTime() : Date.now();
  const seconds = Math.max(0, Math.round((end - start) / 1000));
  if (seconds < 60) return interpolate(f.seconds, { n: seconds });
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) {
    return rest
      ? interpolate(f.minutesSeconds, { n: minutes, s: rest })
      : interpolate(f.minutes, { n: minutes });
  }
  const hours = Math.floor(minutes / 60);
  return interpolate(f.hoursMinutes, { h: hours, m: minutes % 60 });
}

export function formatAge(iso: string | null | undefined, locale?: Locale): string {
  if (!iso) return "–";
  const l = currentLocale(locale);
  const f = formatsFor(l);
  const diffMs = Date.now() - new Date(iso).getTime();
  const days = Math.floor(diffMs / 86_400_000);
  if (days <= 0) return f.sinceToday;
  if (days === 1) return f.sinceOneDay;
  return interpolate(f.sinceDays, { n: days });
}
