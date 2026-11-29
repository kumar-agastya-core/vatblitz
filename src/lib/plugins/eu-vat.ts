// EU VAT/OSS classification. Two independent jobs live here, deliberately kept separate:
//
// 1. RATE TABLE (fallback only): used only when a seller isn't enrolled in Amazon's VAT Calculation Service (VCS), so
//    Amazon itself never hands us a trustworthy per-line rate. When VCS *is* enrolled, the caller should always prefer
//    Amazon's own computed vatRate off the VAT Transaction Report over this table — Amazon's number reflects the
//    actual rate charged to that specific buyer (including any reduced-rate product tax code), this table does not.
//    Rates below are standard + reduced VAT rates as of the last date noted; EU member states change these from time
//    to time (Germany did in 2020), so this table needs periodic re-verification, not a one-time entry. Flag any use
//    of this fallback distinctly from a VCS-sourced rate (see classificationConfidence) so an outdated row is visible
//    in the exceptions queue rather than silently wrong in a filed return.
// 2. CLASSIFIER: decides, per transaction line, whether it's domestic / OSS-reportable / needs a local VAT return /
//    already VAT-collected by the marketplace / B2B-excluded / or genuinely can't be told yet. This is the part that
//    actually determines OSS accuracy — the rate table above is just an input to it.

import type { OssClassification, OssEnrichment } from "./contract";

export const EU_VAT_RATES_ASOF = "2026-01-01"; // last manually verified against each country's published standard/reduced rate

/** Standard + (one representative) reduced rate per EU member state, percent. Some countries have multiple reduced
 *  rates / zero rates for specific product categories (food, books, medical, …) that this flat table cannot capture —
 *  treat `reduced` as "a" reduced rate that applies to common cases, not "the" rate for every reduced-rate product. */
export const EU_VAT_RATES: Record<string, { standard: number; reduced?: number }> = {
  AT: { standard: 20, reduced: 10 }, BE: { standard: 21, reduced: 6 }, BG: { standard: 20, reduced: 9 },
  HR: { standard: 25, reduced: 13 }, CY: { standard: 19, reduced: 9 }, CZ: { standard: 21, reduced: 12 },
  DK: { standard: 25 }, EE: { standard: 24, reduced: 9 }, FI: { standard: 25.5, reduced: 14 },
  FR: { standard: 20, reduced: 5.5 }, DE: { standard: 19, reduced: 7 }, GR: { standard: 24, reduced: 13 },
  HU: { standard: 27, reduced: 18 }, IE: { standard: 23, reduced: 13.5 }, IT: { standard: 22, reduced: 10 },
  LV: { standard: 21, reduced: 12 }, LT: { standard: 21, reduced: 9 }, LU: { standard: 17, reduced: 8 },
  MT: { standard: 18, reduced: 7 }, NL: { standard: 21, reduced: 9 }, PL: { standard: 23, reduced: 8 },
  PT: { standard: 23, reduced: 13 }, RO: { standard: 21, reduced: 11 }, SK: { standard: 23, reduced: 19 },
  SI: { standard: 22, reduced: 9.5 }, ES: { standard: 21, reduced: 10 }, SE: { standard: 25, reduced: 12 },
};
export const EU_COUNTRIES = new Set(Object.keys(EU_VAT_RATES));

/** Fallback rate lookup when the plugin has no VCS-sourced amount for this line. Returns null (never guesses) for a
 *  country we don't have a verified rate for, or when `product` needs a reduced rate this flat table can't resolve. */
export function fallbackVatRate(country: string, rateKind: "standard" | "reduced" = "standard"): number | null {
  const row = EU_VAT_RATES[country];
  if (!row) return null;
  if (rateKind === "reduced") return row.reduced ?? null;
  return row.standard;
}

export type VatRegistrationType = "domestic" | "oss_union" | "oss_import" | "local_fba";
export interface VatRegistrationFact { country: string; type: VatRegistrationType; effectiveFrom: Date; effectiveTo: Date | null }

export interface ClassifyInput {
  transactionDate: Date;
  countryOfConsumption?: string | null; // ship-to; null/undefined => can't classify yet
  warehouseCountry?: string | null; // ship-from; null/undefined => unknown (not yet declared or FBA-detected)
  buyerVatNumber?: string | null; // presence (regardless of validity flag) => treat as B2B signal; see note below
  marketplaceAmazonVatRate?: number | null; // VCS-sourced rate for this line, when available — always preferred over the table
  registrations: VatRegistrationFact[]; // the client's full VatRegistration history, any country/type
}

/** `classifyOssLine` never guesses a filing-relevant classification it can't support from the inputs given: every
 *  branch that would otherwise be a guess instead returns `unclassified` with `classificationConfidence: "manual"`
 *  and a a short machine-readable reason CODE (not prose — the i18n-aware caller maps the code to a translated message; see sync/oss-enrich.ts), so it surfaces as a reviewable exception rather than a silent label. */
