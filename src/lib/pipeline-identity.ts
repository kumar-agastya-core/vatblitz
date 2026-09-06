// Pure identity-learning helpers for Stage 3 (§3 "Identify vendor"):
// bigram similarity (a Dice-coefficient stand-in for pg_trgm's
// similarity(), numerically equivalent for this purpose and testable
// without a live Postgres connection), self-exclusion, the new-vendor
// minimum-data gate, the dedupe key, and the enrichment diff.
import { steuernummerFormatValid, vatIdFormatValid } from "./pipeline-validators";
import { normName, normVat } from "./pipeline-contacts.server";

/** Dice coefficient over character bigrams — the same shape of signal as
 * Postgres pg_trgm's similarity(): 1.0 for identical strings, ~0 for
 * unrelated ones, robust to small typos/transpositions. Used for the
 * "borderline" band (0.70–0.92) that triggers one cheap disambiguation
 * call instead of either auto-matching or auto-rejecting. */
export function bigramSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigrams = (s: string): Map<string, number> => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const bg = s.slice(i, i + 2);
      m.set(bg, (m.get(bg) ?? 0) + 1);
    }
    return m;
  };
  const ba = bigrams(a);
  const bb = bigrams(b);
  let overlap = 0;
  for (const [bg, count] of ba) {
    const other = bb.get(bg);
    if (other) overlap += Math.min(count, other);
  }
  const total =
    [...ba.values()].reduce((s, n) => s + n, 0) + [...bb.values()].reduce((s, n) => s + n, 0);
  return total === 0 ? 0 : (2 * overlap) / total;
}

export type SelfMatchCheck = {
  isSelfMatch: boolean;
  reason: string | null;
};

/** §3 rule 5, extended to names: if the extracted vendor's VAT ID, IBAN, OR
 * normalised legal name matches the client's own, the model most likely
 * read the recipient block instead of the issuer. */
export function checkSelfExclusion(opts: {
  extractedVat: string | null;
  extractedIban: string | null;
  extractedName: string | null;
  ownVat: string;
  ownIbans: Set<string>;
  ownNameNorm: string | null;
}): SelfMatchCheck {
  const vat = normVat(opts.extractedVat);
  if (vat && vat === normVat(opts.ownVat)) {
    return { isSelfMatch: true, reason: "extracted VAT ID matches the client's own VAT ID" };
  }
  const iban = (opts.extractedIban ?? "").replace(/\s/g, "").toUpperCase();
  if (iban && opts.ownIbans.has(iban)) {
    return { isSelfMatch: true, reason: "extracted IBAN matches one of the client's own IBANs" };
  }
  const name = normName(opts.extractedName);
  if (name && opts.ownNameNorm && name === opts.ownNameNorm) {
    return { isSelfMatch: true, reason: "extracted vendor name matches the client's own name" };
  }
  return { isSelfMatch: false, reason: null };
}

export type NewVendorProfile = {
  legalName: string | null;
  vatId: string | null;
  taxNumber: string | null;
  ownName: string;
  kleinunternehmer: boolean;
};

/** §3 "New vendor path" step 1 — the minimum-data gate. Below this bar the
 * voucher is blocked with nothing proposed, rather than creating a vendor
 * from too little evidence. */
export function minimumDataGate(profile: NewVendorProfile): { ok: boolean; reason: string } {
  const name = (profile.legalName ?? "").trim();
  if (name.length < 3) return { ok: false, reason: "Firmenname zu kurz oder fehlt" };
  if (normName(name) === normName(profile.ownName)) {
    return { ok: false, reason: "Name entspricht dem eigenen Mandanten-Namen" };
  }
  const vatOk = vatIdFormatValid(profile.vatId);
  const taxOk = steuernummerFormatValid(profile.taxNumber);
  if (!vatOk && !taxOk) {
    return {
      ok: false,
      reason: "Weder eine gültige USt-IdNr. noch eine plausible Steuernummer gefunden",
    };
  }
  if (profile.kleinunternehmer && !profile.taxNumber) {
    return { ok: false, reason: "Kleinunternehmer-Hinweis ohne Steuernummer" };
  }
  return { ok: true, reason: "" };
}

/** Dedupe key for contact_creation_requests: VAT → IBAN → normalised name,
 * first available. Ten invoices from the same unknown vendor collapse into
 * one pending request instead of ten. */
export function computeDedupeKey(profile: {
  vatId?: string | null;
  iban?: string | null;
  name: string;
}): string {
  const vat = normVat(profile.vatId);
  if (vat) return `vat:${vat}`;
  const iban = (profile.iban ?? "").replace(/\s/g, "").toUpperCase();
  if (iban) return `iban:${iban}`;
  return `name:${normName(profile.name)}`;
}

export type EnrichmentField =
  "vatId" | "iban" | "taxNumber" | "street" | "zip" | "city" | "email" | "phone";

export type EnrichmentDiffEntry = {
  field: EnrichmentField;
  local: string | null;
  proposed: string;
  kind: "fill" | "conflict";
};

/** §4.2 loop 1 — compares every extracted contact field to the local
 * record. `null` locally + a value extracted → fill. Both present but
 * different (after normalisation) → conflict. Fields that already match
 * are omitted entirely — nothing to enrich. */
export function computeEnrichmentDiff(
  local: Partial<Record<EnrichmentField, string | null>>,
  extracted: Partial<Record<EnrichmentField, string | null>>,
): EnrichmentDiffEntry[] {
  const fields: EnrichmentField[] = [
    "vatId",
    "iban",
    "taxNumber",
    "street",
    "zip",
    "city",
    "email",
    "phone",
  ];
  const diffs: EnrichmentDiffEntry[] = [];
  for (const field of fields) {
    const proposed = (extracted[field] ?? "").trim();
    if (!proposed) continue;
    const localValue = (local[field] ?? "").trim() || null;
    if (!localValue) {
      diffs.push({ field, local: null, proposed, kind: "fill" });
    } else if (localValue.toLowerCase() !== proposed.toLowerCase()) {
      diffs.push({ field, local: localValue, proposed, kind: "conflict" });
    }
  }
  return diffs;
}

/** Stable hash of a diff's proposed values (order-independent) — used as
 * `values_hash` so "the IBAN is X" proposed three times becomes one
 * suggestion with evidence_count=3, not three duplicate cards. */
export function hashEnrichmentValues(diffs: EnrichmentDiffEntry[]): string {
  const sorted = [...diffs].sort((a, b) => a.field.localeCompare(b.field));
  const s = sorted.map((d) => `${d.field}=${d.proposed.toLowerCase()}`).join("|");
  // FNV-1a — fast, deterministic, no crypto import needed for a cache key.
  let hash = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}
