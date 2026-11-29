// Amazon Finances API v2024-06-19 (listTransactions) ingestion — runs alongside the existing Settlement Report
// plugin (amazon.ts), not instead of it: Settlement Reports stay as the ~14-day reconciliation check against
// whatever this feed produced, same role your existing `integrityError`/mismatch logic already plays.
//
// Why a separate module instead of folding into amazon.ts: this is a genuinely different shape of data (a flat,
// near-real-time transaction stream vs. a batch flat-file) with its own grouping logic, its own live-fetch auth
// flow details (pagination via nextToken, not report polling), and its own mock generator. Keeping it separate
// means neither file has to understand the other's assumptions.
//
// Parametrized by region (EU/NA) so the same ingestion code backs two distinct, separately-installable plugins —
// "Amazon Deutschland" and "Amazon US" — rather than one marketplace-agnostic plugin. They need to be separate
// because what happens *after* ingestion is genuinely different: EU lines go through OSS/VAT classification
// (oss-enrich.ts) because the seller is the one who owes VAT; US lines don't, because Amazon is the "marketplace
// facilitator" and already collects + remits sales tax directly to every US state — the seller has no filing
// obligation here, so the US side is a revenue/fees/tax-collected dashboard, not a classification workflow
// (confirmed against the Selora reference's amazon-dash.js, which returns `vat: 0, rates: [], oss: []` for the
// US account and instead sums product/shipping/marketplace tax as a single informational `tax` figure).
import { createHash } from "crypto";
import { IncomePlugin, NormalizedBatch, NormalizedLine, RevenueCategory, round2 } from "./contract";

export type AmazonRegion = "EU" | "NA";
interface RegionConfig { spapiBase: string; currency: string; marketplaceId: string; marketplaceName: string }
const REGION: Record<AmazonRegion, RegionConfig> = {
  EU: { spapiBase: "https://sellingpartnerapi-eu.amazon.com", currency: "EUR", marketplaceId: "A1PA6795UKMFR9", marketplaceName: "Amazon.de" },
  NA: { spapiBase: "https://sellingpartnerapi-na.amazon.com", currency: "USD", marketplaceId: "ATVPDKIKX0DER", marketplaceName: "Amazon.com" },
};

// ---- Finances API v2024-06-19 shapes (subset actually used here; the real payload has more fields we don't need) ----
export interface FinancesBreakdown { breakdownType: string; amount: { currencyCode: string; currencyAmount: number }; breakdowns?: FinancesBreakdown[] }
export interface FinancesRelatedIdentifier { relatedIdentifierName: string; relatedIdentifierValue: string }
export interface FinancesItem { asin?: string; sku?: string; quantityShipped?: number; breakdowns?: FinancesBreakdown[] }
export interface FinancesTransaction {
  transactionId: string; transactionType: string; transactionStatus: "DEFERRED" | "RELEASED" | "DEFERRED_RELEASED";
  description?: string; postedDate: string; // ISO 8601
  marketplaceDetails?: { marketplaceId: string; marketplaceName?: string };
  totalAmount: { currencyCode: string; currencyAmount: number };
  relatedIdentifiers?: FinancesRelatedIdentifier[];
  breakdowns?: FinancesBreakdown[];
  items?: FinancesItem[];
}

const relatedId = (tx: FinancesTransaction, name: string) => tx.relatedIdentifiers?.find((r) => r.relatedIdentifierName === name)?.relatedIdentifierValue;

/** breakdownType -> revenue_category. Keyed on the *leaf* breakdown type (the specific charge), not the parent
 *  grouping type, since Amazon's tree nests e.g. FBAFees -> FBAPerUnitFulfillmentFee -> (amount). Unknown leaf types
 *  land in `adjustment` and should be reviewed on first occurrence, same pattern as the existing Settlement Report
 *  mapper (`mapAmazonRow` in amazon.ts) already follows — this intentionally mirrors that, rather than inventing a
 *  second convention for "what to do with a charge type we've never seen." */
const BREAKDOWN_CATEGORY: Record<string, RevenueCategory> = {
  Sales: "gross_sales", ProductCharges: "gross_sales", OurPricePrincipal: "gross_sales", Principal: "gross_sales",
  Shipping: "shipping_income", ShippingCharge: "shipping_income",
  Refund: "refund", RefundCommission: "refund",
  FBAFees: "marketplace_fee", FBAPerUnitFulfillmentFee: "marketplace_fee", Commission: "marketplace_fee", ReferralFee: "marketplace_fee", ClosingFee: "marketplace_fee",
};
export function mapBreakdownType(breakdownType: string): RevenueCategory {
  return BREAKDOWN_CATEGORY[breakdownType] ?? "adjustment"; // Promotions, Tax, storage, reserves, coupons, etc. — reviewed, not guessed
}

