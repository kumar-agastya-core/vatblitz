// DB-aware orchestration for the Amazon OSS pipeline. Kept separate from src/lib/plugins/* on purpose: everything
// in plugins/ is pure (no `db` import, no app-specific i18n) so it can be unit-tested and reasoned about without a
// database; this file is the one place that wires that pure logic to real client data (VAT registrations on file,
// exceptions, persisted classification) — same split your codebase already uses between plugins/*.ts and
// sync/plugin-push.ts.
import { db } from "../db";
import { desc, ensureException } from "./engine";
import type { NormalizedBatch, NormalizedLine, VatRegistrationFact } from "../plugins";
import { enrichBatchesWithVat, mockVidrRowsFor, liveVidrRows, explainOssNote } from "../plugins";
import { mockAfnInventoryByCountry, liveAfnInventoryByCountry, detectWarehouseCountries, reconcileWarehouseCountries } from "../plugins";
import { mockVatTransactionsFor, liveMonthlyVatTransactions, classifyFromVatTransaction, inEuScope, lastCompletedMonthRange, type VatTransactionLine } from "../plugins";

async function loadRegistrations(clientId: string): Promise<VatRegistrationFact[]> {
  const rows = await db.vatRegistration.findMany({ where: { clientId } });
  return rows.map((r) => ({ country: r.country, type: r.type as VatRegistrationFact["type"], effectiveFrom: r.effectiveFrom, effectiveTo: r.effectiveTo }));
}

/** Pulls VIDR rows for the orders referenced in `batches`. Mock mode fabricates plausible ones (same deterministic
 *  seed convention as the rest of the plugin mocks); live mode calls liveVidrRows, which currently throws (the RDT
 *  wiring isn't built yet) — caught here rather than crashing ingestion, so a transaction still gets ingested and
 *  simply stays `unclassified` with a clear code until that wiring exists, instead of the whole poll failing. */
async function loadVidrRows(cred: Record<string, string>, clientPluginId: string, batches: NormalizedBatch[]) {
  const orderIds = Array.from(new Set(batches.flatMap((b) => b.lines.map((l) => l.sourceRef)).filter((x): x is string => !!x)));
  if (process.env.PLUGINS_MODE !== "live") {
    const skuByOrder = new Map<string, string>();
    for (const b of batches) for (const l of b.lines) { const m = l.description.match(/SKU-[A-Za-z0-9]+/); if (m && l.sourceRef) skuByOrder.set(l.sourceRef, m[0]); }
    return mockVidrRowsFor(clientPluginId, orderIds, skuByOrder);
  }
  try { return await liveVidrRows(cred); } catch { return []; }
}

/** Monthly cross-check pass (see amazon-vat-transactions.ts): pulls GET_VAT_TRANSACTION_DATA for the most recently
 *  completed calendar month and returns it keyed by activityTransactionId. Throttled to once per calendar month per
 *  client in live mode — this report has its own API usage limits and re-requesting it every poll cycle (which can
 *  run every few minutes) would both waste quota and risk tripping Amazon's rate limiting. The throttle has no
 *  dedicated schema field (avoiding yet another migration for this pass); it reuses the existing Exception table as
 *  an audit marker, created pre-resolved so it never shows up as something a bookkeeper needs to act on — only its
 *  existence matters, as a "have we already pulled this month" flag. */
async function loadMonthlyVatTransactions(clientId: string, cred: Record<string, string>, clientPluginId: string, orderIds: string[]): Promise<Map<string, VatTransactionLine>> {
  const byId = new Map<string, VatTransactionLine>();
  if (process.env.PLUGINS_MODE !== "live") {
    for (const l of mockVatTransactionsFor(clientPluginId, orderIds)) byId.set(l.activityTransactionId, l);
    return byId;
  }
  const { label } = lastCompletedMonthRange();
  const marker = `vat-transaction-pulled/${clientId}:${label}`;
  const already = await db.exception.findFirst({ where: { clientId, sourceRecordRef: marker } });
  if (already || new Date().getUTCDate() < 3) return byId; // not yet pulled this cycle, or Amazon won't allow the request yet
  try {
    const lines = await liveMonthlyVatTransactions(cred);
    for (const l of lines) byId.set(l.activityTransactionId, l);
    await db.exception.create({ data: { clientId, type: "data_completeness", severity: "low", description: desc("Monatlicher Amazon-USt-Transaktionsbericht für {m} abgerufen (Cross-Check-Durchlauf)", { m: label }), sourceRecordRef: marker, resolvedAt: new Date(), resolutionNote: "pulled" } });
  } catch (e) {
    await ensureException(clientId, "data_completeness", "medium", desc("Monatlicher Amazon-USt-Transaktionsbericht für {m} konnte nicht abgerufen werden ({err}) – Cross-Check basiert diesen Monat nur auf dem Echtzeit-Feed", { m: label, err: String((e as Error).message).slice(0, 200) }), `vat-transaction-fetch-failed/${clientId}:${label}`);
  }
  return byId;
}

