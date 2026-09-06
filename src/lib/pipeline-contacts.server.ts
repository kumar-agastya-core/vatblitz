// Ported from processor.py's lookup_contact, then extended to the full
// ladder in VatBlitz_Target_Solution.md §3 "The matching ladder": VAT ID →
// IBAN → tax number → learned alias → bigram-similarity name match →
// borderline (needs one cheap disambiguation call) → new vendor.

import { bigramSimilarity } from "./pipeline-identity";

// A trailing boundary matters as much as the leading one: without it, "AG"
// matches inside ordinary words like "Agastya" (a real bug found via
// testing — stripped "Agastya GmbH" down to "astya"), and "KG"/"UG" have
// the same word-internal-substring risk. A plain trailing \b doesn't work
// here though: several suffixes end in a mandatory period ("S.A.", "B.V."),
// and \b never matches between two non-word characters (period, then a
// following space) — that regressed those two right back to unstripped.
// A negative lookahead for "not immediately followed by another letter"
// gets both cases right regardless of trailing punctuation.
const LEGAL_SUFFIXES =
  /\b(?:GmbH(?:\s*&\s*Co\.?\s*KG)?|UG|AG|KG|OHG|GbR|e\.?\s*K\.?|Einzelunternehmen|Ltd\.?|S\.A\.|B\.V\.)(?![A-Za-z])/gi;

export function normName(s: string | null | undefined): string {
  if (!s) return "";
  let out = s.toLowerCase().trim();
  out = out.replace(LEGAL_SUFFIXES, "");
  out = out.replace(/[^\w\s]/g, " ");
  return out.replace(/\s+/g, " ").trim();
}

export function normVat(s: string | null | undefined): string {
  return s ? s.replace(/\s/g, "").toUpperCase() : "";
}

function normTaxNumber(s: string | null | undefined): string {
  return s ? s.replace(/[^\d]/g, "") : "";
}

export type ContactCandidate = {
  id: string;
  name: string | null;
  vat_id: string | null;
  iban: string | null;
  tax_number?: string | null;
  country_code?: string | null;
  role_vendor: boolean | null;
};

export type ContactAliasCandidate = { contactId: string; aliasNorm: string };

// Same thresholds as the target-solution doc's matching ladder (§3 step 5/6).
const CONFIDENT_MATCH_THRESHOLD = 0.92;
const BORDERLINE_MIN_THRESHOLD = 0.7;

export type ContactLookupDebug = {
  contactId: string | null;
  /** Which rung of the ladder matched — null when nothing did (confidently). */
  method: "vat_id" | "iban" | "tax_number" | "alias" | "fuzzy_name" | null;
  normalizedVat: string;
  normalizedIban: string;
  normalizedTaxNumber: string;
  normalizedName: string;
  /** True when the extracted VAT/IBAN/name was discarded because it matched the client's own. */
  vatWasOwn: boolean;
  ibanWasOwn: boolean;
  nameWasOwn: boolean;
  bestNameScore: number;
  bestNameContactId: string | null;
  candidateCount: number;
  /** A candidate that scored in the borderline band (0.70–0.92), or a
   * ≥0.92 name match whose country differs from the invoice's — needs one
   * cheap "same entity?" call before it can be trusted (§3 step 6). Null
   * when nothing was borderline (either a confident match already
   * happened, or nothing scored high enough to be worth asking about). */
  borderline: { contactId: string; name: string; score: number } | null;
};

/** Priority: VAT ID → IBAN → tax number → learned alias → bigram-similarity
 * name (≥0.92 + same country). Never auto-creates — mirrors the Python
 * pipeline's "skip, retry next run" behaviour. Returns the full trace of
 * the decision so the pipeline's debug log can show exactly why a vendor
 * did or didn't match, and the borderline candidate (if any) so the
 * orchestrator can decide whether to spend one disambiguation call. */
