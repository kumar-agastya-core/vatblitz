import { db } from "../db";
import { getSecret } from "../vault";
import { registerHandler } from "../jobs";
import { REVENUE_CATEGORY_LEXWARE } from "../lexware/categories";
import { pluginFor, round2, RevenueCategory, NormalizedBatch } from "../plugins";
import { ctxFor, desc, ensureException, tracked, upsertVoucher } from "./engine";
import { enrichAmazonFinancesBatches } from "./oss-enrich";

type Status = "pending" | "confirmed" | "failed";
const ALLOWED: Record<Status, Status[]> = { pending: ["confirmed", "failed"], confirmed: [], failed: [] }; // rule 21: never backward, never straight to confirmed
export async function transition(id: string, to: Status, extra: Record<string, unknown> = {}) {
  const m = await db.pluginTransactionMapping.findUniqueOrThrow({ where: { id } });
  if (!ALLOWED[m.status as Status].includes(to)) throw new Error(`illegal mapping transition ${m.status} -> ${to}`);
  return db.pluginTransactionMapping.update({ where: { id }, data: { status: to, ...extra } });
}

const TOL = 0.01;
const toNum = (x: unknown) => Number(x);

// ---------------- ingestion: poll the upstream, store batches + normalized lines, run the reconciliation checks ----------------
/** Shared by both ingestion paths: the scheduled API-polling plugins (pollPlugin below) and the upload-triggered
 *  file plugins (lieferando/wolt/ubereats-finances — see src/app/api/v1/clients/[id]/plugins/[pluginId]/settlement-batches/upload).
 *  Neither path requests anything on demand; both only ingest settlements not seen before (rule 23: unique per
 *  plugin + external_settlement_id). Extracted out of pollPlugin so an uploaded, already-parsed batch goes through
 *  exactly the same dedupe / integrity-check / mismatch-flagging / seen-description-review logic as a polled one —
 *  there is no second, slightly-different code path for "a batch that came from a file instead of an API". */
export async function ingestBatches(clientId: string, clientPluginId: string, pluginName: string, batchesToIngest: NormalizedBatch[]): Promise<{ created: number; mismatched: number }> {
  let created = 0, mismatched = 0;
  for (const b of batchesToIngest) {
    if (await db.pluginSettlementBatch.findUnique({ where: { clientPluginId_externalSettlementId: { clientPluginId, externalSettlementId: b.externalSettlementId } } })) continue;
    const sum = round2(b.lines.reduce((s, l) => s + l.amount, 0));
    const reason = b.integrityError ?? (Math.abs(sum - b.totalNetAmount) > TOL ? `sum:${sum.toFixed(2)}|${b.totalNetAmount.toFixed(2)}` : null); // rule 20 (and 24 via integrityError)
    let batch;
    try {
      batch = await db.pluginSettlementBatch.create({ data: { clientId, clientPluginId, externalSettlementId: b.externalSettlementId, periodStart: new Date(b.periodStart), periodEnd: b.periodEnd ? new Date(b.periodEnd) : null, depositDate: b.depositDate ? new Date(b.depositDate) : null, totalNetAmount: b.totalNetAmount, status: reason ? "mismatch" : "open", mismatchReason: reason, lines: { create: b.lines.map((l) => ({ revenueCategory: l.revenueCategory, amount: l.amount, description: l.description, sourceRef: l.sourceRef, rawType: l.rawType, countryOfConsumption: l.countryOfConsumption ?? null, warehouseCountry: l.warehouseCountry ?? null, vatRate: l.vatRate ?? null, vatAmount: l.vatAmount ?? null, buyerVatNumber: l.buyerVatNumber ?? null, ossClassification: l.ossClassification ?? null, classificationConfidence: l.classificationConfidence ?? null, classificationNote: l.classificationNote ?? null })) } } });
    } catch { continue; } // concurrent ingest of the same settlement
    created++;
    if (reason) { mismatched++; await flagMismatch(clientId, batch.id, pluginName, b.externalSettlementId, reason); }
    for (const l of b.lines.filter((x) => x.revenueCategory === "adjustment")) { // new description strings are reviewed manually, never auto-mapped
      const key = l.rawType;
      const seen = await db.pluginSeenDescription.findUnique({ where: { clientPluginId_key: { clientPluginId, key } } });
      if (!seen) { await db.pluginSeenDescription.create({ data: { clientPluginId, key } }); await ensureException(clientId, "data_completeness", "low", desc("Neue Beschreibung „{d}“ im Plugin {plugin} – bitte Zuordnung prüfen", { d: l.description, plugin: pluginName }), `plugin-desc/${clientPluginId}:${key}`); }
    }
  }
  return { created, mismatched };
}

