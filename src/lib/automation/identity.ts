// Vendor identity helpers for the approvals queue. Logic ported 1:1 from Admin Hub (pipeline-contacts / pipeline-identity / pipeline-validators):
// name normalisation, bigram similarity, matching ladder, new-vendor minimum-data gate, dedupe key, enrichment diff + hash.

const VAT_FORMATS: Record<string, RegExp> = {
  AT: /^ATU\d{8}$/, BE: /^BE[01]\d{9}$/, BG: /^BG\d{9,10}$/, CY: /^CY\d{8}[A-Z]$/, CZ: /^CZ\d{8,10}$/, DE: /^DE\d{9}$/, EU: /^EU\d{9}$/, DK: /^DK\d{8}$/, EE: /^EE\d{9}$/,
  ES: /^ES[A-Z0-9]\d{7}[A-Z0-9]$/, FI: /^FI\d{8}$/, FR: /^FR[A-Z0-9]{2}\d{9}$/, GB: /^GB(\d{9}|\d{12}|(GD|HA)\d{3})$/, GR: /^EL\d{9}$/, HR: /^HR\d{11}$/, HU: /^HU\d{8}$/,
  IE: /^IE\d{7}[A-Z]{1,2}$|^IE\d[A-Z]\d{5}[A-Z]$/, IT: /^IT\d{11}$/, LT: /^LT(\d{9}|\d{12})$/, LU: /^LU\d{8}$/, LV: /^LV\d{11}$/, MT: /^MT\d{8}$/, NL: /^NL\d{9}B\d{2}$/,
  PL: /^PL\d{10}$/, PT: /^PT\d{9}$/, RO: /^RO\d{2,10}$/, SE: /^SE\d{12}$/, SI: /^SI\d{8}$/, SK: /^SK\d{10}$/,
};
export const normVat = (s?: string | null) => (s ? s.replace(/\s/g, "").toUpperCase() : "");
export const normIban = (s?: string | null) => (s ? s.replace(/\s/g, "").toUpperCase() : "");
const normTax = (s?: string | null) => (s ? s.replace(/[^\d]/g, "") : "");
export function vatIdFormatValid(raw?: string | null) { const v = normVat(raw); const p = VAT_FORMATS[v.slice(0, 2)]; return !!v && !!p && p.test(v); }
export function steuernummerFormatValid(raw?: string | null) { const d = normTax(raw); return d.length >= 10 && d.length <= 13; }

// Trailing "not followed by a letter" lookahead (not \b): "AG" must not strip inside "Agastya", suffixes ending in "." must still strip.
const LEGAL_SUFFIXES = /\b(?:GmbH(?:\s*&\s*Co\.?\s*KG)?|UG|AG|KG|OHG|GbR|e\.?\s*K\.?|Einzelunternehmen|Ltd\.?|S\.A\.|B\.V\.)(?![A-Za-z])/gi;
export function normName(s?: string | null): string {
  if (!s) return "";
  return s.toLowerCase().trim().replace(LEGAL_SUFFIXES, "").replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();
}

/** Dice coefficient over character bigrams (stand-in for pg_trgm similarity). */
export function bigramSimilarity(a: string, b: string): number {
  if (a === b) return 1; if (a.length < 2 || b.length < 2) return 0;
  const bg = (s: string) => { const m = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) ?? 0) + 1); } return m; };
  const ba = bg(a), bb = bg(b); let overlap = 0;
  for (const [k, n] of ba) { const o = bb.get(k); if (o) overlap += Math.min(n, o); }
  const total = [...ba.values()].reduce((x, y) => x + y, 0) + [...bb.values()].reduce((x, y) => x + y, 0);
  return total === 0 ? 0 : (2 * overlap) / total;
}

export interface ContactCandidate { id: string; name: string; vatId: string | null; iban: string | null; taxNumber: string | null; countryCode: string | null; email?: string | null; phone?: string | null; street?: string | null; zip?: string | null; city?: string | null; vendor: boolean }
export interface Extracted { vendorName: string | null; vatId: string | null; iban: string | null; taxNumber: string | null; street: string | null; zip: string | null; city: string | null; country: string | null; email: string | null; phone: string | null; kleinunternehmer: boolean }
export interface Own { vat: string; ibans: Set<string>; nameNorm: string }
const CONFIDENT = 0.92, BORDERLINE = 0.7;

export interface MatchResult { contactId: string | null; method: "vat_id" | "iban" | "tax_number" | "alias" | "fuzzy_name" | null; score: number; borderline: { contactId: string; name: string; score: number } | null; selfMatch: string | null }

