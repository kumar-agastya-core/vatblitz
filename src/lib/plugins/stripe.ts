import { createHash } from "crypto";
import { IncomePlugin, NormalizedBatch, NormalizedLine, RevenueCategory, round2 } from "./contract";

/**
 * Stripe Payouts via the Balance Transactions API (GET /v1/balance_transactions?payout=po_…).
 * Amounts are minor units (cents). A balance transaction has amount, fee, fee_details[], net and a top-level type.
 */
export interface StripeBT { id: string; type: string; amount: number; fee: number; net: number; currency: string; description?: string | null; source?: string | null; fee_details?: { type: string; amount: number }[] }
export interface StripePayout { id: string; amount: number; currency: string; arrival_date: number; created: number; status: string }

const cents = (n: number) => round2(n / 100);
export function mapStripeType(type: string): RevenueCategory | "payout" {
  if (type === "payout") return "payout"; // the payout transaction is the batch's settlement record, not a revenue category
  if (type === "charge" || type === "payment") return "gross_sales";
  if (type === "refund" || type === "payment_failure_refund") return "refund";
  if (type === "stripe_fee" || type === "application_fee") return "processor_fee";
  return "adjustment";
}
export function normalizeStripe(po: StripePayout, bts: StripeBT[]): NormalizedBatch {
  const body = bts.filter((b) => mapStripeType(b.type) !== "payout"); const lines: NormalizedLine[] = [];
  for (const b of body) {
    const cat = mapStripeType(b.type) as RevenueCategory;
    lines.push({ revenueCategory: cat, amount: cents(b.amount), currency: "EUR", description: b.description ?? b.type, sourceRef: b.source ?? b.id, rawType: b.type });
    const fee = b.fee_details?.length ? b.fee_details.reduce((s, f) => s + f.amount, 0) : b.fee; // fee_details: stripe_fee, application_fee, tax, … -> all processor_fee
    if (fee && cat !== "processor_fee") lines.push({ revenueCategory: "processor_fee", amount: -cents(fee), currency: "EUR", description: `Fee: ${b.description ?? b.type}`, sourceRef: b.source ?? b.id, rawType: `${b.type}:fee` });
  }
  const sumNet = round2(body.reduce((s, b) => s + cents(b.net), 0));
  let integrityError: string | undefined;
  if (po.currency.toLowerCase() !== "eur" || body.some((b) => b.currency.toLowerCase() !== "eur")) integrityError = `non_eur:${po.currency}`;
  else if (Math.abs(sumNet - cents(po.amount)) > 0.01) integrityError = `stripe_payout_sum:${sumNet.toFixed(2)}≠${cents(po.amount).toFixed(2)}`; // rule 24
  const created = new Date(po.created * 1000).toISOString().slice(0, 10);
  return { externalSettlementId: po.id, periodStart: created, periodEnd: null, depositDate: new Date(po.arrival_date * 1000).toISOString().slice(0, 10), totalNetAmount: cents(po.amount), currency: "EUR", lines, integrityError };
}

const rng = (seed: string) => { let h = parseInt(createHash("sha1").update(seed).digest("hex").slice(0, 8), 16); return () => ((h = (h * 1664525 + 1013904223) >>> 0) / 4294967296); };
export function mockStripe(seed: string): { po: StripePayout; bts: StripeBT[] }[] {
  const out: { po: StripePayout; bts: StripeBT[] }[] = []; const now = Date.now();
  for (let k = 12; k >= 1; k--) {
    const r = rng(`${seed}:${k}`); const created = Math.floor((now - (k * 7 - 1) * 864e5) / 1000); const bts: StripeBT[] = []; const n = 5 + Math.floor(r() * 8);
    for (let i = 0; i < n; i++) { const amount = Math.round((19 + r() * 380) * 100); const fee = Math.round(amount * 0.014 + 25); bts.push({ id: `txn_${k}_${i}`, type: "charge", amount, fee, net: amount - fee, currency: "eur", description: `Subscription charge ${i + 1}`, source: `ch_${k}${i}`, fee_details: [{ type: "stripe_fee", amount: fee }] }); }
    if (r() < 0.4) { const amount = -Math.round((19 + r() * 120) * 100); bts.push({ id: `txn_${k}_r`, type: "refund", amount, fee: 0, net: amount, currency: "eur", description: "Refund", source: `re_${k}` }); }
    if (r() < 0.15) { const amount = -Math.round((5 + r() * 30) * 100); bts.push({ id: `txn_${k}_a`, type: "adjustment", amount, fee: 0, net: amount, currency: "eur", description: "Dispute fee", source: `adj_${k}` }); }
    let payoutAmount = bts.reduce((s, b) => s + b.net, 0); if (seed.includes("mismatch") && k === 5) payoutAmount += 1240; // demo: Σ net ≠ payout (rule 24)
    out.push({ po: { id: `po_${(0x1a2b3c4d + k * 7919).toString(16)}${k}`, amount: payoutAmount, currency: "eur", created, arrival_date: created + 2 * 86400, status: "paid" }, bts });
  }
  return out;
}
async function liveStripe(cred: Record<string, string>) {
  const h = { Authorization: `Bearer ${cred.apiKey}` }; const j = async (u: string) => (await fetch(`https://api.stripe.com${u}`, { headers: h })).json();
  const out: { po: StripePayout; bts: StripeBT[] }[] = [];
  for (const po of (await j("/v1/payouts?status=paid&limit=20")).data ?? []) {
    const bts: StripeBT[] = []; let after = "";
    for (;;) { const page = await j(`/v1/balance_transactions?payout=${po.id}&limit=100${after}`); bts.push(...page.data); if (!page.has_more) break; after = `&starting_after=${page.data.at(-1).id}`; }
    out.push({ po, bts });
  }
  return out;
}
export const stripePlugin: IncomePlugin = {
  slug: "stripe-billing", label: "Stripe Payouts",
  async fetchBatches(cred, { clientPluginId }) {
    const data = process.env.PLUGINS_MODE === "live" ? await liveStripe(cred) : mockStripe(`${clientPluginId}:${cred.apiKey ?? ""}`);
    return data.map((d) => normalizeStripe(d.po, d.bts));
  },
};
