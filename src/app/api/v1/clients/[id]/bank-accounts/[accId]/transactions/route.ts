import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
export const GET = croute(ALL, async (c) => {
  const sp = c.req.nextUrl.searchParams; const where: any = { clientId: c.client.id, ...(c.params.accId !== "all" ? { bankAccountId: c.params.accId } : {}) };
  if (sp.get("matchStatus")) where.matchStatus = sp.get("matchStatus");
  const [total, items] = await Promise.all([db.bankTransaction.count({ where }), db.bankTransaction.findMany({ where, orderBy: { bookingDate: sp.get("matchStatus") === "unmatched" ? "asc" : "desc" }, skip: (c.page - 1) * c.pageSize, take: c.pageSize })]);
  const vs = await db.voucherMirror.findMany({ where: { id: { in: items.map((i) => i.matchedVoucherMirrorId).filter(Boolean) as string[] } }, select: { id: true, voucherNumber: true, contactName: true } });
  const bs = await db.pluginSettlementBatch.findMany({ where: { id: { in: items.map((i) => i.matchedSettlementBatchId).filter(Boolean) as string[] } }, include: { clientPlugin: { include: { plugin: true } } } });
  return { total, page: c.page, pageSize: c.pageSize, items: items.map((t) => ({ ...t, matchedVoucher: vs.find((v) => v.id === t.matchedVoucherMirrorId) ?? null, matchedBatch: (() => { const b = bs.find((x) => x.id === t.matchedSettlementBatchId); return b ? { id: b.id, externalSettlementId: b.externalSettlementId, plugin: b.clientPlugin.plugin.name } : null; })() })) };
});
