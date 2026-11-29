// FBA warehouse-country auto-detection (GET_AFN_INVENTORY_DATA_BY_COUNTRY) — the accuracy upgrade over every
// AccountOne/Taxdoo-style competitor in the earlier research: instead of only trusting whatever VatRegistration rows
// the client declared at onboarding, we cross-check them against Amazon's own daily per-country inventory snapshot.
// A declared registration with no matching stock isn't flagged (stock moves, registrations often outlive it) — but
// DETECTED stock in a country with no matching registration is exactly the compliance gap this whole plugin exists
// to catch (the "historical compliance gap" risk noted earlier: sellers who ran Pan-EU without registering locally).
//
// This report is a plain (non-restricted) FBA report — no buyer PII, no Restricted Data Token needed, unlike the
// VIDR reports in amazon-vat.ts. Available only for FBA sellers on EU marketplaces, country field is direct (no
// fulfillment-center-code-to-country guesswork required, unlike GET_LEDGER_DETAIL_VIEW_DATA's FulfillmentCenter id).

import { createHash } from "crypto";
import { gunzipSync } from "zlib";
import type { VatRegistrationFact } from "./eu-vat";

export interface AfnInventoryByCountryRow { sellerSku: string; asin?: string; country: string; quantityForLocalFulfillment: number }

const COLUMNS: Record<string, keyof AfnInventoryByCountryRow> = { "seller-sku": "sellerSku", asin: "asin", country: "country", "quantity-for-local-fulfillment": "quantityForLocalFulfillment" };

export function parseAfnInventoryByCountry(text: string): AfnInventoryByCountryRow[] {
  const [header, ...rows] = text.trim().split("\n").map((l) => l.split("\t"));
  return rows.map((cols) => {
    const row: Partial<AfnInventoryByCountryRow> = {};
    header.forEach((h, i) => { const key = COLUMNS[h.trim()]; if (!key) return; const raw = cols[i] ?? ""; (row as any)[key] = key === "quantityForLocalFulfillment" ? Number(raw || 0) : raw.trim(); });
    return row as AfnInventoryByCountryRow;
  }).filter((r) => r.country);
}

/** Countries where stock is currently held (qty > 0), from one snapshot. Call this periodically (daily, matching
 *  the report's own update cadence) and keep the raw snapshots — a single point-in-time call can't tell you about
 *  stock that was there last month and has since sold through or been removed, only a history of snapshots can. */
export function detectWarehouseCountries(rows: AfnInventoryByCountryRow[]): string[] {
  return Array.from(new Set(rows.filter((r) => r.quantityForLocalFulfillment > 0).map((r) => r.country)));
}

export interface WarehouseGap { country: string; detectedAt: Date; code: string }
/** The actual cross-check: a country with detected stock but no active domestic/local_fba registration covering
 *  `asOf` is a real compliance gap — raised here as data, not silently absorbed; the caller (job handler) is
 *  expected to turn each returned gap into an Exception, same severity-tagged pattern as flagStaleUnmatched. */
export function reconcileWarehouseCountries(detected: string[], registrations: VatRegistrationFact[], asOf: Date): WarehouseGap[] {
  const covered = new Set(registrations.filter((r) => r.effectiveFrom <= asOf && (!r.effectiveTo || r.effectiveTo >= asOf) && (r.type === "domestic" || r.type === "local_fba")).map((r) => r.country));
  return detected.filter((c) => !covered.has(c)).map((country) => ({ country, detectedAt: asOf, code: `fba_stock_unregistered:${country}` }));
}

// ---- mock (same deterministic rng convention as the other plugin files) ----
const rng = (seed: string) => { let h = parseInt(createHash("sha1").update(seed).digest("hex").slice(0, 8), 16); return () => ((h = (h * 1664525 + 1013904223) >>> 0) / 4294967296); };
/** Deliberately includes one country the mock client almost certainly *won't* have registered (PL), so
 *  reconcileWarehouseCountries has something real to catch in tests rather than always coming back clean. */
export function mockAfnInventoryByCountry(seed: string): AfnInventoryByCountryRow[] {
  const r = rng(seed);
  const rows: AfnInventoryByCountryRow[] = [];
  const countries = ["DE", "FR", "PL"];
  for (let i = 0; i < 6; i++) for (const c of countries) if (r() < 0.8) rows.push({ sellerSku: `SKU-${1000 + i}`, country: c, quantityForLocalFulfillment: Math.floor(r() * 200) });
  return rows;
}

