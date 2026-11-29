import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { categoryTotals } from "@/lib/sync/plugin-push";

// pluginId = ClientPlugin.id. One row per upstream settlement / payout.
export const GET = croute(ALL, async (c) => {
  const cp = await db.clientPlugin.findFirst({ where: { id: c.params.pluginId, clientId: c.client.id }, include: { plugin: true } });
  if (!cp) throw new HttpError(404, "Plugin nicht gefunden");
  const status = c.req.nextUrl.searchParams.get("status");
  const batches = await db.pluginSettlementBatch.findMany({ where: { clientPluginId: cp.id, ...(status ? { status: status as any } : {}) }, orderBy: { periodStart: "desc" }, include: { mappings: true, lines: true, attachments: { select: { id: true, fileName: true } } } });
  const counts = await db.pluginSettlementBatch.groupBy({ by: ["status"], where: { clientPluginId: cp.id }, _count: { _all: true } });
  return { plugin: { id: cp.id, name: cp.plugin.name, category: cp.plugin.category, channelScope: cp.channelScope, status: cp.status }, counts: Object.fromEntries(counts.map((x) => [x.status, x._count._all])),
    items: batches.map(({ lines, mappings, ...b }) => ({ ...b, lineCount: categoryTotals(lines).length, rawLineCount: lines.length, confirmedCount: mappings.filter((m) => m.status === "confirmed").length, failedCount: mappings.filter((m) => m.status === "failed").length, linesSum: Math.round(lines.reduce((s, l) => s + Number(l.amount), 0) * 100) / 100, categoryBreakdown: Object.fromEntries(categoryTotals(lines)) })) }; // categoryBreakdown: additive field (every category with a non-zero total -> its summed amount) for plugin pages that show a per-category breakdown instead of just a line count
});
