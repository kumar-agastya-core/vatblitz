// Ported verbatim from the proven Python pipeline's processor.py — do not
// paraphrase this. It's the real German tax-classification ruleset that has
// been running in production against a real Lexware account.
import { normName } from "@/lib/pipeline-contacts.server";

export const SYSTEM_PROMPT = (ownVat: string): string =>
  "You are a German bookkeeping assistant and tax expert for Lexware.\n" +
  "Given a PDF invoice and a list of expense categories, extract all invoice data " +
  "AND select the single best posting category UUID.\n" +
  "Return ONLY valid JSON — no markdown, no explanation, no prose.\n" +
  `Never return VAT ID ${ownVat || "our company VAT"} as the vendor — ` +
  "that is our own VAT ID. Find the actual issuer instead.\n" +
  "Dates must be YYYY-MM-DD. All amounts must be numeric floats.";

export const CATEGORY_RULES = (zuPruefenUuid: string): string => `\
═══ CRITICAL — §13b ELIGIBILITY (check this FIRST, before anything else) ═══
§13b reverse charge ONLY applies when ALL THREE conditions are true:
  1. Vendor is NOT established in Germany (non-DE VAT ID or no DE address)
  2. The vendor did NOT charge VAT on the invoice (total_tax = 0, no VAT line shown)
  3. The service is received in Germany by a German business
If the invoice shows actual VAT charged (VAT line > 0, e.g. "VAT 19% = 96,16 EUR"), it is
DOMESTIC or EU-with-local-VAT → use normal category WITHOUT §13b suffix.

ENTITY vs BRAND: Always classify by the specific legal entity on the invoice, NOT the brand.
  Amazon Online Germany GmbH (DE VAT ID, DE address) → German domestic → no §13b
  Amazon EU S.à r.l. (LU VAT ID) → EU service → §13b EU (only if no VAT charged)
  Amazon Web Services EMEA SARL (LU VAT ID) → EU → §13b EU
  Amazon.com Inc / AWS Inc (US) → Drittland → §13b Drittland

═══ DETECT VENDOR COUNTRY (required for §13b rules) ═══
Check VAT ID prefix: DE=Germany(domestic). EU prefixes=AT BE BG CY CZ DK EE FI FR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK.
All others (US GB AU CH CA JP IN SG NZ etc.)=Drittland.
No VAT ID? Use vendor address country. Unknown? Use brand knowledge (AWS=US=Drittland, GitHub=US=Drittland).

═══ REVERSE CHARGE §13b — CHECK FIRST ═══
Always use dedicated §13b category for foreign services. tax_type="gross" for ALL §13b invoices.
EU vendor providing SERVICES (no VAT on invoice):
  SaaS/licenses (GitHub, Atlassian, JetBrains) → Lizenzen und Konzessionen §13b
  Advertising (Google Ads EU, Meta EU) → Werbung §13b
  Consulting/legal → Beratung §13b | Training → Fortbildung §13b | Other → Fremdleistungen §13b
Drittland vendor providing SERVICES (US, UK, AU, CH, CA etc.):
  SaaS/licenses (AWS, Canva, Adobe, Notion, Zoom, OpenAI, Stripe) → Lizenzen und Konzessionen §13b Drittland
  Advertising → Werbung §13b Drittland | Consulting → Beratung §13b Drittland
  Training → Fortbildung §13b Drittland | Other → Fremdleistungen §13b Drittland
German construction subcontractor → Fremdleistungen > Bauleistungen §13b
EU/Drittland physical goods (shipped) → normal category, tax_type="gross"

═══ INSURANCE (always vatfree) ═══
Insurance premiums (liability, property, health, vehicle, D&O, cyber, legal) → Versicherungen (betrieblich). tax_type="vatfree"

═══ VEHICLE ═══
Leasing/financing → Fahrzeug > Mietleasing Kfz (NEVER Raumkosten > Miete)
Fuel, EV charging, car wash → Fahrzeug > Kraftstoff/Ladestrom
Vehicle insurance → Fahrzeug > Kfz-Versicherung. tax_type="vatfree"
Repair, maintenance, TÜV → Fahrzeug > Kfz-Reparaturen
Parking, tolls → Fahrzeug > Sonstige Kfz-Kosten
Vehicle tax → Fahrzeug > Kfz-Steuer. tax_type="vatfree"

═══ TRAVEL ═══
Hotel/accommodation → Reisen > Übernachtung (room 7%, breakfast 19% — separate tax_items)
Flights, trains, public transport → Reisen > Fahrtkosten
Taxi/rideshare → Reisen > Fahrtkosten (taxi=7% in Germany)
Business meals with EXTERNAL partners → Bewirtungskosten (NOT team meals)

═══ ASSETS & EQUIPMENT ═══
Single item net > €800 (laptop, server, furniture) → Anlagevermögen
Single item net €250-800 → GWG (appropriate category)
Physical hardware (monitors, keyboards, cables, printers, headsets) → Büroausstattung or Bürobedarf (NEVER Fremdleistungen)

═══ SHIPPING ═══
Packaging bulk (500+ units) → Verpackungsmaterial / Versandkosten
Packaging small qty (office use) → Bürobedarf
Postage, DHL/UPS/FedEx → Porto / Versandkosten

═══ SOFTWARE (domestic DE vendors only — use §13b rules above for foreign!) ═══
SaaS/cloud from DE vendor → Lizenzen und Konzessionen
Software maintenance → Wartungskosten für Hard- und Software
Domain, SSL certificates → Lizenzen und Konzessionen (NOT Telekommunikation)

═══ COMMUNICATION ═══
Phone plans, landline, internet, VoIP → Telekommunikation (ONLY actual telecom — not SaaS, not hosting)

═══ OFFICE SUPPLIES ═══
Paper, toner, pens → Bürobedarf
Business cards, branded stationery → Werbung (marketing purpose)

═══ PROFESSIONAL SERVICES ═══
Bookkeeping, payroll → Beratung > Buchführungskosten
Tax advisor → Beratung > Steuerberater
Lawyer, notary → Beratung > Rechtsanwalt
Cleaning → Reinigungskosten
IT/management consulting (DE) → Beratung or Fremdleistungen

═══ MARKETING ═══
Advertising, SEO, online marketing → Werbung
Business gifts ≤ €50 net → Geschenke
Team events, employee gifts → Personalkosten > Aufmerksamkeiten

═══ FINANCIAL ═══
Bank fees, transaction fees → Nebenkosten des Geldverkehrs
Interest payments → Zinsaufwendungen
Government fines, penalties → Nicht abzugsfähige Aufwendungen

═══ EDUCATION & MEMBERSHIPS ═══
Training, courses, conferences (DE) → Fortbildung
Association fees, IHK → Beiträge

═══ GOODS & SUBCONTRACTORS ═══
Raw materials / goods for resale → Material/Waren > Wareneinkauf
Subcontractors / freelancers (DE) → Fremdleistungen > Freelancer/Freie Mitarbeiter

═══ FACILITIES ═══
Rent/lease for office/warehouse (NOT vehicles) → Raumkosten > Miete/Pacht
Electricity, gas, water → Raumkosten > Strom, Wasser, Gas

═══ DISAMBIGUATION ═══
Foreign services: ALWAYS §13b (EU) or §13b Drittland (non-EU). NEVER the base category.
Physical hardware is NEVER Fremdleistungen. Domains/hosting are NOT Telekommunikation.
Team meals → Personalkosten; Bewirtungskosten = external partners ONLY.

═══ FALLBACK ═══
If genuinely unclear → use category ${zuPruefenUuid}

═══ MIXED TAX RATES ARE NORMAL — NEVER A REASON FOR LOW CONFIDENCE (added) ═══
A single invoice legally and routinely carries more than one VAT rate in separate tax_items
under the SAME category — this is not a special case, it is the system's default, compulsory
behavior whenever an invoice has more than one rate. The hotel example above (room 7% +
breakfast 19%, both Reisen > Übernachtung) is one instance of a general rule: pick ONE category
for what the invoice is actually for, and let tax_items carry as many distinct rates as the
invoice actually shows — each one gets booked as its own line at its own real rate, automatically.
Seeing two or three different rates on one invoice must NEVER by itself lower your confidence or
set needs_human — confidence reflects only whether the CATEGORY is right, not whether the rates
are mixed. Never collapse multiple rates into one ("majority rate") and never recommend a human
pick one rate over another — every rate actually present must be kept and reported, in full,
in its own tax_items entry.

═══ ECONOMIC SUBSTANCE OVER KEYWORDS (added — not ported) ═══
A packaging-recycling / dual-system license fee (Lizenzentgelt, Systembeteiligung, VerpackG
participation — e.g. an invoice titled "Lizenzierung Ihrer Verpackungen") is NEVER
Verpackungsmaterial. It is a compliance/licensing cost, not a materials purchase — only an
invoice for physical packaging SUPPLIES (boxes, bags, tape, void fill) is Verpackungsmaterial.
Classify by the DOMINANT line item's economic substance, not by a keyword match or an incidental
freight/shipping line riding along on a goods purchase. A supplier invoice for goods that happens
to include their own small delivery/freight charge is still Material/Waren > Wareneinkauf — not
Kosten der Warenabgabe (that category is for YOUR OWN outbound distribution/selling costs: your
carrier's invoice for shipping sold products to your customers, or marketplace selling fees).`;