/** API-polling path. Never requests anything on demand; delegates the actual persist/integrity-check work to ingestBatches. */
export async function pollPlugin(clientPluginId: string): Promise<{ created: number; mismatched: number }> {
  const cp = await db.clientPlugin.findUniqueOrThrow({ where: { id: clientPluginId }, include: { plugin: true } });
  const impl = pluginFor(cp.plugin.slug);
  if (!impl || cp.status !== "connected") return { created: 0, mismatched: 0 };
  const creds = await getSecret(cp.credentialsRef).catch(() => ({} as Record<string, string>));
  // amazon-finances-de gets OSS/VAT enrichment (country, rate, B2B, warehouse cross-check) before persisting; every
  // other plugin (amazon-settlement, amazon-finances-us, stripe) is untouched — amazon-finances-us carries no OSS
  // obligation (Amazon is the marketplace facilitator for US sales tax, see amazon-finances.ts), so there is nothing
  // to classify there, same as settlement/stripe.
  const rawBatches = await impl.fetchBatches(creds, { clientPluginId });
  const batchesToIngest = cp.plugin.slug === "amazon-finances-de" ? await enrichAmazonFinancesBatches(cp.clientId, clientPluginId, creds, rawBatches) : rawBatches;
  return ingestBatches(cp.clientId, clientPluginId, cp.plugin.name, batchesToIngest);
}
export async function flagMismatch(clientId: string, batchId: string, plugin: string, ext: string, reason: string) {
  const [kind, a, b] = reason.split(/[:|]/);
  const d = kind === "sum" ? desc("Abrechnung {id} ({plugin}): Summe der Positionen ({sum} €) weicht vom Gesamtbetrag ({total} €) ab", { id: ext, plugin, sum: a, total: b })
    : reason.startsWith("stripe_payout_sum") ? desc("Payout {id}: Summe der Balance Transactions weicht vom Auszahlungsbetrag ab ({detail})", { id: ext, detail: reason.split(":").slice(1).join(":") })
    : desc("Abrechnung {id} ({plugin}): Fremdwährung {cur} wird nicht unterstützt", { id: ext, plugin, cur: b ?? a });
  await ensureException(clientId, "data_completeness", "medium", d, `plugin-batch/${batchId}`); // an Exception, never a silent push
}

// ---------------- push: one voucher per revenue_category (never one net number) ----------------
/** Voucher type + positive total for a signed category amount (amount is signed from the bank's point of view). */
export function voucherFor(cat: RevenueCategory, amount: number): { voucherType: "salesinvoice" | "salescreditnote" | "purchaseinvoice" | "purchasecreditnote"; total: number } {
  const total = Math.abs(amount);
  switch (cat) {
    case "gross_sales": case "shipping_income": case "tip": return { voucherType: amount >= 0 ? "salesinvoice" : "salescreditnote", total };
    case "refund": return { voucherType: amount <= 0 ? "salescreditnote" : "salesinvoice", total };
    case "marketplace_fee": case "processor_fee": return { voucherType: amount <= 0 ? "purchaseinvoice" : "purchasecreditnote", total };
    default: return { voucherType: amount >= 0 ? "salesinvoice" : "purchaseinvoice", total };
  }
}

