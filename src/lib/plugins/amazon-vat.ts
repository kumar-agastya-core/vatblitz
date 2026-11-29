// VAT/OSS enrichment for Amazon lines — joins the near-real-time transaction lines from amazon-finances.ts against
// Amazon's own tax-calculated data, then runs them through classifyOssLine (eu-vat.ts) to get a final OSS label.
//
// Two Amazon report types could supply this; deliberately picked ONE as primary rather than both, for a concrete
// reason worth recording:
//   - GET_VAT_TRANSACTION_DATA: the "authoritative" monthly VAT report. Can only be requested from the 3rd of each
//     month — a hard FATAL error before that — so it can never be the real-time path. (Correction: an earlier version
//     of this comment claimed its country fields were indirect — seller_depart_vat_number_country-style, describing
//     a VAT registration rather than a shipment. Cross-checked against a working reference implementation of this
//     exact report: the real columns are SALE_DEPART_COUNTRY/DEPARTURE_COUNTRY and SALE_ARRIVAL_COUNTRY/
//     ARRIVAL_COUNTRY — direct ship-from/ship-to, same shape VIDR gives. VAT_CALCULATION_IMPUTATION_COUNTRY is the
//     separate column for which registration Amazon used.) Still wrong for real-time per-line classification purely
//     because of the monthly cadence, not because of field shape — and it carries something VIDR doesn't:
//     TAX_REPORTING_SCHEME (REGULAR/UNION-OSS/CH_VOEC/NON-UNION-OSS), Amazon's own OSS determination per line.
//   - GET_XML_VAT_INVOICE_DATA_REPORT / GET_FLAT_FILE_VAT_INVOICE_DATA_REPORT (VIDR): a shipment is included in this
//     report immediately after it is dispatched (Amazon recommends scheduling it at least twice a day), and it
//     carries exactly the three fields the classifier needs directly: ship-country (ship-to), ship-from-country,
//     and buyer-vat-number — plus item-vat-rate already computed by Amazon's VAT Calculation Service. That directness
//     plus the near-real-time availability is why this module treats VIDR as primary and GET_VAT_TRANSACTION_DATA as
//     a once-a-month confirmation pass — now implemented in amazon-vat-transactions.ts (classifyFromVatTransaction),
//     wired in from sync/oss-enrich.ts: it resolves lines VIDR left `unclassified` using Amazon's own scheme field,
//     and flags a mismatch when it disagrees with what the real-time classifier already decided — same
//     "cross-check, don't trust blindly" pattern as Settlement Reports vs. the Finances API.
//
// Both VIDR report types are RESTRICTED (role: Tax Invoicing) because they carry buyer PII (buyer-vat-number,
// buyer-name, address). Fetching the actual report document therefore requires a Restricted Data Token (RDT) from
// the Tokens API alongside the normal LWA access token — this file's live-fetch path is a stub that flags that
// requirement explicitly (see `liveVidrRows`) rather than silently omitting it.

import { createHash } from "crypto";
import type { NormalizedBatch, NormalizedLine } from "./contract";
import { classifyOssLine, EU_COUNTRIES, type VatRegistrationFact } from "./eu-vat";

export interface VidrRow {
  orderId: string; orderItemId?: string; transactionId?: string; transactionType: string;
  asin?: string; sku?: string;
  shipCountry?: string; // "ship-country" — country of consumption (ship-to)
  shipFromCountry?: string; // "ship-from-country" — warehouse/dispatch country
  buyerVatNumber?: string | null; // "buyer-vat-number" — non-empty => validated B2B buyer
  itemVatRate?: number; // "item-vat-rate", percent
  itemVatAmount?: number; // "item-vat-amount"
  exportOutsideEu?: boolean; // "export-outside-eu"
  invoiceNumber?: string;
}

const COLUMN_MAP: Record<string, keyof VidrRow> = {
  "order-id": "orderId", "order-item-id": "orderItemId", "transaction-id": "transactionId", "transaction-type": "transactionType",
  asin: "asin", sku: "sku", "ship-country": "shipCountry", "ship-from-country": "shipFromCountry",
  "buyer-vat-number": "buyerVatNumber", "item-vat-rate": "itemVatRate", "item-vat-amount": "itemVatAmount",
  "export-outside-eu": "exportOutsideEu", "invoice-number": "invoiceNumber",
};
const NUMERIC_FIELDS = new Set<keyof VidrRow>(["itemVatRate", "itemVatAmount"]);

/** Parses the Flat File VIDR (tab-delimited, header row + data rows) — same shape convention as the Settlement
 *  Report parser in amazon.ts (header cols -> Object.fromEntries per row), reused here rather than reinvented. */
export function parseVidrFlatFile(text: string): VidrRow[] {
  const lines = text.trim().split("\n").map((l) => l.split("\t"));
  const [header, ...rows] = lines;
  return rows.map((cols) => {
    const row: Partial<VidrRow> = {};
    header.forEach((h, i) => {
      const key = COLUMN_MAP[h.trim()]; if (!key) return; // unmapped column: ignored, not guessed
      const raw = cols[i] ?? "";
      if (key === "buyerVatNumber") { (row as any)[key] = raw.trim() || null; return; }
      if (key === "exportOutsideEu") { (row as any)[key] = /^(true|1|yes)$/i.test(raw.trim()); return; }
      if (NUMERIC_FIELDS.has(key)) { (row as any)[key] = raw.trim() === "" ? undefined : Number(raw); return; }
      (row as any)[key] = raw.trim() || undefined;
    });
    return row as VidrRow;
  }).filter((r) => r.orderId);
}

