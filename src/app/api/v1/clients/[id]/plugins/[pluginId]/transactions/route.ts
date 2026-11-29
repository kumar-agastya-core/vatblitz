import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
// Flat list of the push lines (one per settlement + revenue_category) of a plugin.
export const GET = croute(ALL, async (c) => {
  const cp = await db.clientPlugin.findFirst({ where: { id: c.params.pluginId, clientId: c.client.id }, include: { plugin: true } });
  if (!cp) throw new HttpError(404, "Plugin nicht gefunden");
  const rows = await db.pluginTransactionMapping.findMany({ where: { clientPluginId: cp.id }, orderBy: { createdAt: "desc" }, take: 200, include: { batch: true } });
  return { plugin: { id: cp.id, name: cp.plugin.name, category: cp.plugin.category, status: cp.status, channelScope: cp.channelScope, outputContractVersion: cp.plugin.outputContractVersion }, items: rows.map((m) => ({ id: m.id, pluginTransactionId: m.pluginTransactionId, revenueCategory: m.revenueCategory, status: m.status, amount: Number(m.amount), settlementId: m.batch.externalSettlementId, lexwareVoucherId: m.lexwareVoucherId, failureReason: m.failureReason })) };
});