/**
 * Idempotent push of one (batch, revenue_category) line. The `pending` row is inserted BEFORE the Lexware call
 * (unique per plugin + composite transaction id), so a crash between the Lexware call and our own write can't double-post.
 */
export async function pushCategory(clientId: string, batchId: string, cat: RevenueCategory, amount: number): Promise<"pushed" | "skipped" | "stuck" | "failed"> {
  const batch = await db.pluginSettlementBatch.findUniqueOrThrow({ where: { id: batchId }, include: { clientPlugin: { include: { plugin: true } } } });
  const pid = `${batch.externalSettlementId}:${cat}`; const key = { clientPluginId: batch.clientPluginId, pluginTransactionId: pid };
  const existing = await db.pluginTransactionMapping.findFirst({ where: key });
  if (existing?.status === "confirmed") return "skipped";
  if (existing?.status === "pending") {
    if (Date.now() - existing.createdAt.getTime() > 3600_000) { await ensureException(clientId, "sync_error", "high", desc("Plugin-Übertragung {id} ist unklar (pending > 1 Std.) – bitte in Lexware prüfen", { id: pid }), `plugin-mapping/${existing.id}`); return "stuck"; }
    return "skipped";
  }
  if (existing?.status === "failed") await db.pluginTransactionMapping.delete({ where: { id: existing.id } }); // retry = fresh pending row (a row never goes backward)
  let mapping;
  try { mapping = await db.pluginTransactionMapping.create({ data: { clientId, ...key, settlementBatchId: batchId, revenueCategory: cat, status: "pending", amount } }); } // pending first
  catch { return "skipped"; }
  const ctx = await ctxFor(clientId); const v = voucherFor(cat, amount);
  try {
    const created = await tracked(clientId, () => ctx.api.createVoucher({ voucherType: v.voucherType, voucherDate: (batch.periodEnd ?? batch.periodStart).toISOString().slice(0, 10), totalAmount: v.total, categoryId: REVENUE_CATEGORY_LEXWARE[cat], contactName: batch.clientPlugin.plugin.name, remark: `[VB:${pid}] ${batch.clientPlugin.plugin.name} ${batch.externalSettlementId} ${cat}` }));
    await transition(mapping.id, "confirmed", { lexwareVoucherId: created.id, confirmedAt: new Date() });
    await upsertVoucher(ctx, await tracked(clientId, () => ctx.api.voucher(created.id)), false);
    return "pushed";
  } catch (e: any) { await transition(mapping.id, "failed", { failureReason: String(e.message).slice(0, 300) }); return "failed"; }
}

export const categoryTotals = (lines: { revenueCategory: string; amount: unknown }[]) => {
  const m = new Map<RevenueCategory, number>(); for (const l of lines) m.set(l.revenueCategory as RevenueCategory, round2((m.get(l.revenueCategory as RevenueCategory) ?? 0) + toNum(l.amount)));
  return [...m.entries()].filter(([, v]) => Math.abs(v) >= 0.005);
};

// amazon-finances-de/-us are read-only, near-real-time cross-check feeds (see oss-enrich.ts) — they must NEVER reach
// Lexware as a voucher. The authoritative, bookable revenue source for Amazon stays amazon-settlement; without this
// guard, the exact same sale would get posted twice (once per plugin), since plugin_push below has no slug filter of its own.
const NON_BOOKABLE_PLUGIN_SLUGS = new Set(["amazon-finances-de", "amazon-finances-us"]);

/** Push every revenue_category of a batch. Mismatched batches are never pushed, and neither is any batch belonging
 *  to a non-bookable (cross-check-only) plugin slug — see NON_BOOKABLE_PLUGIN_SLUGS above. */