/** The one function pollPlugin (plugin-push.ts) calls for the amazon-finances plugin specifically, before
 *  persisting. Enriches lines with country/VAT/B2B data, classifies each via classifyOssLine, cross-checks FBA
 *  warehouse countries against what's on file, and raises Exceptions for anything that needs a human — never
 *  silently. Returns the same NormalizedBatch[] shape, OSS fields populated, ready to persist as-is. */
export async function enrichAmazonFinancesBatches(clientId: string, clientPluginId: string, cred: Record<string, string>, batches: NormalizedBatch[]): Promise<NormalizedBatch[]> {
  const registrations = await loadRegistrations(clientId);
  const vidrRows = await loadVidrRows(cred, clientPluginId, batches);
  const enriched = enrichBatchesWithVat(batches, vidrRows, registrations);

  // Monthly cross-check (GET_VAT_TRANSACTION_DATA, see amazon-vat-transactions.ts): resolves lines VIDR left
  // `unclassified` using Amazon's own TAX_REPORTING_SCHEME field directly — no inference needed, Amazon has already
  // decided — and flags a disagreement when VIDR already classified a line differently. Same "cross-check, don't
  // trust blindly" pattern as Settlement Reports vs. the Finances API, and FBA inventory vs. registrations on file.
  const orderIdsForVatCheck = Array.from(new Set(enriched.flatMap((b) => b.lines.map((l) => l.sourceRef)).filter((x): x is string => !!x)));
  const vatTxById = await loadMonthlyVatTransactions(clientId, cred, clientPluginId, orderIdsForVatCheck);
  for (const b of enriched) {
    for (let i = 0; i < b.lines.length; i++) {
      const l = b.lines[i];
      if (!l.sourceRef) continue;
      const row = vatTxById.get(l.sourceRef);
      if (!row) continue;
      const cc = classifyFromVatTransaction(row);
      if (l.ossClassification === "unclassified" || l.ossClassification == null) {
        b.lines[i] = { ...l, ossClassification: cc.ossClassification, classificationConfidence: "auto", classificationNote: cc.classificationNote };
      } else if (inEuScope(row) && cc.ossClassification !== l.ossClassification) {
        await ensureException(clientId, "low_confidence_classification", "medium", desc("Abweichung zwischen Echtzeit-Klassifizierung ({ours}) und dem monatlichen USt-Transaktionsbericht ({amazon}) für Bestellung {order} – bitte prüfen", { ours: String(l.ossClassification), amazon: String(cc.ossClassification), order: l.sourceRef }), `vat-transaction-mismatch/${clientPluginId}:${l.sourceRef}:${l.rawType}`);
      }
    }
  }

  // Warehouse cross-check: detected-but-unregistered stock is the concrete compliance-gap case this plugin exists
  // to catch (see earlier research on historical Pan-EU/FBA registration gaps) — raised as a dedicated exception
  // type, and recorded as a `source: "amazon_inventory_detected"` VatRegistration row so the review page can show
  // "Amazon says you have stock here" distinctly from "you told us you're registered here," without conflating them.
  let invRows: Awaited<ReturnType<typeof mockAfnInventoryByCountry>>;
  if (process.env.PLUGINS_MODE === "live") {
    try { invRows = await liveAfnInventoryByCountry(cred); }
    catch { invRows = []; await ensureException(clientId, "data_completeness", "medium", desc("FBA-Lagerbestand konnte nicht automatisch geprüft werden (Live-Abruf noch nicht angebunden) – Compliance-Prüfung basiert aktuell nur auf hinterlegten Registrierungen"), `fba-inventory-live-unwired/${clientPluginId}`); }
  } else invRows = mockAfnInventoryByCountry(clientPluginId);
  const detected = detectWarehouseCountries(invRows);
  const asOf = new Date();
  for (const gap of reconcileWarehouseCountries(detected, registrations, asOf)) {
    const t = explainOssNote(gap.code);
    if (t) await ensureException(clientId, "vat_registration_gap", "high", desc(t.template, t.params), `vat-registration-gap/${clientId}:${gap.country}`);
  }
  for (const country of detected) {
    const exists = await db.vatRegistration.findFirst({ where: { clientId, country, source: "amazon_inventory_detected" } });
    if (!exists) await db.vatRegistration.create({ data: { clientId, country, type: "local_fba", effectiveFrom: asOf, source: "amazon_inventory_detected" } });
  }

  // Unresolved line-level classifications become low-confidence-classification exceptions, deduped per order+rawType
  // so a repeated poll of the same still-unresolved line doesn't create a new exception every cycle.
  for (const b of enriched) for (const l of b.lines) {
    if (l.ossClassification === "unclassified" && l.classificationNote) {
      const t = explainOssNote(l.classificationNote);
      if (t) await ensureException(clientId, "low_confidence_classification", "medium", desc(t.template, t.params), `oss-line/${clientPluginId}:${l.sourceRef ?? "?"}:${l.rawType}`);
    }
  }
  return enriched;
}

