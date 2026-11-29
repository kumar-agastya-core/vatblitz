// Monthly cross-check pass for OSS classification, using Amazon's VAT Transactions Report (GET_VAT_TRANSACTION_DATA)
// — the "not implemented here yet" monthly confirmation pass that amazon-vat.ts's header comment already flagged as
// the intended next step, now built. Two things changed since that comment was written, both confirmed by
// cross-checking against an independently working reference implementation of this exact report (a different
// developer's already-running Amazon ingestion module, Nov 2026):
//
// 1. The country fields are NOT indirect. The real column names are SALE_DEPART_COUNTRY/DEPARTURE_COUNTRY (ship-from)
//    and SALE_ARRIVAL_COUNTRY/ARRIVAL_COUNTRY (ship-to) — direct shipment countries, same shape VIDR gives us.
//    VAT_CALCULATION_IMPUTATION_COUNTRY is a separate column (which VAT registration Amazon used to compute the
//    rate) and isn't needed for OSS classification. amazon-vat.ts's header comment has been corrected accordingly.
// 2. Critically, this report carries TAX_REPORTING_SCHEME directly: REGULAR / UNION-OSS / CH_VOEC / NON-UNION-OSS.
//    Amazon has already decided the OSS classification for every line in this report — we don't need to infer it
//    from registrations the way classifyOssLine does for the real-time VIDR feed. That's exactly why this module
//    exists: once a month's data lands, it resolves what VIDR left `unclassified`, and flags any line where our
//    real-time classifier's guess disagrees with what Amazon itself reports (same "cross-check, don't trust
//    blindly" pattern already used for Settlement Reports vs. the Finances API, and FBA inventory vs. registrations
//    on file).
//
// Known real-world risk (confirmed by the same reference implementation's project notes, dated 22 Nov 2026): Amazon
// has refused this report via the API for at least one real seller account despite correct role setup, forcing a
// manual Seller-Central download + import as the only working path. The parser below is intentionally decoupled
// from the live-fetch function so the exact same parsing logic can later back a manual-upload entry point without
// any changes to this file — only `liveMonthlyVatTransactions` would need bypassing. That manual-import path isn't
// wired up yet (would need a small table to persist an uploaded month's rows across sync cycles); flagged here
// rather than silently assumed away.
//
// This report also can't be requested before the 3rd of a calendar month for that month's data (a hard FATAL from
// Amazon otherwise) — which is exactly why it was correctly rejected as the real-time path and is used here only
// for the most recently completed calendar month, which is always safely requestable.

import { createHash } from "crypto";
import type { OssClassification } from "./contract";
import { EU_COUNTRIES, type VatRegistrationFact } from "./eu-vat";

export type VatReportingScheme = "REGULAR" | "UNION-OSS" | "CH_VOEC" | "NON-UNION-OSS" | string;

export interface VatTransactionLine {
  activityTransactionId: string; // SALE/REFUND rows: this is the Amazon order id in practice (unverified against a live account — flagged, not assumed silently)
  transactionEventId?: string;
  transactionType: string; // SALE, REFUND, RETURN, FC_TRANSFER, INBOUND, INVOICE, CREDIT_NOTE
  sku?: string; asin?: string;
  qty: number;
  netAmount: number; vatAmount: number; grossAmount: number;
  vatRatePercent: number | null;
  currency?: string;
  departCountry: string | null; // SALE_DEPART_COUNTRY / DEPARTURE_COUNTRY — ship-from, direct
  arrivalCountry: string | null; // SALE_ARRIVAL_COUNTRY / ARRIVAL_COUNTRY — ship-to, direct
  scheme: VatReportingScheme | null; // TAX_REPORTING_SCHEME
  buyerVatNumber: string | null;
  taxDate: string | null; // TAX_CALCULATION_DATE, ISO yyyy-mm-dd
}

const num = (s: string | undefined) => { const n = Number((s ?? "").trim()); return Number.isFinite(n) ? n : 0; };
const isoDate = (s: string | undefined): string | null => {
  if (!s) return null;
  const m = String(s).match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : null;
};

/** Parses GET_VAT_TRANSACTION_DATA's flat file (tab- or comma-delimited, header row first) into VatTransactionLine[].
 *  Column names cross-checked against a working reference import of this exact report; unmapped columns are ignored
 *  rather than guessed, same convention as every other parser in this codebase. */