/** Walks the breakdown tree and emits one NormalizedLine per node that actually carries a nonzero amount (a parent
 *  grouping node with child breakdowns usually doesn't, but we don't assume that — if Amazon puts an amount on a
 *  non-leaf node we still capture it rather than silently dropping it). `path` becomes the line's rawType, so the
 *  full nesting is preserved for audit even though revenueCategory only looks at the immediate type. */
function flattenBreakdowns(breakdowns: FinancesBreakdown[] | undefined, path: string[], sourceRef: string | null, description: string, currency: string): NormalizedLine[] {
  if (!breakdowns) return [];
  const out: NormalizedLine[] = [];
  for (const b of breakdowns) {
    const here = [...path, b.breakdownType];
    if (b.amount && Number(b.amount.currencyAmount) !== 0) {
      out.push({ revenueCategory: mapBreakdownType(b.breakdownType), amount: round2(Number(b.amount.currencyAmount)), currency, description: `${description} / ${here.join(">")}`, sourceRef, rawType: here.join(">") });
    }
    out.push(...flattenBreakdowns(b.breakdowns, here, sourceRef, description, currency));
  }
  return out;
}

function linesForTransaction(tx: FinancesTransaction, currency: string): NormalizedLine[] {
  const orderId = relatedId(tx, "ORDER_ID") ?? null;
  const topLevel = flattenBreakdowns(tx.breakdowns, [tx.transactionType], orderId, tx.description ?? tx.transactionType, currency);
  const itemLevel = (tx.items ?? []).flatMap((it) => flattenBreakdowns(it.breakdowns, [tx.transactionType, "item", it.sku ?? it.asin ?? ""], orderId ?? it.sku ?? null, `${tx.description ?? tx.transactionType} / ${it.sku ?? it.asin ?? "item"}`, currency));
  // A transaction with no breakdown tree at all (rare, but the schema allows it) still needs to show up as one line
  // against its totalAmount — otherwise it silently vanishes instead of landing in `adjustment` for review.
  if (!topLevel.length && !itemLevel.length && Number(tx.totalAmount.currencyAmount) !== 0) {
    return [{ revenueCategory: "adjustment", amount: round2(Number(tx.totalAmount.currencyAmount)), currency, description: tx.description ?? tx.transactionType, sourceRef: orderId, rawType: tx.transactionType }];
  }
  return [...topLevel, ...itemLevel];
}

/** Groups transactions by FINANCIAL_EVENT_GROUP_ID (Amazon's settlement-cycle grouping) into the same NormalizedBatch
 *  shape the Settlement Report path already produces, so both feeds can be reconciled against each other with the
 *  existing mismatch logic. A transaction posted but not yet assigned to a group (freshly DEFERRED, real-time) gets
 *  its own single-transaction "batch" keyed by transactionId — this is exactly the real-time advantage over waiting
 *  for the 14-day settlement cycle: a line shows up here within minutes, before Amazon has even formed the group. */
