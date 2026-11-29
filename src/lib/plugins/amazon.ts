import { createHash } from "crypto";
import { IncomePlugin, NormalizedBatch, NormalizedLine, RevenueCategory, round2 } from "./contract";

/**
 * Amazon SP-API Settlement Reports (GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2).
 * Settlement reports can't be requested or scheduled by us: Amazon generates them on its own cycle, so we only poll getReports.
 * Header row: settlement-id, settlement-start-date, settlement-end-date, deposit-date, total-amount, currency.
 * Detail rows: transaction-type, order-id, amount-type, amount-description, amount, …
 */
export interface AmazonRow { "transaction-type": string; "order-id": string; "amount-type": string; "amount-description": string; amount: string }
export interface AmazonReport { header: { "settlement-id": string; "settlement-start-date": string; "settlement-end-date": string; "deposit-date": string; "total-amount": string; currency: string }; rows: AmazonRow[] }

/** amount-type / amount-description -> revenue_category. Unknown descriptions land in `adjustment` and are reviewed on first occurrence. */
export function mapAmazonRow(r: Pick<AmazonRow, "transaction-type" | "amount-type" | "amount-description">): RevenueCategory {
  const tt = r["transaction-type"], at = r["amount-type"], ad = r["amount-description"];
  if (at === "ItemFees" || /^(commission|fbaperunitfulfillmentfee|fba|referral|shipmentfee|closingfee)/i.test(ad) && at.startsWith("Item")) return "marketplace_fee"; // order-fee-* / shipment-fee-* (referral fee, FBA fee, …)
  if (tt === "Refund" && at === "ItemPrice" && /^principal$/i.test(ad)) return "refund";
  if (at === "ItemPrice" && /^principal$/i.test(ad)) return "gross_sales";
  if (at === "ItemPrice" && /^shipping$/i.test(ad)) return "shipping_income"; // shipment credits
  return "adjustment"; // promotions, storage, reserves, taxes, adjustments, …
}
/** Pure parser: one settlement report -> normalized batch. Header total is carried through untouched so mismatches are detectable. */
export function normalizeAmazon(rep: AmazonReport): NormalizedBatch {
  const lines: NormalizedLine[] = rep.rows.filter((r) => r["amount-type"] && Number(r.amount) !== 0).map((r) => ({ revenueCategory: mapAmazonRow(r), amount: round2(Number(r.amount)), currency: "EUR", description: `${r["amount-type"]} / ${r["amount-description"]}`, sourceRef: r["order-id"] || null, rawType: `${r["transaction-type"]}|${r["amount-type"]}|${r["amount-description"]}` }));
  const eur = rep.header.currency === "EUR";
  return { externalSettlementId: rep.header["settlement-id"], periodStart: rep.header["settlement-start-date"].slice(0, 10), periodEnd: rep.header["settlement-end-date"].slice(0, 10), depositDate: rep.header["deposit-date"].slice(0, 10), totalNetAmount: round2(Number(rep.header["total-amount"])), currency: "EUR", lines, ...(eur ? {} : { integrityError: `non_eur:${rep.header.currency}` }) };
}

