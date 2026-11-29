// Shared vocabulary + helpers for restaurant delivery-marketplace income plugins (Lieferando, Wolt, Uber Eats today;
// Deliveroo/DoorDash/etc. later follow the identical settlement shape, just different native wording and rates).
//
// Every platform parser maps its own native line-item text onto one of the DeliveryLineType codes below — this is
// the closed, agreed-with-the-firm taxonomy (confirmed against every sample period of all three platforms, cross-
// checked arithmetically against each platform's own stated net payout, not just eyeballed from one sample). Each
// code resolves to exactly one of the 7 RevenueCategory buckets the whole app already understands (gross_sales,
// refund, marketplace_fee, processor_fee, shipping_income, adjustment, tip) — nothing here invents a new bucket,
// it only adds a finer-grained label underneath the existing ones (stored in NormalizedLine.rawType, same field
// amazon.ts/amazon-finances.ts already use for their own finer-grained audit trail).
//
// Anything a parser encounters that it doesn't recognize must fall into "misc_adjustment" (adjustment category) and
// get flagged for one-time manual review — never silently guessed into a different bucket. That review already
// happens automatically: ingestBatches (plugin-push.ts) flags any new `rawType` on an `adjustment` line via
// PluginSeenDescription, exactly like amazon.ts's mapAmazonRow does for an unrecognized settlement-report row.
import { RevenueCategory, round2 } from "./contract";

export type DeliveryLineType =
  | "order_gross_value" // full value of what was ordered, before any discount
  | "merchant_funded_discount" // discount the restaurant itself funds (reduces its own revenue)
  | "platform_funded_voucher" // discount the platform funds; excluded from the online payment actually collected
  | "delivery_fee_revenue" // delivery/service fee the restaurant charges the customer for self-delivery
  | "service_fee_passthrough" // a customer-facing fee the restaurant collects, clawed back 100% by the platform (paired with service_fee_clawback)
  | "tip" // gratuity, 100% to the restaurant/staff, zero commission
  | "cash_collected_offset" // customer paid cash directly; platform payout never included that money
  | "loyalty_prepaid_offset" // order paid via a stamp-card/loyalty redemption - no fresh cash this settlement
  | "refund" // order refunded/cancelled after being counted
  | "chargeback" // customer's bank reverses a card payment
  | "delivery_commission" // % commission on self-delivery orders
  | "pickup_commission" // % commission on pickup/collection orders
  | "subscriber_order_commission" // different commission rate for orders from the platform's subscription members
  | "flat_per_order_fee" // fixed fee per order regardless of value
  | "payment_processing_fee" // per-order admin fee specifically for handling the online payment
  | "service_fee_clawback" // the platform charging back 100% of a service_fee_passthrough it let the restaurant collect
  | "marketing_fee" // ad spend / offer-redemption fee
  | "subscription_fee" // flat recurring fee for a merchant plan/placement
  | "prior_period_correction" // explicit correction/refund tied to an earlier settlement
  | "vat_rounding_adjustment" // tiny VAT rounding correction
  | "payout_correction" // platform's own generic payout-correction line
  | "misc_adjustment"; // catch-all for anything not otherwise classified — always reviewed, never silently guessed

export const DELIVERY_LINE_CATEGORY: Record<DeliveryLineType, RevenueCategory> = {
  order_gross_value: "gross_sales",
  merchant_funded_discount: "gross_sales",
  platform_funded_voucher: "adjustment",
  delivery_fee_revenue: "shipping_income",
  service_fee_passthrough: "shipping_income",
  tip: "tip",
  cash_collected_offset: "adjustment",
  loyalty_prepaid_offset: "adjustment",
  refund: "refund",
  chargeback: "refund",
  delivery_commission: "marketplace_fee",
  pickup_commission: "marketplace_fee",
  subscriber_order_commission: "marketplace_fee",
  flat_per_order_fee: "marketplace_fee",
  payment_processing_fee: "processor_fee", // deliberately NOT marketplace_fee - this is what the processor_fee bucket exists for
  service_fee_clawback: "marketplace_fee",
  marketing_fee: "marketplace_fee",
  subscription_fee: "marketplace_fee",
  prior_period_correction: "adjustment",
  vat_rounding_adjustment: "adjustment",
  payout_correction: "adjustment",
  misc_adjustment: "adjustment",
};