// ---- live fetch: plain (non-restricted) FBA report, no RDT needed — unlike the VIDR reports in amazon-vat.ts, which
// still need the Restricted Data Token flow before they can go live. This report has to be *requested*: unlike
// Settlement Reports (which Amazon generates on its own cycle and we only poll getReports for), AFN inventory is an
// on-demand report, so the flow is createReport -> poll getReport until DONE -> getReportDocument -> download
// (gunzip if Amazon compressed it) -> parse. Same LWA token exchange as amazon.ts's liveReports and
// amazon-finances.ts's liveTransactionsSince — intentionally identical, not reinvented.
const LWA = "https://api.amazon.com/auth/o2/token"; const SPAPI = "https://sellingpartnerapi-eu.amazon.com";
const REPORT_TYPE = "GET_AFN_INVENTORY_DATA_BY_COUNTRY";
async function lwaAccessToken(cred: Record<string, string>): Promise<string> {
  const tok = await (await fetch(LWA, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: cred.refreshToken, client_id: process.env.LWA_CLIENT_ID ?? "", client_secret: process.env.LWA_CLIENT_SECRET ?? "" }) })).json();
  return tok.access_token;
}
/** Polls getReport until a terminal status, with capped exponential backoff. Amazon regularly takes well over a
 *  minute to process this report, so a single immediate check (the mistake that's easy to make here) would almost
 *  always come back IN_QUEUE/IN_PROGRESS and look like failure — this is a genuine poll loop, not a formality. */
// Returns null (not a thrown error) for DONE_NO_DATA — a real, documented terminal status meaning Amazon has no
// rows for this report right now (e.g. no FBA stock anywhere), distinct from DONE. Missing this case previously
// meant a seller with zero FBA stock would poll for the full maxWaitMs and then fail with a misleading
// "still IN_PROGRESS" error instead of correctly coming back empty (cross-checked against a working reference
// implementation of this exact poll loop, which treats DONE_NO_DATA as its own terminal case).
async function waitForReport(reportId: string, h: Record<string, string>, maxWaitMs = 5 * 60_000): Promise<string | null> {
  const start = Date.now();
  let delay = 5_000;
  while (true) {
    const rep = await (await fetch(`${SPAPI}/reports/2021-06-30/reports/${reportId}`, { headers: h })).json();
    if (rep.processingStatus === "DONE") {
      if (!rep.reportDocumentId) throw new Error(`liveAfnInventoryByCountry: report ${reportId} is DONE but has no reportDocumentId`);
      return rep.reportDocumentId;
    }
    if (rep.processingStatus === "DONE_NO_DATA") return null;
    if (rep.processingStatus === "CANCELLED" || rep.processingStatus === "FATAL") throw new Error(`liveAfnInventoryByCountry: report ${reportId} ended with status ${rep.processingStatus}`);
    if (Date.now() - start > maxWaitMs) throw new Error(`liveAfnInventoryByCountry: report ${reportId} still ${rep.processingStatus} after ${maxWaitMs}ms`);
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.5, 30_000);
  }
}
export async function liveAfnInventoryByCountry(cred: Record<string, string>): Promise<AfnInventoryByCountryRow[]> {
  const token = await lwaAccessToken(cred);
  const h = { "x-amz-access-token": token, "content-type": "application/json" };
  const marketplaceIds = (cred.marketplaceIds ?? cred.marketplace ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!marketplaceIds.length) throw new Error("liveAfnInventoryByCountry: no marketplaceIds on this ClientPlugin's credentials");
  const create = await (await fetch(`${SPAPI}/reports/2021-06-30/reports`, { method: "POST", headers: h, body: JSON.stringify({ reportType: REPORT_TYPE, marketplaceIds }) })).json();
  if (!create.reportId) throw new Error(`liveAfnInventoryByCountry: createReport did not return a reportId (${JSON.stringify(create)})`);
  const reportDocumentId = await waitForReport(create.reportId, h);
  if (!reportDocumentId) return []; // DONE_NO_DATA: genuinely no FBA stock anywhere right now, not a failure
  const doc = await (await fetch(`${SPAPI}/reports/2021-06-30/documents/${reportDocumentId}`, { headers: h })).json();
  const body = await (await fetch(doc.url)).arrayBuffer();
  const text = (String(doc.compressionAlgorithm ?? "").toUpperCase() === "GZIP" ? gunzipSync(Buffer.from(body)) : Buffer.from(body)).toString("utf-8");
  return parseAfnInventoryByCountry(text);
}
