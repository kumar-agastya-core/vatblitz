// The normalized output every income plugin must emit (output_contract_version "2"). A new plugin (Shopify, PayPal, …) only needs a
// mapping from its own vocabulary to revenue_category — the reconciliation / push path in the sync engine stays untouched.
export type RevenueCategory = "gross_sales" | "refund" | "marketplace_fee" | "processor_fee" | "shipping_income" | "adjustment" | "tip";
export const REVENUE_CATEGORIES: RevenueCategory[] = ["gross_sales", "refund", "marketplace_fee", "processor_fee", "shipping_income", "adjustment", "tip"];
export const OUTPUT_CONTRACT_VERSION = "2";

/** amount is signed from the client's bank point of view: sales/credits > 0, refunds/fees < 0. Σ lines should equal the batch total. */
export type OssClassification = "domestic" | "oss_reportable" | "local_registration_required" | "marketplace_collected" | "b2b_excluded" | "unclassified";
/** Set by classifyOssLine (see ./eu-vat.ts) once country/registration data is available. All optional + additive: existing
 *  plugins (and the mock generator) keep working untouched and simply never populate them, same as before this field existed. */
export interface OssEnrichment {
  countryOfConsumption?: string; // ISO 3166-1 alpha-2 ship-to country
  warehouseCountry?: string; // ISO 3166-1 alpha-2 ship-from country, when known (declared or FBA-inventory-detected)
  vatRate?: number; // percent, e.g. 19
  vatAmount?: number;
  buyerVatNumber?: string | null; // non-null => validated B2B buyer, excluded from OSS
  ossClassification?: OssClassification;
  classificationConfidence?: "auto" | "manual";
  classificationNote?: string;
}
// currency was a hardcoded "EUR" literal until the amazon-finances-us plugin (USD) existed; widened to string here.
// amazon.ts's settlement-report parser still explicitly checks `=== "EUR"` and raises an integrityError otherwise —
// that's correct and unaffected, since amazon-settlement is a EUR-only report path on purpose (see that file).
export interface NormalizedLine extends OssEnrichment { revenueCategory: RevenueCategory; amount: number; currency: string; description: string; sourceRef: string | null; rawType: string }
export interface NormalizedBatch {
  externalSettlementId: string; periodStart: string; periodEnd: string | null; depositDate: string | null;
  totalNetAmount: number; currency: string; lines: NormalizedLine[];
  /** plugin-side integrity problem (e.g. Stripe rule 24, non-EUR) – the batch is stored as `mismatch`, never pushed */
  integrityError?: string;
}
export interface IncomePlugin {
  slug: string; label: string;
  /** Poll for settlements/payouts the upstream has made available. Never requests generation on demand. */
  fetchBatches(credentials: Record<string, string>, ctx: { clientPluginId: string }): Promise<NormalizedBatch[]>;
}
export const round2 = (n: number) => Math.round(n * 100) / 100;