// ---------------- German-locale text helpers, shared by every platform parser ----------------

/** "1.234,56" / "‎1.234,56" (Wolt embeds a U+200E LRM mark before amounts) -> 1234.56. Negative: "-12,34" or "‎-12,34". */
export function deNum(s: string): number {
  const cleaned = s.replace(/[‎‏\s]/g, "");
  const neg = cleaned.startsWith("-");
  const digits = cleaned.replace(/^-/, "").replace(/\./g, "").replace(",", ".");
  const n = Number(digits);
  if (Number.isNaN(n)) throw new Error(`deNum: cannot parse "${s}"`);
  return neg ? -n : n;
}

/** "DD.MM.YYYY" or "DD-MM-YYYY" -> "YYYY-MM-DD" (ISO date, what NormalizedBatch.periodStart/periodEnd expect). */
export function deDate(s: string): string {
  const m = s.trim().match(/^(\d{2})[.\-](\d{2})[.\-](\d{4})$/);
  if (!m) throw new Error(`deDate: unrecognized date "${s}"`);
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export interface DeliveryLine { type: DeliveryLineType; amount: number; description: string; sourceRef?: string | null; vatRate?: number }

/** DeliveryLine (platform-agnostic, canonical) -> the NormalizedLine shape the rest of the app understands. */
export function toNormalizedLine(l: DeliveryLine, currency = "EUR") {
  return {
    revenueCategory: DELIVERY_LINE_CATEGORY[l.type],
    amount: round2(l.amount),
    currency,
    description: l.description,
    sourceRef: l.sourceRef ?? null,
    rawType: l.type,
    ...(l.vatRate != null ? { vatRate: l.vatRate, vatAmount: round2(l.amount - l.amount / (1 + l.vatRate / 100)) } : {}),
  };
}

/**
 * Some platforms (Lieferando) only ever state VAT once, as a single 19% applied to the combined net subtotal of
 * several fee lines — never broken out per line. Grossing up each net line by *1.19 independently and summing the
 * results can land a cent or two off the platform's own printed gross total (each line rounds to the cent on its
 * own). This allocates the platform's own stated VAT total proportionally across the net lines instead, so the
 * grossed-up lines always sum to EXACTLY the platform's own printed gross total — the last line absorbs whatever
 * rounding remainder is left, rather than letting it silently vanish or appear as its own unexplained cent.
 * netAmounts may be negative (a credit line, e.g. Lieferando's voucher-commission reversal) - proportionality uses
 * each line's share of the total net magnitude, not its raw signed value, so a credit line gets a (negative) VAT
 * share in the same direction as its own sign, not the opposite.
 */
export function allocateStatedVat(netAmounts: number[], vatRatePercent: number, statedGrossTotal: number): number[] {
  const netTotal = round2(netAmounts.reduce((s, n) => s + n, 0));
  const vatTotal = round2(statedGrossTotal - netTotal);
  const weightTotal = netAmounts.reduce((s, n) => s + Math.abs(n), 0);
  if (weightTotal === 0) return netAmounts.map(() => 0);
  const gross: number[] = [];
  let allocatedVat = 0;
  for (let i = 0; i < netAmounts.length; i++) {
    if (i === netAmounts.length - 1) {
      gross.push(round2(netAmounts[i] + (vatTotal - allocatedVat)));
    } else {
      const share = round2(vatTotal * (Math.abs(netAmounts[i]) / weightTotal));
      allocatedVat = round2(allocatedVat + share);
      gross.push(round2(netAmounts[i] + share));
    }
  }
  return gross;
}