export function lookupContactDebug(
  inv: {
    vendorName: string | null;
    iban: string | null;
    vatId: string | null;
    taxNumber?: string | null;
    country?: string | null;
  },
  contacts: ContactCandidate[],
  aliases: ContactAliasCandidate[],
  ownVat: string,
  ownIbans: Set<string>,
  ownNameNorm: string | null,
): ContactLookupDebug {
  let invVat = normVat(inv.vatId);
  let invIban = (inv.iban ?? "").replace(/\s/g, "").toUpperCase();
  let invName = normName(inv.vendorName);
  const invTaxNumber = normTaxNumber(inv.taxNumber);

  const vatWasOwn = Boolean(invVat && invVat === normVat(ownVat));
  if (vatWasOwn) invVat = "";
  const ibanWasOwn = Boolean(invIban && ownIbans.has(invIban));
  if (ibanWasOwn) invIban = "";
  const nameWasOwn = Boolean(invName && ownNameNorm && invName === ownNameNorm);
  if (nameWasOwn) invName = "";

  const base = {
    normalizedVat: invVat,
    normalizedIban: invIban,
    normalizedTaxNumber: invTaxNumber,
    normalizedName: invName,
    vatWasOwn,
    ibanWasOwn,
    nameWasOwn,
    candidateCount: contacts.length,
    borderline: null,
  };

  if (invVat) {
    const hit = contacts.find((c) => normVat(c.vat_id) === invVat);
    if (hit) {
      return {
        ...base,
        contactId: hit.id,
        method: "vat_id",
        bestNameScore: 0,
        bestNameContactId: null,
      };
    }
  }
  if (invIban) {
    const hit = contacts.find((c) => (c.iban ?? "").replace(/\s/g, "").toUpperCase() === invIban);
    if (hit) {
      return {
        ...base,
        contactId: hit.id,
        method: "iban",
        bestNameScore: 0,
        bestNameContactId: null,
      };
    }
  }
  if (invTaxNumber) {
    const hit = contacts.find((c) => normTaxNumber(c.tax_number) === invTaxNumber);
    if (hit) {
      return {
        ...base,
        contactId: hit.id,
        method: "tax_number",
        bestNameScore: 0,
        bestNameContactId: null,
      };
    }
  }
  if (invName) {
    const aliasHit = aliases.find((a) => a.aliasNorm === invName);
    if (aliasHit) {
      const stillExists = contacts.find((c) => c.id === aliasHit.contactId);
      if (stillExists) {
        return {
          ...base,
          contactId: aliasHit.contactId,
          method: "alias",
          bestNameScore: 100,
          bestNameContactId: aliasHit.contactId,
        };
      }
    }
  }

  let bestId: string | null = null;
  let bestScore = 0;
  let bestSameCountry = false;
  if (invName) {
    const invCountry = (inv.country ?? "").trim().toUpperCase() || null;
    for (const c of contacts) {
      if (!c.role_vendor) continue;
      const n = normName(c.name);
      if (!n) continue;
      const score = bigramSimilarity(invName, n);
      if (score > bestScore) {
        bestScore = score;
        bestId = c.id;
        const cCountry = (c.country_code ?? "").trim().toUpperCase() || null;
        bestSameCountry = !invCountry || !cCountry || invCountry === cCountry;
      }
    }
  }

  if (bestId && bestScore >= CONFIDENT_MATCH_THRESHOLD && bestSameCountry) {
    return {
      ...base,
      contactId: bestId,
      method: "fuzzy_name",
      bestNameScore: bestScore,
      bestNameContactId: bestId,
    };
  }

  const contactName = bestId ? (contacts.find((c) => c.id === bestId)?.name ?? "") : "";
  const isBorderline =
    bestId != null &&
    ((bestScore >= BORDERLINE_MIN_THRESHOLD && bestScore < CONFIDENT_MATCH_THRESHOLD) ||
      (bestScore >= CONFIDENT_MATCH_THRESHOLD && !bestSameCountry));

  return {
    ...base,
    contactId: null,
    method: null,
    bestNameScore: bestScore,
    bestNameContactId: bestId,
    borderline: isBorderline ? { contactId: bestId!, name: contactName, score: bestScore } : null,
  };
}

/** Backwards-compatible wrapper — just the matched id (or null), no
 * aliases/tax-number/borderline handling. Kept for call sites that only
 * need the simple answer. */
export function lookupContact(
  inv: { vendorName: string | null; iban: string | null; vatId: string | null },
  contacts: ContactCandidate[],
  ownVat: string,
  ownIbans: Set<string>,
): string | null {
  return lookupContactDebug(inv, contacts, [], ownVat, ownIbans, null).contactId;
}