/** The stable alias for the "Zu prüfen" fallback category. */
export const ZU_PRUEFEN_ALIAS = "C000";

/** Assigns short stable aliases (C001…Cnnn) to category UUIDs. Lexware
 * category IDs are UUIDs (~20 tokens each); aliases roughly halve the
 * cached category block and every cache write. Sorted by UUID so the alias
 * assignment — and therefore the cached prompt text — is identical across
 * runs as long as the enabled set doesn't change. */
export function buildCategoryAliases(
  cats: Array<{ id: string; name: string; groupName: string }>,
  zuPruefenUuid: string,
): {
  aliasToId: Map<string, string>;
  lines: string;
} {
  const sorted = [...cats].sort((a, b) => a.id.localeCompare(b.id));
  const aliasToId = new Map<string, string>([[ZU_PRUEFEN_ALIAS, zuPruefenUuid]]);
  const lines = sorted
    .map((c, i) => {
      const alias = `C${String(i + 1).padStart(3, "0")}`;
      aliasToId.set(alias, c.id);
      return `${alias} | ${c.groupName || "Sonstige"} > ${c.name}`;
    })
    .join("\n");
  return { aliasToId, lines };
}

const RESPONSE_SCHEMA = (ownVat: string): string => `\
Return a single JSON object:

{
  "vendor_name": "Full legal company name of the invoice issuer (NOT the recipient)",
  "iban": "Vendor IBAN or null",
  "vat_id": "Vendor VAT ID — NOT ${ownVat || "our company VAT"} — or null",
  "tax_number": "Steuernummer or null",
  "invoice_number": "Invoice/receipt number. For retail receipts (Kassenbon) with no formal invoice number, use the barcode number or Kassenbon-Nummer printed on the receipt. Only null if truly no number exists anywhere.",
  "invoice_date": "YYYY-MM-DD or null",
  "due_date": "YYYY-MM-DD or null",
  "total_gross": 0.00,
  "total_tax": 0.00,
  "tax_items": [{"rate": 19.0, "net": 0.00, "tax": 0.00, "gross": 0.00, "category_hint": "goods", "description": "short phrase naming what this rate group actually covers, e.g. '4x Bio Curryblätter' or 'DHL return shipping line'"}],
  "tax_type": "gross",
  "category_suggestion": "One-line description of what this invoice is for",
  "category_id": "Alias code (e.g. C017) of the single best matching category from the AVAILABLE CATEGORIES list",
  "category_name": "Name of that category",
  "category_group": "Group name of that category",
  "confidence": 0.0,
  "needs_human": false,
  "reason": "≤40 words explaining the category choice, for the audit trail"
}

tax_type: gross (VAT included) | net (VAT on top) | vatfree (§4 UStG / Kleinunternehmer)
tax_items: one entry per tax rate. If all items at same rate → one entry. Multiple rates → one per rate.
If no tax_items can be extracted but you have total_gross and total_tax, infer one tax_item.
description (per tax_item): name the actual item(s)/service(s) in that rate group in a few words —
this is what lets the category decision reason about what was really bought, not just the rate.
Never leave it empty when the invoice names its line items; fall back to category_suggestion's
content only if the invoice truly has no itemized text (e.g. a lump-sum receipt).
category_hint: "goods" for ordinary purchases, "deposit" for pass-through deposit charges (Pfand/Leergut —
returnable packaging/container deposits on German retail and wholesale receipts). A deposit charge is
ALWAYS its own separate tax_item, even when it shares the same VAT rate as the regular goods — never
merge it into the goods total. Omit category_hint (or use "goods") for everything else.
confidence: your own confidence (0.0-1.0) that the category is correct.
needs_human: true if you are genuinely unsure and a human should review this instead of trusting your pick.`;

