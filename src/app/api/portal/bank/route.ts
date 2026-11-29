import { db } from "@/lib/db";
import { proute } from "@/lib/portal/api";
// Read-only: matching stays a firm-side tool.
export const GET = proute(async (c) => {
  const since = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const accs = await db.bankAccount.findMany({ where: { clientId: c.clientId }, orderBy: { displayName: "asc" } });
  const items = await Promise.all(accs.map(async (a) => ({ id: a.id, name: a.displayName, ibanMasked: a.ibanMasked, balance: Number(a.currentBalance), currency: a.currency, status: a.status, lastSyncedAt: a.lastSyncedAt,
    matched: await db.bankTransaction.count({ where: { bankAccountId: a.id, matchStatus: "matched", bookingDate: { gte: since } } }), unmatched: await db.bankTransaction.count({ where: { bankAccountId: a.id, matchStatus: "unmatched" } }) })));
  return { items };
});