export function normalizeFinancesTransactions(transactions: FinancesTransaction[], region: AmazonRegion = "EU"): NormalizedBatch[] {
  const currency = REGION[region].currency;
  const groups = new Map<string, FinancesTransaction[]>();
  for (const tx of transactions) {
    const key = relatedId(tx, "FINANCIAL_EVENT_GROUP_ID") ?? `ungrouped:${tx.transactionId}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(tx);
  }
  const batches: NormalizedBatch[] = [];
  for (const [groupId, txs] of groups) {
    const dates = txs.map((t) => new Date(t.postedDate).getTime()).sort((a, b) => a - b);
    const lines = txs.flatMap((tx) => linesForTransaction(tx, currency));
    const totalNetAmount = round2(txs.reduce((s, t) => s + Number(t.totalAmount.currencyAmount), 0));
    const allReleased = txs.every((t) => t.transactionStatus !== "DEFERRED");
    batches.push({
      externalSettlementId: groupId,
      periodStart: new Date(dates[0]).toISOString().slice(0, 10),
      periodEnd: new Date(dates[dates.length - 1]).toISOString().slice(0, 10),
      depositDate: allReleased ? new Date(dates[dates.length - 1]).toISOString().slice(0, 10) : null, // no real disbursement date on this feed until released; Settlement Report remains the source of truth for the actual deposit date
      totalNetAmount, currency, lines,
    });
  }
  return batches;
}

// ---- mock (deterministic, same rng convention as amazon.ts's mockAmazonReports — intentionally reuses the pattern
// rather than inventing a different one, so both feeds can be sanity-checked against each other even in mock mode) ----
const rng = (seed: string) => { let h = parseInt(createHash("sha1").update(seed).digest("hex").slice(0, 8), 16); return () => ((h = (h * 1664525 + 1013904223) >>> 0) / 4294967296); };
// Default widened from 21 to ~8 months: a single-month window made every monthly/quarterly/annual trend view in
// the Amazon app pages pointless (nothing to roll up), since there was only ever one period of mock data to show.
export function mockFinancesTransactions(seed: string, region: AmazonRegion = "EU", sinceDaysAgo = 240): FinancesTransaction[] {
  const { currency, marketplaceId, marketplaceName } = REGION[region];
  const r = rng(seed); const out: FinancesTransaction[] = []; const now = Date.now();
  const n = Math.round((8 + Math.floor(r() * 20)) * (sinceDaysAgo / 21)); // scale transaction count with the window so density per day stays realistic
  // US order IDs look like xxx-xxxxxxx-xxxxxxx same as EU; marketplace-withheld tax (the US "Tax" breakdown) is
  // informational only here — Amazon collects and remits it directly as marketplace facilitator, see the module
  // header note — so it's mapped to `adjustment` (reviewed, never silently dropped) same as any unrecognized type.
  for (let i = 0; i < n; i++) {
    const postedDaysAgo = Math.floor(r() * sinceDaysAgo);
    const posted = new Date(now - postedDaysAgo * 864e5);
    const groupId = `grp-${Math.floor(postedDaysAgo / 14)}-${seed.slice(0, 4)}`; // a new settlement-cycle group roughly every 14 days, same cadence as real settlement reports
    const released = postedDaysAgo > 3; // Amazon doesn't release very fresh transactions immediately
    const orderId = `303-${Math.floor(r() * 9e6 + 1e6)}-${Math.floor(r() * 9e6 + 1e6)}`;
    const price = round2(20 + r() * 180);
    const sku = `SKU-${Math.floor(r() * 9000 + 1000)}`;
    const marketplaceTax = region === "NA" ? round2(price * 0.07) : 0; // US sales tax collected by Amazon as marketplace facilitator; no EU equivalent on this feed (VAT comes via amazon-vat-transactions.ts instead)
    out.push({
      transactionId: `txn-${i}-${seed.slice(0, 6)}`, transactionType: "Order", transactionStatus: released ? "RELEASED" : "DEFERRED",
      description: "Order Payment", postedDate: posted.toISOString(), marketplaceDetails: { marketplaceId, marketplaceName },
      totalAmount: { currencyCode: currency, currencyAmount: round2(price * 0.85 - 2.9) },
      relatedIdentifiers: [{ relatedIdentifierName: "ORDER_ID", relatedIdentifierValue: orderId }, { relatedIdentifierName: "FINANCIAL_EVENT_GROUP_ID", relatedIdentifierValue: groupId }],
      items: [{ sku, quantityShipped: 1, breakdowns: [
        { breakdownType: "Sales", amount: { currencyCode: currency, currencyAmount: price } },
        ...(marketplaceTax ? [{ breakdownType: "MarketplaceFacilitatorTax", amount: { currencyCode: currency, currencyAmount: marketplaceTax } }] : []),
        { breakdownType: "FBAFees", amount: { currencyCode: currency, currencyAmount: 0 }, breakdowns: [
          { breakdownType: "Commission", amount: { currencyCode: currency, currencyAmount: -round2(price * 0.15) } },
          { breakdownType: "FBAPerUnitFulfillmentFee", amount: { currencyCode: currency, currencyAmount: -2.9 } },
        ] },
      ] }],
    });
    if (r() < 0.15) out.push({ transactionId: `txn-${i}-refund-${seed.slice(0, 6)}`, transactionType: "Refund", transactionStatus: released ? "RELEASED" : "DEFERRED", description: "Refund", postedDate: posted.toISOString(), marketplaceDetails: { marketplaceId }, totalAmount: { currencyCode: currency, currencyAmount: -round2(price * 0.6) }, relatedIdentifiers: [{ relatedIdentifierName: "ORDER_ID", relatedIdentifierValue: orderId }, { relatedIdentifierName: "FINANCIAL_EVENT_GROUP_ID", relatedIdentifierValue: groupId }], breakdowns: [{ breakdownType: "Refund", amount: { currencyCode: currency, currencyAmount: -round2(price * 0.6) } }] });
  }
  return out;
}

// ---- live fetch: LWA auth is identical to amazon.ts's liveReports (same token exchange) — paginate via nextToken,
// not report polling, and use the stored per-ClientPlugin watermark (lastFinancesSyncedAt) as postedAfter so a poll
// never re-fetches the full history, and never regresses past what's already been ingested. ----
const LWA = "https://api.amazon.com/auth/o2/token";
export async function liveTransactionsSince(cred: Record<string, string>, postedAfter: Date, region: AmazonRegion = "EU"): Promise<FinancesTransaction[]> {
  const tok = await (await fetch(LWA, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: cred.refreshToken, client_id: process.env.LWA_CLIENT_ID ?? "", client_secret: process.env.LWA_CLIENT_SECRET ?? "" }) })).json();
  const h = { "x-amz-access-token": tok.access_token };
  const out: FinancesTransaction[] = [];
  // postedAfter/postedBefore can't span more than 180 days — callers polling on a short cadence never hit that, but
  // a first-ever sync with a very old watermark would; cap the window here rather than letting Amazon reject it.
  const cappedAfter = new Date(Math.max(postedAfter.getTime(), Date.now() - 179 * 864e5));
  let nextToken: string | undefined;
  do {
    const url = new URL(`${REGION[region].spapiBase}/finances/2024-06-19/transactions`);
    url.searchParams.set("postedAfter", cappedAfter.toISOString());
    if (nextToken) url.searchParams.set("nextToken", nextToken);
    const page = await (await fetch(url, { headers: h })).json();
    out.push(...(page.payload?.transactions ?? []));
    nextToken = page.payload?.nextToken;
  } while (nextToken);
  return out;
}

export interface FinancesFetchResult { batches: NormalizedBatch[]; newWatermark: Date }
export async function fetchFinancesBatches(cred: Record<string, string>, clientPluginId: string, lastSyncedAt: Date | null, region: AmazonRegion = "EU"): Promise<FinancesFetchResult> {
  const since = lastSyncedAt ?? new Date(Date.now() - 179 * 864e5); // first sync: as far back as the API allows in one window, not unbounded history
  const txs = process.env.PLUGINS_MODE === "live" ? await liveTransactionsSince(cred, since, region) : mockFinancesTransactions(`${clientPluginId}:${cred.marketplace ?? ""}:${cred.sellerId ?? ""}`, region);
  const newest = txs.reduce((m, t) => Math.max(m, new Date(t.postedDate).getTime()), since.getTime());
  return { batches: normalizeFinancesTransactions(txs, region), newWatermark: new Date(newest) };
}

/** Registered as a sibling plugin slug (not a replacement for "amazon-settlement") so both feeds run side by side:
 *  this one for near-real-time visibility, the settlement-report plugin for the ~14-day authoritative payout total
 *  they get reconciled against. `fetchBatches` here ignores its own watermark advance on the IncomePlugin contract
 *  (that interface has no persistence hook) — the job handler that calls this is expected to read/write
 *  ClientPlugin.lastFinancesSyncedAt itself via fetchFinancesBatches above, not through this wrapper.
 *
 *  Two separate plugin registrations, not one marketplace-agnostic plugin — see the module header note on why EU
 *  and US need genuinely different downstream handling (OSS/VAT classification vs. none). */
export const amazonFinancesDePlugin: IncomePlugin = {
  slug: "amazon-finances-de", label: "Amazon Deutschland (Transactions)",
  async fetchBatches(cred, { clientPluginId }) {
    const { batches } = await fetchFinancesBatches(cred, clientPluginId, null, "EU");
    return batches;
  },
};
export const amazonFinancesUsPlugin: IncomePlugin = {
  slug: "amazon-finances-us", label: "Amazon US (Transactions)",
  async fetchBatches(cred, { clientPluginId }) {
    const { batches } = await fetchFinancesBatches(cred, clientPluginId, null, "NA");
    return batches;
  },
};