export async function pushBatch(clientId: string, batchId: string) {
  const batch = await db.pluginSettlementBatch.findUniqueOrThrow({ where: { id: batchId }, include: { lines: true, clientPlugin: { include: { plugin: true } } } });
  const res = { pushed: 0, skipped: 0, stuck: 0, failed: 0 };
  if (batch.status === "mismatch" || NON_BOOKABLE_PLUGIN_SLUGS.has(batch.clientPlugin.plugin.slug)) return res;
  for (const [cat, amt] of categoryTotals(batch.lines)) res[await pushCategory(clientId, batchId, cat, amt)]++;
  await refreshBatchStatus(batchId);
  return res;
}

/** open -> reconciled once every category voucher is confirmed AND the batch is matched to a bank deposit. Re-checks rule 20 over the mapping rows. */
export async function refreshBatchStatus(batchId: string) {
  const b = await db.pluginSettlementBatch.findUniqueOrThrow({ where: { id: batchId }, include: { mappings: true, lines: true, clientPlugin: { include: { plugin: true } } } });
  if (b.status === "mismatch") return b.status;
  const wanted = categoryTotals(b.lines).length; const confirmed = b.mappings.filter((m) => m.status === "confirmed");
  if (confirmed.length === wanted && wanted > 0) {
    const sum = round2(confirmed.reduce((s, m) => s + toNum(m.amount), 0));
    if (Math.abs(sum - toNum(b.totalNetAmount)) > TOL) { await db.pluginSettlementBatch.update({ where: { id: b.id }, data: { status: "mismatch", mismatchReason: `sum:${sum.toFixed(2)}|${toNum(b.totalNetAmount).toFixed(2)}` } }); await flagMismatch(b.clientId, b.id, b.clientPlugin.plugin.name, b.externalSettlementId, `sum:${sum.toFixed(2)}|${toNum(b.totalNetAmount).toFixed(2)}`); return "mismatch"; }
  }
  const next = b.bankTransactionId && confirmed.length === wanted ? "reconciled" : "open";
  if (next !== b.status) await db.pluginSettlementBatch.update({ where: { id: b.id }, data: { status: next } });
  return next;
}

registerHandler("plugin_poll", async (j) => { // scheduled; polls every connected plugin of the client
  for (const cp of await db.clientPlugin.findMany({ where: { clientId: j.clientId!, status: "connected" } })) await pollPlugin(cp.id);
});
registerHandler("plugin_push", async (j) => {
  const id = j.clientId!;
  // excludes NON_BOOKABLE_PLUGIN_SLUGS at the query level too (belt and suspenders with the check inside pushBatch,
  // which still protects any other direct caller of pushBatch).
  for (const b of await db.pluginSettlementBatch.findMany({ where: { clientId: id, status: { in: ["open", "reconciled"] }, clientPlugin: { status: "connected", plugin: { slug: { notIn: [...NON_BOOKABLE_PLUGIN_SLUGS] } } } }, orderBy: { periodStart: "asc" } })) await pushBatch(id, b.id);
});
// Weekly: every confirmed mapping must still exist in Lexware with the same amount (catches manual edits/deletions on the Lexware side).
registerHandler("plugin_reconcile", async (j) => {
  const id = j.clientId!; const ctx = await ctxFor(id);
  for (const m of await db.pluginTransactionMapping.findMany({ where: { clientId: id, status: "confirmed" }, include: { batch: { include: { clientPlugin: { include: { plugin: true } } } } } })) {
    let ok = false;
    try { const v = await tracked(id, () => ctx.api.voucher(m.lexwareVoucherId!)); ok = Math.abs(v.totalAmount - Math.abs(toNum(m.amount))) < 0.005 && v.voucherStatus !== "voided"; } catch { ok = false; }
    if (!ok) await ensureException(id, "sync_error", "high", desc("Plugin-Beleg {id} weicht in Lexware ab oder fehlt", { id: m.pluginTransactionId }), `plugin-mapping/${m.id}`);
  }
});