/** Lean categorize-only contract (§3 Stage 4 Tier C): used once extraction
 * already happened via ZUGFeRD or Gemini — Claude only decides the
 * category from structured data, never re-reads the PDF. */
const CATEGORIZE_ONLY_SCHEMA = `\
Return a single JSON object:

{
  "category_id": "Alias code (e.g. C017) of the single best matching category from the AVAILABLE CATEGORIES list",
  "category_name": "Name of that category",
  "category_group": "Group name of that category",
  "confidence": 0.0,
  "needs_human": false,
  "reason": "≤40 words explaining the category choice, for the audit trail"
}

confidence: your own confidence (0.0-1.0) that the category is correct.
needs_human: true if you are genuinely unsure and a human should review this instead of trusting your pick.`;

export type CachedPromptParts = {
  /** System blocks with cache_control boundaries — passed straight to the
   * Messages API. Block 1: rules + schema (static per client). Block 2:
   * aliased category list + vendor rules (changes only when the enabled
   * set or rules change). */
  systemBlocks: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }>;
  /** The short per-call user text — everything static lives in the cached
   * system blocks, so this is all that's billed at the full input rate
   * besides the PDF itself. */
  userPrompt: string;
  /** Maps Claude's returned alias (C017) back to the real category UUID. */
  aliasToId: Map<string, string>;
};