// ---- mock SP-API (deterministic, grows over time like Amazon's own settlement cycle) ----
const rng = (seed: string) => { let h = parseInt(createHash("sha1").update(seed).digest("hex").slice(0, 8), 16); return () => ((h = (h * 1664525 + 1013904223) >>> 0) / 4294967296); };
const iso = (d: Date) => d.toISOString().slice(0, 10);
export function mockAmazonReports(seed: string): AmazonReport[] {
  const out: AmazonReport[] = []; const cycle = 14; const today = new Date();
  for (let k = 12; k >= 1; k--) {
    const end = new Date(today.getTime() - (k - 1) * cycle * 864e5 - 3 * 864e5), start = new Date(end.getTime() - cycle * 864e5);
    if (end > today) continue;
    const r = rng(`${seed}:${k}`); const rows: AmazonRow[] = []; const n = 4 + Math.floor(r() * 6); let total = 0;
    const add = (tt: string, oid: string, at: string, ad: string, amt: number) => { amt = round2(amt); total += amt; rows.push({ "transaction-type": tt, "order-id": oid, "amount-type": at, "amount-description": ad, amount: amt.toFixed(2) }); };
    for (let i = 0; i < n; i++) { const oid = `303-${Math.floor(r() * 9e6 + 1e6)}-${Math.floor(r() * 9e6 + 1e6)}`; const price = 20 + r() * 180; add("Order", oid, "ItemPrice", "Principal", price); add("Order", oid, "ItemPrice", "Shipping", 3.9); add("Order", oid, "ItemFees", "Commission", -price * 0.15); add("Order", oid, "ItemFees", "FBAPerUnitFulfillmentFee", -2.9); if (r() < 0.2) add("Order", oid, "Promotion", "Shipping", -3.9); }
    if (r() < 0.45) { const oid = `303-${Math.floor(r() * 9e6 + 1e6)}-0000001`; const price = 25 + r() * 60; add("Refund", oid, "ItemPrice", "Principal", -price); add("Refund", oid, "ItemFees", "Commission", price * 0.15); }
    if (k % 4 === 0) add("other-transaction", "", "other-transaction", "Storage Fee", -(8 + r() * 12)); // a description the first time it is seen -> manual review
    let header = round2(total); if (seed.includes("mismatch") && k === 9) header = round2(header + 12.4); // demo: header total != Σ lines (rule 20)
    out.push({ header: { "settlement-id": String(10_000_000_000 + Math.floor(r() * 1e9) + k), "settlement-start-date": `${iso(start)}T00:00:00+00:00`, "settlement-end-date": `${iso(end)}T00:00:00+00:00`, "deposit-date": `${iso(new Date(end.getTime() + 2 * 864e5))}T00:00:00+00:00`, "total-amount": header.toFixed(2), currency: "EUR" }, rows });
  }
  return out;
}

const LWA = "https://api.amazon.com/auth/o2/token"; const SPAPI = "https://sellingpartnerapi-eu.amazon.com";
/** Live: LWA refresh-token exchange, getReports (DONE settlement reports) -> getReportDocument -> download TSV. Needs LWA_CLIENT_ID / LWA_CLIENT_SECRET. */
async function liveReports(cred: Record<string, string>): Promise<AmazonReport[]> {
  const tok = await (await fetch(LWA, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: cred.refreshToken, client_id: process.env.LWA_CLIENT_ID ?? "", client_secret: process.env.LWA_CLIENT_SECRET ?? "" }) })).json();
  const h = { "x-amz-access-token": tok.access_token };
  const list = await (await fetch(`${SPAPI}/reports/2021-06-30/reports?reportTypes=GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2&processingStatuses=DONE&pageSize=20`, { headers: h })).json();
  const out: AmazonReport[] = [];
  for (const rep of list.reports ?? []) {
    const doc = await (await fetch(`${SPAPI}/reports/2021-06-30/documents/${rep.reportDocumentId}`, { headers: h })).json();
    const text = await (await fetch(doc.url)).text(); const [head, ...rows] = text.trim().split("\n").map((l) => l.split("\t")); const cols = head;
    const recs = rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i] ?? ""]))); const first = recs[0] ?? {};
    out.push({ header: { "settlement-id": first["settlement-id"], "settlement-start-date": first["settlement-start-date"], "settlement-end-date": first["settlement-end-date"], "deposit-date": first["deposit-date"], "total-amount": first["total-amount"], currency: first.currency }, rows: recs.slice(1) as unknown as AmazonRow[] });
  }
  return out;
}

export const amazonPlugin: IncomePlugin = {
  slug: "amazon-settlement", label: "Amazon Settlement Reports",
  async fetchBatches(cred, { clientPluginId }) {
    const reports = process.env.PLUGINS_MODE === "live" ? await liveReports(cred) : mockAmazonReports(`${clientPluginId}:${cred.marketplace ?? ""}:${cred.sellerId ?? ""}`);
    return reports.map(normalizeAmazon);
  },
};
