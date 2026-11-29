import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { REPORTABLE } from "@/lib/sync/mapping";

export const GET = croute(ALL, async (c) => {
  const sp = c.req.nextUrl.searchParams; const list = (k: string) => sp.get(k)?.split(",").filter(Boolean);
  const accts = await db.accountTemplate.findMany({ where: { firmId: c.s.firmId, skrVersion: c.client.skrVersion } });
  const where: any = { clientId: c.client.id, archived: false, voucherStatus: { in: [...REPORTABLE] } }; // blank/unchecked/voided never shown
  if (list("account")) where.accountNumber = { in: list("account") };
  if (list("tag")) { const nums = accts.filter((a) => a.behavioralTag && list("tag")!.includes(a.behavioralTag)).map((a) => a.accountNumber); where.OR = [{ behavioralTagOverride: { in: list("tag") } }, { behavioralTagOverride: null, accountNumber: { in: nums } }]; }
  if (sp.get("voucherType")) where.voucherType = sp.get("voucherType");
  if (sp.get("from") || sp.get("to")) where.voucherDate = { ...(sp.get("from") ? { gte: new Date(sp.get("from")!) } : {}), ...(sp.get("to") ? { lte: new Date(sp.get("to")!) } : {}) };
  const [total, rows] = await Promise.all([db.voucherMirror.count({ where }), db.voucherMirror.findMany({ where, orderBy: [{ voucherDate: "desc" }, { createdAt: "desc" }], skip: (c.page - 1) * c.pageSize, take: c.pageSize })]);
  const synced = await db.syncWatermark.count({ where: { clientId: c.client.id, resourceType: "voucher" } });
  return { total, page: c.page, pageSize: c.pageSize, backfillDone: synced > 0, items: rows.map((v) => { const a = accts.find((x) => x.accountNumber === v.accountNumber); const tag = v.behavioralTagOverride ?? a?.behavioralTag ?? null; return { ...v, accountName: a?.accountNameDe ?? null, behavioralTag: tag, untagged: !v.accountNumber || !tag }; }) };
});
