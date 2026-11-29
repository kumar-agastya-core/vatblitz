import { t } from "./i18n";
const TARGET: Record<string, string> = { client: "Mandant", account_template: "Kontenrahmen-Konto", user: "Benutzer", plugin: "Plugin", firm: "Kanzlei", deadline: "Frist", exception: "Ausnahme", integration: "Integration", report_template: "Berichtsvorlage", skr: "Kontenrahmen" };
export const targetLabel = (ref: string, name?: string | null) => {
  if (ref.startsWith("/api/v1/integrations")) return t("Integration");
  const [k, id] = ref.split("/"); if (!TARGET[k]) return name ?? ref;
  return name ? `${t(TARGET[k])}: ${name}` : id && !/^[0-9a-f-]{30,}$/.test(id) ? `${t(TARGET[k])}: ${id}` : t(TARGET[k]);
};
export const actionLabel = (a: string) => { const m = a.match(/^(?:post|patch|put|delete):\/api\/v1\/(.+)$/i); return m ? (t(a) !== a ? t(a) : m[1]) : t(a); };
export function relTime(d: string | Date | null | undefined, lang: string) {
  if (!d) return "–"; const diff = (new Date(d).getTime() - Date.now()) / 1000; const rtf = new Intl.RelativeTimeFormat(lang === "de" ? "de" : "en", { numeric: "auto" });
  const a = Math.abs(diff); if (a < 3600) return rtf.format(Math.round(diff / 60), "minute"); if (a < 86400) return rtf.format(Math.round(diff / 3600), "hour"); return rtf.format(Math.round(diff / 86400), "day");
}