/** Ladder: VAT ID -> IBAN -> tax number -> learned alias -> name similarity >= 0.92 (same country). Anything of the client's own is discarded first (model read the recipient block). */
export function matchContact(inv: Extracted, contacts: ContactCandidate[], aliases: { contactId: string; aliasNorm: string }[], own: Own): MatchResult {
  let vat = normVat(inv.vatId), iban = normIban(inv.iban), name = normName(inv.vendorName); const tax = normTax(inv.taxNumber);
  let selfMatch: string | null = null;
  if (vat && vat === normVat(own.vat)) { selfMatch = "VAT ID matches the client's own"; vat = ""; }
  if (iban && own.ibans.has(iban)) { selfMatch = selfMatch ?? "IBAN matches the client's own"; iban = ""; }
  if (name && own.nameNorm && name === own.nameNorm) { selfMatch = selfMatch ?? "name matches the client's own"; name = ""; }
  const hit = (m: MatchResult["method"], c?: ContactCandidate): MatchResult | null => (c ? { contactId: c.id, method: m, score: 1, borderline: null, selfMatch } : null);
  if (vat) { const r = hit("vat_id", contacts.find((c) => normVat(c.vatId) === vat)); if (r) return r; }
  if (iban) { const r = hit("iban", contacts.find((c) => normIban(c.iban) === iban)); if (r) return r; }
  if (tax) { const r = hit("tax_number", contacts.find((c) => normTax(c.taxNumber) === tax)); if (r) return r; }
  if (name) { const a = aliases.find((x) => x.aliasNorm === name); const c = a && contacts.find((x) => x.id === a.contactId); if (c) return { contactId: c.id, method: "alias", score: 1, borderline: null, selfMatch }; }
  let best: ContactCandidate | null = null, bestScore = 0, sameCountry = false;
  if (name) {
    const ic = (inv.country ?? "").trim().toUpperCase() || null;
    for (const c of contacts) {
      if (!c.vendor) continue; const n = normName(c.name); if (!n) continue;
      const sc = bigramSimilarity(name, n);
      if (sc > bestScore) { bestScore = sc; best = c; const cc = (c.countryCode ?? "").trim().toUpperCase() || null; sameCountry = !ic || !cc || ic === cc; }
    }
  }
  if (best && bestScore >= CONFIDENT && sameCountry) return { contactId: best.id, method: "fuzzy_name", score: bestScore, borderline: null, selfMatch };
  const borderline = best && ((bestScore >= BORDERLINE && bestScore < CONFIDENT) || (bestScore >= CONFIDENT && !sameCountry)) ? { contactId: best.id, name: best.name, score: bestScore } : null;
  return { contactId: null, method: null, score: bestScore, borderline, selfMatch };
}

/** Minimum-data gate for proposing a new vendor: below this bar nothing is proposed (the voucher stays a plain manual-review item). */
export function minimumDataGate(p: { legalName: string | null; vatId: string | null; taxNumber: string | null; ownName: string; kleinunternehmer: boolean }): { ok: boolean; reason: string } {
  const name = (p.legalName ?? "").trim();
  if (name.length < 3) return { ok: false, reason: "Firmenname zu kurz oder fehlt" };
  if (normName(name) === normName(p.ownName)) return { ok: false, reason: "Name entspricht dem eigenen Mandanten-Namen" };
  if (!vatIdFormatValid(p.vatId) && !steuernummerFormatValid(p.taxNumber)) return { ok: false, reason: "Weder eine gültige USt-IdNr. noch eine plausible Steuernummer gefunden" };
  if (p.kleinunternehmer && !p.taxNumber) return { ok: false, reason: "Kleinunternehmer-Hinweis ohne Steuernummer" };
  return { ok: true, reason: "" };
}

/** Dedupe key: VAT -> IBAN -> normalised name. Ten invoices from one unknown vendor collapse into one request. */
export function dedupeKey(p: { vatId?: string | null; iban?: string | null; name: string }) {
  const v = normVat(p.vatId); if (v) return `vat:${v}`; const i = normIban(p.iban); if (i) return `iban:${i}`; return `name:${normName(p.name)}`;
}

export const ENRICH_FIELDS = ["vatId", "iban", "taxNumber", "street", "zip", "city", "email", "phone"] as const;
export type EnrichField = (typeof ENRICH_FIELDS)[number];
export interface DiffEntry { field: EnrichField; local: string | null; proposed: string; kind: "fill" | "conflict" }
/** Empty locally + value extracted -> fill. Both present but different -> conflict. Equal fields are omitted. */
export function enrichmentDiff(local: Partial<Record<EnrichField, string | null>>, extracted: Partial<Record<EnrichField, string | null>>): DiffEntry[] {
  const out: DiffEntry[] = [];
  for (const f of ENRICH_FIELDS) {
    const proposed = (extracted[f] ?? "").trim(); if (!proposed) continue;
    const loc = (local[f] ?? "").trim() || null; const norm = (x: string) => (f === "vatId" || f === "iban" ? x.replace(/\s/g, "") : x).toLowerCase();
    if (!loc) out.push({ field: f, local: null, proposed, kind: "fill" });
    else if (norm(loc) !== norm(proposed)) out.push({ field: f, local: loc, proposed, kind: "conflict" });
  }
  return out;
}
/** Order-independent FNV-1a hash of the proposed values: the same suggestion seen on 3 invoices = one card with evidenceCount 3. */
export function hashDiff(d: DiffEntry[]) {
  const s = [...d].sort((a, b) => a.field.localeCompare(b.field)).map((x) => `${x.field}=${x.proposed.toLowerCase()}`).join("|");
  let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16);
}
