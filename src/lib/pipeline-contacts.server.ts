// Ported from processor.py's lookup_contact: DB-only fuzzy vendor matching,
// no auto-creation. VAT ID → IBAN → normalised-name Levenshtein.

const LEGAL_SUFFIXES =
  /\b(?:GmbH(?:\s*&\s*Co\.?\s*KG)?|UG|AG|KG|OHG|GbR|e\.?\s*K\.?|Einzelunternehmen|Ltd\.?|S\.A\.|B\.V\.)/gi;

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

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a) return b.length;
  if (!b) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      curr.push(
        Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)),
      );
    }
    prev = curr;
  }
  return prev[prev.length - 1]!;
}

export type ContactCandidate = {
  id: string;
  name: string | null;
  vat_id: string | null;
  iban: string | null;
  role_vendor: boolean | null;
};

export type ContactLookupDebug = {
  contactId: string | null;
  /** Which rung of the ladder matched — null when nothing did. */
  method: "vat_id" | "iban" | "fuzzy_name" | null;
  /** Normalised inputs actually compared (after self-exclusion), for the debug log. */
  normalizedVat: string;
  normalizedIban: string;
  normalizedName: string;
  /** True when the extracted VAT/IBAN was discarded because it matched the client's own. */
  vatWasOwn: boolean;
  ibanWasOwn: boolean;
  /** Best fuzzy-name score seen (threshold 60) and which contact scored it. */
  bestNameScore: number;
  bestNameContactId: string | null;
  candidateCount: number;
};

/** Priority: VAT ID exact → IBAN exact → fuzzy name (score ≥ 60). Never
 * auto-creates — mirrors the Python pipeline's "skip, retry next run"
 * behaviour. Returns the full trace of the decision so the pipeline's
 * debug log can show exactly why a vendor did or didn't match. */
export function lookupContactDebug(
  inv: { vendorName: string | null; iban: string | null; vatId: string | null },
  contacts: ContactCandidate[],
  ownVat: string,
  ownIbans: Set<string>,
): ContactLookupDebug {
  let invVat = normVat(inv.vatId);
  let invIban = (inv.iban ?? "").replace(/\s/g, "").toUpperCase();
  const invName = normName(inv.vendorName);

  const vatWasOwn = Boolean(invVat && invVat === normVat(ownVat));
  if (vatWasOwn) invVat = "";
  const ibanWasOwn = Boolean(invIban && ownIbans.has(invIban));
  if (ibanWasOwn) invIban = "";

  const base = {
    normalizedVat: invVat,
    normalizedIban: invIban,
    normalizedName: invName,
    vatWasOwn,
    ibanWasOwn,
    candidateCount: contacts.length,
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
  let bestId: string | null = null;
  let bestScore = 0;
  if (invName) {
    for (const c of contacts) {
      if (!c.role_vendor) continue;
      const n = normName(c.name);
      if (!n) continue;
      const dist = editDistance(invName, n);
      let score: number;
      if (dist === 0) score = 80;
      else if (dist <= 2) score = 60;
      else if (dist <= 5 && invName.length > 8) {
        const invTok = new Set(invName.split(" "));
        const cTok = new Set(n.split(" "));
        const common = [...invTok].filter((t) => cTok.has(t));
        score = common.length >= 2 && common.length / Math.max(invTok.size, 1) >= 0.6 ? 40 : 0;
      } else score = 0;
      if (score > bestScore) {
        bestScore = score;
        bestId = c.id;
      }
    }
    if (bestId && bestScore >= 60) {
      return {
        ...base,
        contactId: bestId,
        method: "fuzzy_name",
        bestNameScore: bestScore,
        bestNameContactId: bestId,
      };
    }
  }
  return {
    ...base,
    contactId: null,
    method: null,
    bestNameScore: bestScore,
    bestNameContactId: bestId,
  };
}

/** Backwards-compatible wrapper — just the matched id (or null). */
export function lookupContact(
  inv: { vendorName: string | null; iban: string | null; vatId: string | null },
  contacts: ContactCandidate[],
  ownVat: string,
  ownIbans: Set<string>,
): string | null {
  return lookupContactDebug(inv, contacts, ownVat, ownIbans).contactId;
}