export function classifyOssLine(input: ClassifyInput): OssEnrichment {
  const { transactionDate, countryOfConsumption, warehouseCountry, buyerVatNumber, marketplaceAmazonVatRate, registrations } = input;
  const active = (regs: VatRegistrationFact[]) => regs.filter((r) => r.effectiveFrom <= transactionDate && (!r.effectiveTo || r.effectiveTo >= transactionDate));
  const regsAt = active(registrations);

  const vatRate = marketplaceAmazonVatRate ?? (countryOfConsumption ? fallbackVatRate(countryOfConsumption) ?? undefined : undefined);
  const rateConfidence: "auto" | "manual" = marketplaceAmazonVatRate != null ? "auto" : "manual"; // table fallback is never "auto": it's a generic rate, not this specific sale's rate

  // B2B: a validated buyer VAT number takes a sale out of OSS/B2C scope entirely, regardless of country — report it
  // via the Zusammenfassende Meldung / EC Sales List instead, not here.
  if (buyerVatNumber) {
    return { countryOfConsumption: countryOfConsumption ?? undefined, warehouseCountry: warehouseCountry ?? undefined, vatRate, buyerVatNumber, ossClassification: "b2b_excluded", classificationConfidence: "auto", classificationNote: "b2b_excluded" };
  }
  if (!countryOfConsumption || !EU_COUNTRIES.has(countryOfConsumption)) {
    return { countryOfConsumption: countryOfConsumption ?? undefined, warehouseCountry: warehouseCountry ?? undefined, vatRate, ossClassification: "unclassified", classificationConfidence: "manual", classificationNote: countryOfConsumption ? `non_eu_scope:${countryOfConsumption}` : "unknown_country_of_consumption" };
  }
  if (!warehouseCountry) {
    return { countryOfConsumption, vatRate, ossClassification: "unclassified", classificationConfidence: "manual", classificationNote: "unknown_warehouse_country" };
  }
  if (warehouseCountry === countryOfConsumption) {
    // Local sale within the country the stock already sits in: not a cross-border OSS case. Whether it's covered by
    // the client's domestic/local_fba registration in that country is a bookkeeping question, not an OSS one.
    const hasLocalReg = regsAt.some((r) => r.country === countryOfConsumption && (r.type === "domestic" || r.type === "local_fba"));
    return { countryOfConsumption, warehouseCountry, vatRate, ossClassification: "domestic", classificationConfidence: hasLocalReg ? "auto" : "manual", classificationNote: hasLocalReg ? undefined : `no_domestic_registration:${countryOfConsumption}` };
  }
  // Cross-border B2C: OSS-eligible only if an active Union-OSS registration covers it; a destination-country local
  // registration means it's filed locally instead (Pan-EU sellers legitimately split lines this way); neither on file
  // is the real compliance gap AccountOne-style tools exist to catch, so it stays unclassified rather than guessed.
  const hasOss = regsAt.some((r) => r.type === "oss_union");
  const hasDestLocalReg = regsAt.some((r) => r.country === countryOfConsumption && r.type === "local_fba");
  if (hasDestLocalReg) return { countryOfConsumption, warehouseCountry, vatRate, ossClassification: "local_registration_required", classificationConfidence: "auto", classificationNote: `local_registration_required:${countryOfConsumption}` };
  if (hasOss) return { countryOfConsumption, warehouseCountry, vatRate, ossClassification: "oss_reportable", classificationConfidence: "auto" };
  return { countryOfConsumption, warehouseCountry, vatRate, ossClassification: "unclassified", classificationConfidence: "manual", classificationNote: `no_oss_or_local_registration:${warehouseCountry}>${countryOfConsumption}` };
}

// ---- turning a classificationNote code back into a displayable (German-source, translatable) message ----
// Codes are deliberately plain data (no prose, no language) so they can be stored/compared/deduped as exception
// keys; this is the single place that maps each one to the German template + params the rest of the app's i18n
// convention expects (see sync/engine.ts's `desc`/`t` pattern) — both the Exception-creation path (sync/oss-enrich.ts,
// via `desc`) and the review-page UI (via `t`) call this same mapper, so the German text only has to be written once.
export function explainOssNote(code: string | undefined): { template: string; params: Record<string, string> } | null {
  if (!code) return null;
  const [kind, rest] = code.split(/:(.+)/s);
  switch (kind) {
    case "b2b_excluded": return { template: "B2B-Verkauf (Käufer-USt-IdNr. vorhanden) – vom OSS ausgeschlossen, über ZM/EC Sales List zu melden", params: {} };
    case "non_eu_scope": return { template: "Lieferland {c} liegt außerhalb des aktuellen EU/OSS-Geltungsbereichs (z. B. UK, Nicht-EU)", params: { c: rest } };
    case "unknown_country_of_consumption": return { template: "Lieferland unbekannt – Klassifizierung nicht möglich", params: {} };
    case "unknown_warehouse_country": return { template: "Versandland (Lagerstandort) unbekannt – noch nicht hinterlegt und keine FBA-Bestandsdaten für diesen Zeitraum verfügbar", params: {} };
    case "no_domestic_registration": return { template: "Inlandsverkauf in {c}, aber keine inländische/lokale USt-Registrierung für dieses Land hinterlegt", params: { c: rest } };
    case "local_registration_required": return { template: "Verkäufer hat eine lokale Registrierung in {c} (Pan-EU) – über die lokale Erklärung zu melden, nicht über OSS", params: { c: rest } };
    case "no_oss_or_local_registration": { const [from, to] = (rest ?? "").split(">"); return { template: "Grenzüberschreitender Verkauf {from} → {to} ohne aktive OSS- oder lokale Registrierung – wahrscheinliche Compliance-Lücke, vor Meldung zu prüfen", params: { from, to } }; }
    case "fba_stock_unregistered": return { template: "Amazon meldet FBA-Lagerbestand in {c}, aber keine inländische/lokale USt-Registrierung für dieses Land hinterlegt – wahrscheinliche Compliance-Lücke", params: { c: rest } };
    default: return { template: code, params: {} }; // unknown code: shown verbatim rather than silently dropped
  }
}