export function parseVatTransactionReport(text: string): VatTransactionLine[] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split("\n", 1)[0];
  const delim = firstLine.split("\t").length > 5 ? "\t" : ",";
  const [header, ...rows] = clean.trim().split("\n").map((l) => l.split(delim).map((c) => c.trim().replace(/^"|"$/g, "")));
  const idx = (name: string) => header.indexOf(name);
  const get = (cols: string[], ...names: string[]) => { for (const n of names) { const i = idx(n); if (i >= 0 && cols[i] !== "") return cols[i]; } return undefined; };
  return rows.filter((cols) => cols.length >= 3).map((cols) => {
    const vatRateRaw = get(cols, "PRICE_OF_ITEMS_VAT_RATE_PERCENT");
    return {
      activityTransactionId: get(cols, "ACTIVITY_TRANSACTION_ID") ?? "",
      transactionEventId: get(cols, "TRANSACTION_EVENT_ID"),
      transactionType: get(cols, "TRANSACTION_TYPE") ?? "",
      sku: get(cols, "SELLER_SKU"), asin: get(cols, "ASIN"),
      qty: num(get(cols, "QTY")),
      netAmount: num(get(cols, "TOTAL_ACTIVITY_VALUE_AMT_VAT_EXCL")),
      vatAmount: num(get(cols, "TOTAL_ACTIVITY_VALUE_VAT_AMT")),
      grossAmount: num(get(cols, "TOTAL_ACTIVITY_VALUE_AMT_VAT_INCL")),
      vatRatePercent: vatRateRaw === undefined ? null : num(vatRateRaw),
      currency: get(cols, "TRANSACTION_CURRENCY_CODE"),
      departCountry: get(cols, "SALE_DEPART_COUNTRY", "DEPARTURE_COUNTRY") ?? null,
      arrivalCountry: get(cols, "SALE_ARRIVAL_COUNTRY", "ARRIVAL_COUNTRY") ?? null,
      scheme: get(cols, "TAX_REPORTING_SCHEME") ?? null,
      buyerVatNumber: get(cols, "BUYER_VAT_NUMBER") ?? null,
      taxDate: isoDate(get(cols, "TAX_CALCULATION_DATE")),
    };
  }).filter((l) => l.activityTransactionId);
}

export interface VatTransactionCrossCheck { ossClassification: OssClassification; classificationNote?: string }
/** Resolves a line's classification directly from Amazon's own scheme field — never re-derives it from registrations
 *  the way classifyOssLine does, because Amazon has already made this determination with more context (the seller's
 *  actual VAT registrations on file with Amazon) than our own VatRegistration table may have. REGULAR with matching
 *  depart/arrival is domestic; REGULAR with differing countries means Amazon applied a local (non-OSS) registration
 *  in the arrival country — i.e. the Pan-EU local-filing case; UNION-OSS is OSS-reportable (B2B already excluded by
 *  the caller checking buyerVatNumber first); CH_VOEC/NON-UNION-OSS are non-EU-import schemes this system doesn't
 *  handle yet and are surfaced for manual review rather than silently dropped or guessed at. */
export function classifyFromVatTransaction(line: VatTransactionLine): VatTransactionCrossCheck {
  if (line.buyerVatNumber) return { ossClassification: "b2b_excluded", classificationNote: "b2b_excluded" };
  if (!line.scheme) return { ossClassification: "unclassified", classificationNote: "vat_transaction_no_scheme" };
  if (line.scheme === "REGULAR") {
    if (line.departCountry && line.arrivalCountry && line.departCountry === line.arrivalCountry) return { ossClassification: "domestic" };
    return { ossClassification: "local_registration_required", classificationNote: line.arrivalCountry ? `local_registration_required:${line.arrivalCountry}` : undefined };
  }
  if (line.scheme === "UNION-OSS") return { ossClassification: "oss_reportable" };
  return { ossClassification: "unclassified", classificationNote: `vat_transaction_unhandled_scheme:${line.scheme}` };
}

/** True when the line's arrival country isn't one classifyOssLine would even consider EU/OSS scope — used to decide
 *  whether a scheme/classification disagreement between VIDR and this report is worth flagging, vs. just a non-EU
 *  marketplace this system never claimed to handle. */
export const inEuScope = (line: VatTransactionLine) => !!line.arrivalCountry && EU_COUNTRIES.has(line.arrivalCountry);

