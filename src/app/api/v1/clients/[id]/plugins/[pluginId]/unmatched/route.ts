import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
// Batches that are not reconciled yet (open = not matched to a bank deposit / not fully pushed, mismatch = needs a decision). pluginId "all" = every plugin.
export const GET = croute(ALL, async (c) => {
  const bs = await db.pluginSettlementBatch.findMany({ where: { clientId: c.client.id, status: { not: "reconciled" }, ...(c.params.pluginId !== "all" ? { clientPluginId: c.params.pluginId } : {}) }, orderBy: { periodStart: "desc" }, include: { clientPlugin: { include: { plugin: true } }, mappings: true } });
  return { items: bs.map((b) => ({ batchId: b.id, pluginId: b.clientPluginId, plugin: b.clientPlugin.plugin.name, externalSettlementId: b.externalSettlementId, periodStart: b.periodStart, periodEnd: b.periodEnd, totalNetAmount: Number(b.totalNetAmount), status: b.status, mismatchReason: b.mismatchReason, pendingCount: b.mappings.filter((m) => m.status === "pending").length, failedCount: b.mappings.filter((m) => m.status === "failed").length, bankMatched: !!b.bankTransactionId })) };
});
