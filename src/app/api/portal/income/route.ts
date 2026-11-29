import { db } from "@/lib/db";
import { proute } from "@/lib/portal/api";
export const GET = proute(async (c) => {
  const cps = await db.clientPlugin.findMany({ where: { clientId: c.clientId }, include: { plugin: true } });
  const open = await db.exception.findMany({ where: { clientId: c.clientId, resolvedAt: null, dismissed: false, OR: [{ sourceRecordRef: { startsWith: "plugin-" } }] }, select: { sourceRecordRef: true } });
  const items = await Promise.all(cps.map(async (cp) => {
    const [last, batches] = await Promise.all([db.pluginSettlementBatch.findFirst({ where: { clientPluginId: cp.id }, orderBy: { periodStart: "desc" } }), db.pluginSettlementBatch.count({ where: { clientPluginId: cp.id } })]);
    return { id: cp.id, name: cp.plugin.name, description: cp.plugin.description, category: cp.plugin.category, connected: cp.status === "connected", status: cp.status, lastDataAt: last?.depositDate ?? last?.periodEnd ?? null, batches, attention: open.filter((e) => e.sourceRecordRef.includes(cp.id)).length };
  }));
  return { items };
});
