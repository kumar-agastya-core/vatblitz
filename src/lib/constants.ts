export const APP_NAME = "LexwareAI";

export const LEGAL_FORMS = [
  "GmbH",
  "UG (haftungsbeschränkt)",
  "Einzelunternehmen",
  "GbR",
  "OHG",
  "KG",
  "AG",
  "e.K.",
] as const;

export const BUSINESS_TYPES = [
  { value: "consulting", label: "Beratung" },
  { value: "ecommerce", label: "E-Commerce" },
  { value: "gastronomy", label: "Gastronomie" },
  { value: "retail", label: "Einzelhandel" },
  { value: "crafts", label: "Handwerk" },
  { value: "agency", label: "Agentur" },
] as const;

/**
 * Business-type label. Pass the `t` function from `useT()` to get a
 * locale-aware label; without it, falls back to the German default (useful
 * outside React or before the i18n context is available).
 */
export function businessTypeLabel(
  value: string | null | undefined,
  t?: (path: string) => string,
): string {
  if (!value) return "–";
  if (t) return t(`constants.businessTypes.${value}`);
  return BUSINESS_TYPES.find((b) => b.value === value)?.label ?? value;
}

export const SCHEDULES = [
  { value: "hourly", label: "Stündlich" },
  { value: "daily", label: "Täglich" },
  { value: "manual_only", label: "Nur manuell" },
] as const;

export function scheduleLabel(
  value: string | null | undefined,
  t?: (path: string) => string,
): string {
  if (!value) return "–";
  if (t) return t(`constants.schedules.${value}`);
  return SCHEDULES.find((s) => s.value === value)?.label ?? value;
}

export const CLIENT_STATUS_LABELS: Record<string, string> = {
  active: "Aktiv",
  paused: "Pausiert",
  onboarding: "Onboarding",
};

export const RUN_STATUS_LABELS: Record<string, string> = {
  running: "Läuft",
  completed: "Abgeschlossen",
  completed_with_errors: "Abgeschlossen mit Fehlern",
  failed: "Fehlgeschlagen",
};

export const OUTCOME_LABELS: Record<string, string> = {
  booked: "Gebucht",
  skipped_pending_contact: "Wartend",
  failed_math_check: "Fehlgeschlagen",
  failed_locked: "Fehlgeschlagen",
  failed_parse_error: "Fehlgeschlagen",
  failed_other: "Fehlgeschlagen",
};

export const TIER_LABELS: Record<string, string> = {
  cache: "Cache",
  filtered: "Gefiltert",
  wide: "Erweitert",
};

// Geschätzte KI-Kosten pro Beleg je Klassifizierungs-Stufe (EUR).
export const TIER_COST_EUR: Record<string, number> = {
  cache: 0.002,
  filtered: 0.02,
  wide: 0.08,
};

export function tierCost(tier: string | null | undefined): number {
  return (tier != null && TIER_COST_EUR[tier]) || 0;
}

export const TAX_TYPE_LABELS: Record<string, string> = {
  gross: "Brutto",
  net: "Netto",
  vatfree: "USt-frei",
};

export const EXCEPTION_TYPE_LABELS: Record<string, string> = {
  missing_vat_id: "Fehlende USt-IdNr.",
  low_confidence: "Geringe Konfidenz",
  hard_failure: "Harter Fehler",
};

export const CONTACT_SOURCE_LABELS: Record<string, string> = {
  synced_from_lexware: "Synchronisiert",
  auto_created: "Automatisch erstellt",
  manual: "Manuell",
};

export const VERIFY_STATUS_LABELS: Record<string, string> = {
  ok: "OK",
  failed: "Fehlgeschlagen",
  never_tested: "Nie getestet",
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  client_created: "Mandant erstellt",
  client_updated: "Mandant aktualisiert",
  client_deleted: "Mandant gelöscht",
  client_paused: "Mandant pausiert",
  client_resumed: "Mandant fortgesetzt",
  category_profile_updated: "Kategorie-Profil aktualisiert",
  vendor_rule_created: "Regel erstellt",
  vendor_rule_updated: "Regel aktualisiert",
  vendor_rule_deleted: "Regel gelöscht",
  credential_created: "Zugangsdaten hinterlegt",
  credential_rotated: "API-Schlüssel ersetzt",
  credential_revealed: "API-Schlüssel angezeigt",
  credential_tested: "Verbindung getestet",
  exception_resolved: "Ausnahme gelöst",
  run_triggered: "Lauf gestartet",
  pipeline_triggered: "Pipeline-Lauf gestartet",
  pending_contact_resolved: "Kontakt ergänzt",
  voucher_category_changed: "Beleg-Kategorie geändert",
  voucher_rebooked: "Beleg erneut gebucht",
  categories_synced: "Kategorien synchronisiert",
  contacts_imported: "Kontakte importiert",
  template_updated: "Geschäftstyp-Vorlage aktualisiert",
  preferences_updated: "Einstellungen aktualisiert",
};

export function auditActionLabel(action: string, t?: (path: string) => string): string {
  if (t) return t(`constants.auditAction.${action}`);
  return AUDIT_ACTION_LABELS[action] ?? action;
}
