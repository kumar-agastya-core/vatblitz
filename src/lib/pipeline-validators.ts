// Deterministic validators used by Stage 3 (identify) and Stage 4
// (categorise) of the pipeline. Pure functions, no I/O — see
// VatBlitz_Target_Solution.md §3 (Stage 3) and §3 Stage 4 "VAT treatment".

/** IBAN mod-97 checksum (ISO 7064). A failed check means the value was
 * mis-read by extraction — never shown to a human as a fact, and never
 * used as a matching key. */
export function ibanChecksumValid(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const iban = raw.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  // Move the first 4 chars to the end, then convert letters to numbers
  // (A=10 .. Z=35), then check the resulting number mod 97 === 1.
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = "";
  for (const ch of rearranged) {
    if (ch >= "0" && ch <= "9") {
      remainder += ch;
    } else {
      remainder += (ch.charCodeAt(0) - 55).toString();
    }
  }
  // Process in chunks to avoid BigInt/number overflow on very long IBANs.
  let acc = 0;
  for (let i = 0; i < remainder.length; i++) {
    acc = (acc * 10 + Number(remainder[i])) % 97;
  }
  return acc === 1;
}

// VAT ID formats per country prefix — permissive on digit count where
// national schemes vary (e.g. FR has letter-prefixed numerics), strict on
// the two-letter country prefix and overall shape.
const VAT_FORMATS: Record<string, RegExp> = {
  AT: /^ATU\d{8}$/,
  BE: /^BE0?\d{9,10}$/,
  BG: /^BG\d{9,10}$/,
  CY: /^CY\d{8}[A-Z]$/,
  CZ: /^CZ\d{8,10}$/,
  DE: /^DE\d{9}$/,
  // Not a country — the EU "Union"/"non-Union" OSS scheme VAT number
  // non-EU and EU businesses register for digital-services VAT in one
  // member state instead of every one they sell into (e.g. Canva Pty Ltd,
  // AU, charges EU-destination VAT under "VAT EU372042198"). Genuinely a
  // valid VIES-recognised format — excluded from EU_COUNTRY_CODES below
  // since it says nothing about the vendor's actual country.
  EU: /^EU\d{9}$/,
  DK: /^DK\d{8}$/,
  EE: /^EE\d{9}$/,
  ES: /^ES[A-Z0-9]\d{7}[A-Z0-9]$/,
  FI: /^FI\d{8}$/,
  FR: /^FR[A-Z0-9]{2}\d{9}$/,
  GB: /^GB(\d{9}|\d{12}|(GD|HA)\d{3})$/,
  HR: /^HR\d{11}$/,
  HU: /^HU\d{8}$/,
  IE: /^IE\d{7}[A-Z]{1,2}$|^IE\d[A-Z]\d{5}[A-Z]$/,
  IT: /^IT\d{11}$/,
  LT: /^LT(\d{9}|\d{12})$/,
  LU: /^LU\d{8}$/,
  LV: /^LV\d{11}$/,
  MT: /^MT\d{8}$/,
  NL: /^NL\d{9}B\d{2}$/,
  PL: /^PL\d{10}$/,
  PT: /^PT\d{9}$/,
  RO: /^RO\d{2,10}$/,
  SE: /^SE\d{12}$/,
  SI: /^SI\d{8}$/,
  SK: /^SK\d{10}$/,
};

const EU_COUNTRY_CODES = new Set(
  Object.keys(VAT_FORMATS).filter((c) => c !== "GB" && c !== "EU"),
);

/** True if `vatId` matches the two-letter-prefixed numeric format for its
 * own country prefix. Format-only — does not call VIES (see vies.server.ts
 * for the optional, non-blocking live validity check). */
export function vatIdFormatValid(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const vat = raw.replace(/\s/g, "").toUpperCase();
  const prefix = vat.slice(0, 2);
  const pattern = VAT_FORMATS[prefix];
  return pattern ? pattern.test(vat) : false;
}

/** German Steuernummer: 10–13 digits, optionally slash-formatted
 * (e.g. "12/345/67890" or state-prefixed "1112345678901" / "DE123..."
 * ELSTER "Bundeseinheitliches" form). Loose but rejects obvious garbage. */
export function steuernummerFormatValid(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const digits = raw.replace(/[^\d]/g, "");
  return digits.length >= 10 && digits.length <= 13;
}

export type VendorCountry = "DE" | "EU" | "NON_EU" | "UNKNOWN";

/** Country classification per §3 "Detect vendor country": VAT prefix first,
 * explicit ISO country code second, else unknown. */
export function vendorCountryFromVat(
  vatId: string | null | undefined,
  addressCountry?: string | null,
): VendorCountry {
  const vat = (vatId ?? "").replace(/\s/g, "").toUpperCase();
  const prefix = vat.slice(0, 2);
  if (prefix === "DE") return "DE";
  if (EU_COUNTRY_CODES.has(prefix) || prefix === "GB") {
    // GB is explicitly non-EU post-Brexit even though it has a VAT format entry.
    return prefix === "GB" ? "NON_EU" : "EU";
  }
  const country = (addressCountry ?? "").trim().toUpperCase();
  if (country) {
    if (country === "DE" || country === "GERMANY" || country === "DEUTSCHLAND") return "DE";
    if (EU_COUNTRY_CODES.has(country)) return "EU";
    return "NON_EU";
  }
  return "UNKNOWN";
}

export type VatTreatment =
  "std_19" | "red_7" | "zero" | "reverse_charge_13b" | "intra_eu" | "non_eu" | "kleinunternehmer";

/** Deterministic VAT-treatment derivation (§3 Stage 4). This is the value a
 * booking_patterns row is keyed on — a §13b invoice can never hit a
 * domestic-19% pattern, whatever the vendor, because the treatment differs. */
export function deriveVatTreatment(opts: {
  taxItems: Array<{ rate: number; tax: number }>;
  vendorCountry: VendorCountry;
  flags: string[];
}): VatTreatment {
  const { taxItems, vendorCountry, flags } = opts;
  const totalTax = taxItems.reduce((s, t) => s + t.tax, 0);
  const hasRealVat = totalTax > 0.005;

  if (flags.includes("kleinunternehmer_19UStG")) return "kleinunternehmer";

  // §13b only when vendor is foreign AND no VAT was actually charged.
  if (vendorCountry !== "DE" && vendorCountry !== "UNKNOWN" && !hasRealVat) {
    return "reverse_charge_13b";
  }
  if (!hasRealVat && flags.includes("no_vat_shown")) {
    return vendorCountry === "EU" ? "intra_eu" : vendorCountry === "NON_EU" ? "non_eu" : "zero";
  }
  if (!hasRealVat) return "zero";

  const rates = taxItems.map((t) => Math.round(t.rate));
  if (rates.every((r) => r === 19)) return "std_19";
  if (rates.every((r) => r === 7)) return "red_7";
  // Mixed rates: dominant rate by tax amount decides the pattern key.
  const byRate = new Map<number, number>();
  for (const t of taxItems)
    byRate.set(Math.round(t.rate), (byRate.get(Math.round(t.rate)) ?? 0) + t.tax);
  const dominant = [...byRate.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return dominant === 7 ? "red_7" : "std_19";
}