// ---- live fetch: createReport (reportType GET_VAT_TRANSACTION_DATA, DE marketplace covers all EU marketplaces) ->
// poll -> getReportDocument -> download. Same LWA/poll/download shape as amazon-fba-inventory.ts's
// liveAfnInventoryByCountry — kept consistent rather than reinvented. Only ever requests the most recently
// completed calendar month: Amazon hard-rejects a request for the current month before its 3rd day, and since this
// is a monthly confirmation pass (not the real-time path — that's VIDR), there's no reason to ever ask for anything
// less safely requestable than "last month."
const LWA = "https://api.amazon.com/auth/o2/token"; const SPAPI = "https://sellingpartnerapi-eu.amazon.com";
const REPORT_TYPE = "GET_VAT_TRANSACTION_DATA";
export function lastCompletedMonthRange(now = new Date()): { from: string; to: string; label: string } {
  const firstOfThisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 1);
  const firstOfPrevMonth = new Date(Date.UTC(lastOfPrevMonth.getUTCFullYear(), lastOfPrevMonth.getUTCMonth(), 1));
  const label = `${firstOfPrevMonth.getUTCFullYear()}-${String(firstOfPrevMonth.getUTCMonth() + 1).padStart(2, "0")}`;
  return { from: firstOfPrevMonth.toISOString(), to: new Date(lastOfPrevMonth.getTime() + 86399999).toISOString(), label };
}
async function waitForReport(reportId: string, h: Record<string, string>, maxWaitMs = 6 * 60_000): Promise<string | null> {
  const start = Date.now(); let delay = 5_000;
  while (true) {
    const rep = await (await fetch(`${SPAPI}/reports/2021-06-30/reports/${reportId}`, { headers: h })).json();
    if (rep.processingStatus === "DONE") { if (!rep.reportDocumentId) throw new Error(`liveMonthlyVatTransactions: report ${reportId} is DONE but has no reportDocumentId`); return rep.reportDocumentId; }
    if (rep.processingStatus === "DONE_NO_DATA") return null;
    if (rep.processingStatus === "CANCELLED" || rep.processingStatus === "FATAL") throw new Error(`liveMonthlyVatTransactions: report ${reportId} ended with status ${rep.processingStatus} — often means the app lacks the restricted tax-reports role, or Amazon has refused this report type for this account (seen in practice; a manual Seller Central export + import may be the only working path)`);
    if (Date.now() - start > maxWaitMs) throw new Error(`liveMonthlyVatTransactions: report ${reportId} still ${rep.processingStatus} after ${maxWaitMs}ms`);
    await new Promise((r) => setTimeout(r, delay)); delay = Math.min(delay * 1.5, 30_000);
  }
}
export async function liveMonthlyVatTransactions(cred: Record<string, string>): Promise<VatTransactionLine[]> {
  const tok = await (await fetch(LWA, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: cred.refreshToken, client_id: process.env.LWA_CLIENT_ID ?? "", client_secret: process.env.LWA_CLIENT_SECRET ?? "" }) })).json();
  const h = { "x-amz-access-token": tok.access_token, "content-type": "application/json" };
  const marketplaceIds = (cred.marketplaceIds ?? cred.marketplace ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!marketplaceIds.length) throw new Error("liveMonthlyVatTransactions: no marketplaceIds on this ClientPlugin's credentials");
  const { from, to } = lastCompletedMonthRange();
  const create = await (await fetch(`${SPAPI}/reports/2021-06-30/reports`, { method: "POST", headers: h, body: JSON.stringify({ reportType: REPORT_TYPE, marketplaceIds, dataStartTime: from, dataEndTime: to }) })).json();
  if (!create.reportId) throw new Error(`liveMonthlyVatTransactions: createReport did not return a reportId (${JSON.stringify(create)})`);
  const reportDocumentId = await waitForReport(create.reportId, h);
  if (!reportDocumentId) return [];
  const doc = await (await fetch(`${SPAPI}/reports/2021-06-30/documents/${reportDocumentId}`, { headers: h })).json();
  const body = await (await fetch(doc.url)).arrayBuffer();
  const buf = Buffer.from(body);
  const gunzipped = String(doc.compressionAlgorithm ?? "").toUpperCase() === "GZIP" ? (await import("zlib")).gunzipSync(buf) : buf;
  return parseVatTransactionReport(gunzipped.toString("utf-8"));
}

// ---- mock (same deterministic rng convention as the rest of the plugin files) ----
const rng = (seed: string) => { let h = parseInt(createHash("sha1").update(seed).digest("hex").slice(0, 8), 16); return () => ((h = (h * 1664525 + 1013904223) >>> 0) / 4294967296); };
const EU_LIST = Array.from(EU_COUNTRIES);
/** Builds plausible rows keyed by the same order ids a caller already has from Finances mock transactions, so the
 *  cross-check pass can be exercised in mock mode against the same orders VIDR mocked, same convention as
 *  mockVidrRowsFor in amazon-vat.ts. */
export function mockVatTransactionsFor(seed: string, orderIds: string[]): VatTransactionLine[] {
  const r = rng(seed);
  return orderIds.map((orderId) => {
    const crossBorder = r() < 0.3;
    const arrivalCountry = crossBorder ? EU_LIST[Math.floor(r() * EU_LIST.length)] : "DE";
    const isB2B = r() < 0.08;
    return {
      activityTransactionId: orderId, transactionType: "SALE", qty: 1,
      netAmount: 0, vatAmount: 0, grossAmount: 0, vatRatePercent: arrivalCountry === "DE" ? 19 : null,
      currency: "EUR", departCountry: "DE", arrivalCountry,
      scheme: isB2B ? "REGULAR" : crossBorder ? "UNION-OSS" : "REGULAR",
      buyerVatNumber: isB2B ? `${arrivalCountry}${Math.floor(100000000 + r() * 800000000)}` : null,
      taxDate: null,
    };
  });
}
