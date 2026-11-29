import { getLang } from "./i18n";

const de = {
  role: { admin: "Admin", bookkeeper: "Buchhalter", reviewer: "Prüfer", read_only: "Nur Lesen" },
  legalForm: { einzelunternehmen: "Einzelunternehmen", freiberufler: "Freiberufler", gbr: "GbR", ohg: "OHG", kg: "KG", gmbh: "GmbH", ug: "UG" },
  clientStatus: { onboarding: "Onboarding", active: "Aktiv", inactive: "Inaktiv", needs_attention: "Prüfung nötig" },
  accounting: { eur: "EÜR", bilanzierung: "Bilanzierung" },
  vatFreq: { monthly: "Monatlich", quarterly: "Vierteljährlich", annual: "Jährlich" },
  deadline: { ust_voranmeldung: "USt-Voranmeldung", gewerbesteuer_vorauszahlung: "Gewerbesteuer-Vorauszahlung", annual_filing: "Jahreserklärung", loan_payment: "Darlehensrate", period_close: "Periodenabschluss" },
  deadlineStatus: { upcoming: "Anstehend", overdue: "Überfällig", done: "Erledigt" },
  exception: { unclassified_invoice: "Nicht klassifizierte Rechnung", unmatched_bank_txn: "Nicht zugeordnete Bankbuchung", low_confidence_classification: "Unsichere Klassifizierung", data_completeness: "Datenvollständigkeit", anomaly: "Auffälligkeit", vat_registration_gap: "USt-Registrierungslücke" },
  severity: { low: "Niedrig", medium: "Mittel", high: "Hoch" },
  tag: { fixed: "Fix", variable: "Variabel", semi_variable: "Semi-variabel", one_off: "Einmalig", owner_related: "Inhaberbezogen", vat_passthrough: "Durchlaufende USt" },
  conn: { connected: "Verbunden", error: "Fehler", needs_reauth: "Neu anmelden", not_connected: "Nicht verbunden" },
  source: { lexoffice: "lexoffice", lexware_desktop: "Lexware Desktop" },
  pluginCat: { ecommerce: "E-Commerce", pos: "Kasse (POS)", payments: "Zahlungen", saas_billing: "SaaS-Abrechnung", delivery: "Essenslieferung" },
  pluginStatus: { active: "Aktiv", beta: "Beta", deprecated: "Veraltet" },
  metric: { cogs_pct_revenue: "Wareneinsatz % Umsatz", personnel_pct_revenue: "Personal % Umsatz", marketing_pct_revenue: "Marketing % Umsatz", net_margin_pct: "Nettomarge %" },
  userStatus: { active: "Aktiv", invited: "Eingeladen", disabled: "Deaktiviert" },
  industry: { restaurant: "Restaurant", ecommerce: "E-Commerce", saas: "SaaS", services: "Dienstleistungen", freelance: "Freiberuflich" },
  capacity: { light: "Leicht", medium: "Mittel", overloaded: "Überlastet" },
  sizeBand: { "0-250k": "0–250 Tsd. €", "250k-1m": "250 Tsd. – 1 Mio. €", "1m+": "ab 1 Mio. €" },
};
const en: typeof de = {
  role: { admin: "Admin", bookkeeper: "Bookkeeper", reviewer: "Reviewer", read_only: "Read-only" },
  legalForm: { einzelunternehmen: "Sole proprietorship", freiberufler: "Freelancer", gbr: "GbR (civil-law partnership)", ohg: "OHG (general partnership)", kg: "KG (limited partnership)", gmbh: "GmbH", ug: "UG (mini-GmbH)" },
  clientStatus: { onboarding: "Onboarding", active: "Active", inactive: "Inactive", needs_attention: "Needs attention" },
  accounting: { eur: "Cash-basis (EÜR)", bilanzierung: "Double-entry (Bilanzierung)" },
  vatFreq: { monthly: "Monthly", quarterly: "Quarterly", annual: "Annual" },
  deadline: { ust_voranmeldung: "VAT pre-return (USt-Voranmeldung)", gewerbesteuer_vorauszahlung: "Trade tax prepayment", annual_filing: "Annual filing", loan_payment: "Loan payment", period_close: "Period close" },
  deadlineStatus: { upcoming: "Upcoming", overdue: "Overdue", done: "Done" },
  exception: { unclassified_invoice: "Unclassified invoice", unmatched_bank_txn: "Unmatched bank transaction", low_confidence_classification: "Low-confidence classification", data_completeness: "Data completeness", anomaly: "Anomaly", vat_registration_gap: "VAT registration gap" },
  severity: { low: "Low", medium: "Medium", high: "High" },
  tag: { fixed: "Fixed", variable: "Variable", semi_variable: "Semi-variable", one_off: "One-off", owner_related: "Owner-related", vat_passthrough: "Pass-through (VAT)" },
  conn: { connected: "Connected", error: "Error", needs_reauth: "Needs re-auth", not_connected: "Not connected" },
  source: { lexoffice: "lexoffice", lexware_desktop: "Lexware Desktop" },
  pluginCat: { ecommerce: "E-commerce", pos: "POS", payments: "Payments", saas_billing: "SaaS billing", delivery: "Food delivery" },
  pluginStatus: { active: "Active", beta: "Beta", deprecated: "Deprecated" },
  metric: { cogs_pct_revenue: "COGS % of revenue", personnel_pct_revenue: "Personnel % of revenue", marketing_pct_revenue: "Marketing % of revenue", net_margin_pct: "Net margin %" },
  userStatus: { active: "Active", invited: "Invited", disabled: "Disabled" },
  industry: { restaurant: "Restaurant", ecommerce: "E-commerce", saas: "SaaS", services: "Services", freelance: "Freelance" },
  capacity: { light: "Light", medium: "Medium", overloaded: "Overloaded" },
  sizeBand: { "0-250k": "€0–250k", "250k-1m": "€250k–1m", "1m+": "€1m+" },
};
const LABELS = { de, en };
type Labels = typeof de;
/** Reads the current UI language at access time, so `L.role[x]` is always translated. */
export const L = new Proxy({} as Labels, { get: (_, k: string) => (LABELS[getLang()] as any)[k] });
export const ageBuckets = [["0-3", 0, 3], ["4-7", 4, 7], ["8-30", 8, 30], ["30+", 31, 99999]] as const;
