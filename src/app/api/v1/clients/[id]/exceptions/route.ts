import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";

const CATS: Record<string, string[]> = { unclassified: ["unclassified_invoice", "low_confidence_classification", "anomaly"], sync: ["sync_error"], completeness: ["data_completeness", "unmatched_bank_txn"] };
export const GET = croute(ALL, async (c) => {
  const cat = c.req.nextUrl.searchParams.get("category") ?? "unclassified";
  const base = { clientId: c.client.id, resolvedAt: null, dismissed: false };
  const counts = Object.fromEntries(await Promise.all(Object.entries(CATS).map(async ([k, t]) => [k, await db.exception.count({ where: { ...base, type: { in: t as any } } })])));
  const rows = await db.exception.findMany({ where: { ...base, type: { in: (CATS[cat] ?? CATS.unclassified) as any } }, orderBy: [{ severity: "desc" }, { openedAt: "asc" }] });
  const owners = await db.user.findMany({ where: { firmId: c.s.firmId }, select: { id: true, name: true } });
  const items = await Promise.all(rows.map(async (e) => {
    const [kind, ref] = e.sourceRecordRef.split("/"); let sourceName: string | null = null; let extra: Record<string, string> = {};
    if (kind === "voucher") { const v = await db.voucherMirror.findUnique({ where: { id: ref } }); sourceName = v ? `${v.voucherNumber ?? ""} ${v.contactName ?? ""}`.trim() : null; }
    if (kind === "bank-txn") { const t = await db.bankTransaction.findUnique({ where: { id: ref } }); sourceName = t ? `${t.description} (${Number(t.amount).toFixed(2)} €)` : null; }
    if (kind === "plugin-mapping") { const m = await db.pluginTransactionMapping.findUnique({ where: { id: ref }, include: { clientPlugin: { include: { plugin: true } } } }); sourceName = m ? `${m.clientPlugin.plugin.name} ${m.pluginTransactionId}` : null; }
    if (kind === "plugin-batch") { const b = await db.pluginSettlementBatch.findUnique({ where: { id: ref }, include: { clientPlugin: { include: { plugin: true } } } }); sourceName = b ? `${b.clientPlugin.plugin.name} ${b.externalSettlementId}` : null; extra = b ? { pluginId: b.clientPluginId, batchId: b.id } : {}; }
    if (kind === "plugin-desc") sourceName = ref.split(":").slice(1).join(":");
    return { ...e, ...extra, sourceType: kind, sourceName, assignedUserName: owners.find((u) => u.id === e.assignedUserId)?.name ?? null };
  }));
  const high = await db.exception.count({ where: { ...base, severity: "high" } });
  return { category: cat, counts, items, lockBlocked: high > 0 };
});
