// Ported verbatim from the proven Python pipeline's processor.py — do not
// paraphrase this. It's the real German tax-classification ruleset that has
// been running in production against a real Lexware account.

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
If genuinely unclear → use UUID ${zuPruefenUuid}`;

export function formatCategories(
  cats: Array<{ id: string; name: string; groupName: string }>,
): string {
  return cats.map((c) => `${c.groupName || "Sonstige"} > ${c.name} = ${c.id}`).join("\n");
}

export function buildPrompt(opts: {
  ownVat: string;
  categories: Array<{ id: string; name: string; groupName: string }>;
  zuPruefenUuid: string;
  vendorRulesText: string;
}): string {
  const vendorRules = opts.vendorRulesText.trim()
    ? "\n\n═══ BUSINESS-SPECIFIC VENDOR RULES " +
      "(highest priority — override all general rules above) ═══\n" +
      opts.vendorRulesText.trim()
    : "";

  return `\
Extract all invoice data from the attached PDF AND pick the best expense category.
Return a single JSON object:

{
  "vendor_name": "Full legal company name of the invoice issuer (NOT the recipient)",
  "iban": "Vendor IBAN or null",
  "vat_id": "Vendor VAT ID — NOT ${opts.ownVat || "our company VAT"} — or null",
  "tax_number": "Steuernummer or null",
  "invoice_number": "Invoice/receipt number. For retail receipts (Kassenbon) with no formal invoice number, use the barcode number or Kassenbon-Nummer printed on the receipt. Only null if truly no number exists anywhere.",
  "invoice_date": "YYYY-MM-DD or null",
  "due_date": "YYYY-MM-DD or null",
  "total_gross": 0.00,
  "total_tax": 0.00,
  "tax_items": [{"rate": 19.0, "net": 0.00, "tax": 0.00, "gross": 0.00}],
  "tax_type": "gross",
  "category_suggestion": "One-line description of what this invoice is for",
  "category_id": "UUID of the single best matching category from the list below",
  "category_name": "Name of that category",
  "category_group": "Group name of that category"
}

tax_type: gross (VAT included) | net (VAT on top) | vatfree (§4 UStG / Kleinunternehmer)
tax_items: one entry per tax rate. If all items at same rate → one entry. Multiple rates → one per rate.
If no tax_items can be extracted but you have total_gross and total_tax, infer one tax_item.

${CATEGORY_RULES(opts.zuPruefenUuid)}

AVAILABLE CATEGORIES (group > name = UUID):
${formatCategories(opts.categories)}

Extract from the attached PDF and return the JSON object above.${vendorRules}`;
}

/** Strips markdown code fences Claude sometimes wraps JSON in. */
export function stripFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}