/** For the review page: current OSS classification state across all of a client's Amazon lines, grouped the way a
 *  human reviewing it would want — by classification, so "what's left to resolve" is immediately visible. */
export async function ossReviewSummary(clientId: string) {
  const lines = await db.pluginSettlementLine.findMany({ where: { batch: { clientId, clientPlugin: { plugin: { slug: "amazon-finances-de" } } } }, include: { batch: true } });
  const byClass = new Map<string, { count: number; netAmount: number }>();
  for (const l of lines) {
    const k = l.ossClassification ?? "unclassified";
    const cur = byClass.get(k) ?? { count: 0, netAmount: 0 };
    cur.count++; cur.netAmount += Number(l.amount); byClass.set(k, cur);
  }
  const unresolved = lines.filter((l) => l.ossClassification === "unclassified" || l.ossClassification == null);
  return { byClassification: Object.fromEntries(byClass), totalLines: lines.length, unresolvedCount: unresolved.length, readyToGenerate: unresolved.length === 0 && lines.length > 0 };
}

function r2(n: number): number { return Math.round(n * 100) / 100; }

/** Period start -> "YYYY-QN", for grouping into OSS-return quarters. */
function quarterOf(period: Date): string {
  const y = period.getUTCFullYear();
  const q = Math.floor(period.getUTCMonth() / 3) + 1;
  return `${y}-Q${q}`;
}

/** Monthly revenue/expense trend — shared shape across every plugin dashboard (Amazon DE/US, and the delivery-
 *  platform plugins added later), since the underlying PluginSettlementLine rows already carry the same
 *  revenueCategory breakdown regardless of source. The frontend derives quarterly/annual views by rolling these
 *  months up client-side rather than this needing a separate query per granularity.
 *  tips/processorFees are additive fields (not read by the existing Amazon DE/US pages, which only look at the
 *  keys they already know) — added for the delivery-platform plugins, which are the first to emit either category. */
export function monthlyTotals(lines: { batch: { periodStart: Date }; revenueCategory: string; amount: unknown }[]) {
  const monthlyMap = new Map<string, { grossSales: number; refunds: number; marketplaceFees: number; processorFees: number; shippingIncome: number; tips: number; adjustments: number; net: number }>();
  for (const l of lines) {
    const period = l.batch.periodStart;
    const month = `${period.getUTCFullYear()}-${String(period.getUTCMonth() + 1).padStart(2, "0")}`;
    const cur = monthlyMap.get(month) ?? { grossSales: 0, refunds: 0, marketplaceFees: 0, processorFees: 0, shippingIncome: 0, tips: 0, adjustments: 0, net: 0 };
    const amount = Number(l.amount);
    switch (l.revenueCategory) {
      case "gross_sales": cur.grossSales += amount; break;
      case "refund": cur.refunds += amount; break;
      case "marketplace_fee": cur.marketplaceFees += amount; break;
      case "processor_fee": cur.processorFees += amount; break;
      case "shipping_income": cur.shippingIncome += amount; break;
      case "tip": cur.tips += amount; break;
      default: cur.adjustments += amount; break;
    }
    cur.net += amount;
    monthlyMap.set(month, cur);
  }
  return Array.from(monthlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({ month, grossSales: r2(v.grossSales), refunds: r2(v.refunds), marketplaceFees: r2(v.marketplaceFees), processorFees: r2(v.processorFees), shippingIncome: r2(v.shippingIncome), tips: r2(v.tips), adjustments: r2(v.adjustments), net: r2(v.net) }));
}

/** Lifetime-to-date KPI blocks for the plugin's dashboard header: total revenue, total expenses (fees), total
 *  refunds, total tips, and net — the "application, not extension" summary the client-side period filter narrows
 *  down from. totalTips is additive (see monthlyTotals above) — tips also count toward totalRevenue (it's real
 *  money the business received), callers that don't care about the breakout can ignore totalTips entirely. */