/** Joins NormalizedLines against VIDR rows by order ID (NormalizedLine.sourceRef is the order ID for order/refund
 *  lines — see amazon-finances.ts), then falls back to also matching on SKU when a batch has multiple items per
 *  order, so fee/shipping lines for the same order still pick up that order's country/rate rather than only the
 *  first matching line doing so. Lines with no matching VIDR row (not yet shipped, or VIDR hasn't been pulled for
 *  that period) are left exactly as they were — classifyOssLine then sees no countryOfConsumption and correctly
 *  reports `unclassified`, not a wrong guess. */
export function enrichLineWithVat(line: NormalizedLine, vidrByOrder: Map<string, VidrRow[]>, registrations: VatRegistrationFact[], transactionDate: Date): NormalizedLine {
  if (!line.sourceRef) return line;
  const candidates = vidrByOrder.get(line.sourceRef);
  if (!candidates || !candidates.length) return line;
  // Prefer a row whose sku appears in this line's description (set by amazon-finances.ts's item-level flattening);
  // otherwise any row for the order is a reasonable match for order-level (non-item) lines like a flat commission.
  const row = candidates.find((c) => c.sku && line.description.includes(c.sku)) ?? candidates[0];
  const enrichment = classifyOssLine({
    transactionDate,
    countryOfConsumption: row.shipCountry ?? null,
    warehouseCountry: row.shipFromCountry ?? null,
    buyerVatNumber: row.buyerVatNumber ?? null,
    marketplaceAmazonVatRate: row.itemVatRate ?? null,
    registrations,
  });
  return { ...line, ...enrichment };
}

export function enrichBatchesWithVat(batches: NormalizedBatch[], vidrRows: VidrRow[], registrations: VatRegistrationFact[]): NormalizedBatch[] {
  const byOrder = new Map<string, VidrRow[]>();
  for (const r of vidrRows) { const arr = byOrder.get(r.orderId) ?? []; arr.push(r); byOrder.set(r.orderId, arr); }
  return batches.map((b) => ({ ...b, lines: b.lines.map((l) => enrichLineWithVat(l, byOrder, registrations, new Date(b.periodEnd ?? b.periodStart))) }));
}

// ---- live fetch (Reports API, restricted — needs an RDT, not just the normal LWA access token) ----
const SPAPI = "https://sellingpartnerapi-eu.amazon.com";
/** Restricted report: getReportDocument for GET_XML_VAT_INVOICE_DATA_REPORT/GET_FLAT_FILE_VAT_INVOICE_DATA_REPORT
 *  requires a Restricted Data Token, obtained via the Tokens API's createRestrictedDataToken (a separate call, scoped
 *  to this specific report request, using the normal LWA access token to authorize it) — NOT implemented here yet.
 *  This stub throws rather than silently calling getReportDocument with the wrong token and failing opaquely later. */
export async function liveVidrRows(_cred: Record<string, string>): Promise<VidrRow[]> {
  throw new Error("liveVidrRows: needs Tokens API createRestrictedDataToken wiring before this can call a restricted report's getReportDocument — not yet implemented, see comment above.");
}

// ---- mock (shares the deterministic rng convention with amazon.ts / amazon-finances.ts) ----
const rng = (seed: string) => { let h = parseInt(createHash("sha1").update(seed).digest("hex").slice(0, 8), 16); return () => ((h = (h * 1664525 + 1013904223) >>> 0) / 4294967296); };
const EU_LIST = Array.from(EU_COUNTRIES);
/** Builds plausible VIDR rows for a set of already-generated Finances transactions, so the two mocks can be run
 *  through the full pipeline together in tests without real credentials. Mostly domestic (DE->DE), sometimes
 *  cross-border (simulating a genuine OSS case), occasionally a B2B buyer (excluded from OSS). */
export function mockVidrRowsFor(seed: string, orderIds: string[], skuByOrder: Map<string, string>): VidrRow[] {
  const r = rng(seed);
  return orderIds.map((orderId) => {
    const crossBorder = r() < 0.3;
    const shipCountry = crossBorder ? EU_LIST[Math.floor(r() * EU_LIST.length)] : "DE";
    const isB2B = r() < 0.08;
    return {
      orderId, sku: skuByOrder.get(orderId), shipCountry, shipFromCountry: "DE",
      buyerVatNumber: isB2B ? `${shipCountry}${Math.floor(100000000 + r() * 800000000)}` : null,
      itemVatRate: shipCountry === "DE" ? 19 : undefined, // left undefined for non-DE here on purpose: forces the classifier's fallback-rate-table path to be exercised rather than always taking the VCS-confidence branch
      transactionType: "Shipment",
    };
  });
}