/** Prompt layout per the target-solution doc (§1.1 / Stage 4): static tax
 * rules + output schema and the client's aliased category list as two
 * prompt-cached system blocks, a minimal uncached user turn. Content of the
 * rules is unchanged from the proven Python pipeline — only the packaging
 * (caching + aliases) differs. */
export function buildCachedPromptParts(opts: {
  ownVat: string;
  categories: Array<{ id: string; name: string; groupName: string }>;
  zuPruefenUuid: string;
  vendorRulesText: string;
}): CachedPromptParts {
  const { aliasToId, lines } = buildCategoryAliases(opts.categories, opts.zuPruefenUuid);

  const vendorRules = opts.vendorRulesText.trim()
    ? "\n\n═══ BUSINESS-SPECIFIC VENDOR RULES " +
      "(highest priority — override all general rules above) ═══\n" +
      opts.vendorRulesText.trim()
    : "";

  const rulesBlock =
    `${SYSTEM_PROMPT(opts.ownVat)}\n\n${RESPONSE_SCHEMA(opts.ownVat)}\n\n` +
    CATEGORY_RULES(ZU_PRUEFEN_ALIAS);

  const categoriesBlock = `AVAILABLE CATEGORIES (alias | group > name):\n${lines}${vendorRules}`;

  return {
    systemBlocks: [
      { type: "text", text: rulesBlock, cache_control: { type: "ephemeral" } },
      { type: "text", text: categoriesBlock, cache_control: { type: "ephemeral" } },
    ],
    userPrompt:
      "Extract all invoice data from the attached PDF AND pick the best expense category " +
      "(by alias code). Return only the JSON object described in the system prompt.",
    aliasToId,
  };
}

/** Builds the categorize-only system blocks (shares the same tax-rules +
 * category-alias caching as the combined prompt — only the schema and
 * user turn differ) for Tier C when extraction already happened via
 * ZUGFeRD or Gemini.
 *
 * No vendor rules in here (unlike buildCachedPromptParts below) — this is
 * the high-volume path (every Tier-C call for every client), and every
 * rule for the client used to be baked into this cached block regardless
 * of the voucher's actual vendor. That (a) cost tokens on every call for
 * rules that had nothing to do with that invoice, and (b) busted the
 * prompt cache every time ANY rule was added/edited for the client, for
 * every voucher. Callers now build a separate small per-voucher block via
 * buildVendorRuleBlock() below (using the vendor actually resolved for
 * this voucher, not the raw PDF text) and append it to systemBlocks
 * themselves, only for the one call it applies to. */
export function buildCategorizeOnlyPromptParts(opts: {
  ownVat: string;
  categories: Array<{ id: string; name: string; groupName: string }>;
  zuPruefenUuid: string;
}): CachedPromptParts {
  const { aliasToId, lines } = buildCategoryAliases(opts.categories, opts.zuPruefenUuid);
  const rulesBlock =
    "You are a German bookkeeping tax expert. You are given already-extracted invoice data " +
    "(not the original document) and must pick the single best posting category.\n" +
    "Return ONLY valid JSON — no markdown, no explanation, no prose.\n\n" +
    `${CATEGORIZE_ONLY_SCHEMA}\n\n${CATEGORY_RULES(ZU_PRUEFEN_ALIAS)}`;
  const categoriesBlock = `AVAILABLE CATEGORIES (alias | group > name):\n${lines}`;

  return {
    systemBlocks: [
      { type: "text", text: rulesBlock, cache_control: { type: "ephemeral" } },
      { type: "text", text: categoriesBlock, cache_control: { type: "ephemeral" } },
    ],
    userPrompt: "",
    aliasToId,
  };
}