export function kpiTotals(lines: { revenueCategory: string; amount: unknown }[]) {
  let totalRevenue = 0, totalRefunds = 0, totalExpenses = 0, totalTips = 0, totalAdjustments = 0, net = 0;
  for (const l of lines) {
    const amount = Number(l.amount);
    net += amount;
    switch (l.revenueCategory) {
      case "gross_sales": case "shipping_income": totalRevenue += amount; break;
      case "tip": totalRevenue += amount; totalTips += amount; break;
      case "refund": totalRefunds += amount; break;
      case "marketplace_fee": case "processor_fee": totalExpenses += amount; break;
      default: totalAdjustments += amount; break;
    }
  }
  return { totalRevenue: r2(totalRevenue), totalRefunds: r2(totalRefunds), totalExpenses: r2(totalExpenses), totalTips: r2(totalTips), totalAdjustments: r2(totalAdjustments), net: r2(net), lineCount: lines.length };
}

/** Analytics for the OSS tab: monthly sales/VAT trend, sales-by-country breakdown, and a live (ungated) preview of
 *  the OSS quarterly matrix — same reporting shape the Selora reference tool exposes (overview/salesByCountry/oss),
 *  but read directly off PluginSettlementLine rather than requiring full classification first like /oss/generate
 *  does, so a bookkeeper can see trends and gaps while review is still in progress. */
export async function ossAnalytics(clientId: string) {
  const lines = await db.pluginSettlementLine.findMany({
    where: { batch: { clientId, clientPlugin: { plugin: { slug: "amazon-finances-de" } } } },
    include: { batch: true },
  });

  const kpis = kpiTotals(lines);
  const monthly = monthlyTotals(lines);

  const byCountryMap = new Map<string, { country: string; vatRate: number | null; classification: string | null; net: number; vat: number; count: number }>();
  for (const l of lines) {
    if (l.revenueCategory !== "gross_sales" && l.revenueCategory !== "refund") continue;
    const country = l.countryOfConsumption ?? "?";
    const vatRate = l.vatRate != null ? Number(l.vatRate) : null;
    const key = `${country}|${vatRate ?? "?"}|${l.ossClassification ?? "unclassified"}`;
    const cur = byCountryMap.get(key) ?? { country, vatRate, classification: l.ossClassification, net: 0, vat: 0, count: 0 };
    cur.net += Number(l.amount);
    cur.vat += l.vatAmount != null ? Number(l.vatAmount) : 0;
    cur.count++;
    byCountryMap.set(key, cur);
  }
  const byCountry = Array.from(byCountryMap.values())
    .map((v) => ({ ...v, net: r2(v.net), vat: r2(v.vat) }))
    .sort((a, b) => a.country.localeCompare(b.country) || (b.net - a.net));

  const ossMatrixMap = new Map<string, { quarter: string; country: string; vatRate: number | null; net: number; vat: number; count: number }>();
  for (const l of lines) {
    if (l.ossClassification !== "oss_reportable") continue;
    const quarter = quarterOf(l.batch.periodStart);
    const country = l.countryOfConsumption ?? "?";
    const vatRate = l.vatRate != null ? Number(l.vatRate) : null;
    const key = `${quarter}|${country}|${vatRate ?? "?"}`;
    const cur = ossMatrixMap.get(key) ?? { quarter, country, vatRate, net: 0, vat: 0, count: 0 };
    cur.net += Number(l.amount);
    cur.vat += l.vatAmount != null ? Number(l.vatAmount) : 0;
    cur.count++;
    ossMatrixMap.set(key, cur);
  }
  const ossMatrix = Array.from(ossMatrixMap.values())
    .map((v) => ({ ...v, net: r2(v.net), vat: r2(v.vat) }))
    .sort((a, b) => a.quarter.localeCompare(b.quarter) || a.country.localeCompare(b.country));

  return { kpis, monthly, byCountry, ossMatrix };
}

/** Analytics for the Amazon US app: same monthly revenue/expense trend as the DE side, plus the US sales tax
 *  Amazon has collected and remitted on the seller's behalf (informational only — there's no seller-side filing
 *  here, no OSS-style classification table, because Amazon is the marketplace facilitator for sales tax in every
 *  US state; see the module header note on amazon-finances.ts for why this plugin needs no enrichment pass at all). */
export async function usTaxAnalytics(clientId: string) {
  const lines = await db.pluginSettlementLine.findMany({
    where: { batch: { clientId, clientPlugin: { plugin: { slug: "amazon-finances-us" } } } },
    include: { batch: true },
  });

  const kpis = kpiTotals(lines);
  const monthly = monthlyTotals(lines);

  const taxCollected = r2(lines.filter((l) => l.rawType?.includes("MarketplaceFacilitatorTax")).reduce((s, l) => s + Math.abs(Number(l.amount)), 0));

  return { kpis, monthly, taxCollected };
}