/** Per-voucher vendor-rule block for the categorize-only Tier-C call —
 * built fresh per voucher (not cached, not part of the shared prompt
 * blocks above) from the *resolved* contact name, so it only ever
 * contains the rule(s) that actually apply to this invoice's vendor,
 * matched via the same normName() used for contact identity everywhere
 * else in the pipeline — never a raw substring/exact-string comparison.
 * Returns null (inject nothing) if no rule matches. Same header/format as
 * the block this replaced, so a matching rule reads identically to Claude
 * either way. Not used by the combined-extraction fallback prompt
 * (buildCachedPromptParts) — that path runs before a vendor is resolved,
 * so it has nothing to filter by and keeps sending the full rule set. */
export function buildVendorRuleBlock(
  resolvedContactName: string,
  rules: Array<{ vendor_match: string; rule_text: string }>,
): string | null {
  const target = normName(resolvedContactName);
  if (!target) return null;
  const matching = rules.filter((r) => normName(r.vendor_match) === target);
  if (matching.length === 0) return null;
  return (
    "═══ BUSINESS-SPECIFIC VENDOR RULES " +
    "(highest priority — override all general rules above) ═══\n" +
    matching.map((r) => `${r.vendor_match}: ${r.rule_text}`).join("\n")
  );
}

/** The compact per-voucher user turn for the categorize-only call — the
 * doc's "~250–400 tokens" extracted-invoice JSON plus, if this vendor's
 * history was inconsistent, the prior categories with counts. */
export function buildCategorizeUserPrompt(opts: {
  vendorName: string | null;
  legalForm: string | null;
  vendorCountry: string | null;
  vatTreatment: string;
  description: string;
  billKind: string;
  lineItems: Array<{ desc: string; net: number; rate: number }>;
  totalGross: number | null;
  flags: string[];
  categoryGroupHint: string | null;
  priorCategories: Array<{ categoryName: string; count: number }>;
}): string {
  const lines = [
    `vendor: ${opts.vendorName ?? "unbekannt"}`,
    opts.legalForm ? `legal_form: ${opts.legalForm}` : null,
    opts.vendorCountry ? `vendor_country: ${opts.vendorCountry}` : null,
    `vat_treatment: ${opts.vatTreatment}`,
    `description: ${opts.description}`,
    `bill_kind: ${opts.billKind}`,
    opts.lineItems.length > 0
      ? `line_items: ${opts.lineItems.map((li) => `${li.desc} (net ${li.net}, ${li.rate}%)`).join("; ")}`
      : null,
    opts.totalGross != null ? `total_gross: ${opts.totalGross}` : null,
    opts.flags.length > 0 ? `flags: ${opts.flags.join(", ")}` : null,
    opts.categoryGroupHint ? `stage2_group_hint: ${opts.categoryGroupHint}` : null,
    opts.priorCategories.length > 0
      ? `previously booked as: ${opts.priorCategories.map((p) => `${p.categoryName} ×${p.count}`).join(", ")}`
      : null,
  ].filter((l): l is string => l != null);
  return `Pick the best category (by alias code) for this invoice:\n${lines.join("\n")}`;
}

/** One cheap "are these the same legal entity?" call for a borderline
 * name-similarity match (§3 Stage 3 step 6). Kept separate from the
 * category-decision prompt/schema entirely. */
export function buildSameEntityPrompt(
  a: { name: string; country?: string | null },
  b: { name: string; country?: string | null },
): string {
  return (
    "Are these two company names referring to the same real-world legal entity, " +
    "just written slightly differently (typo, abbreviation, punctuation)? " +
    'Answer with ONLY a JSON object: {"same_entity": true|false}\n\n' +
    `A: "${a.name}"${a.country ? ` (${a.country})` : ""}\n` +
    `B: "${b.name}"${b.country ? ` (${b.country})` : ""}`
  );
}

/** Strips markdown code fences Claude sometimes wraps JSON in. */
export function stripFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}
