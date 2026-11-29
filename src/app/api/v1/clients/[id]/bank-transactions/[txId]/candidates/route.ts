import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { batchCandidates, candidates } from "@/lib/bank";
export const GET = croute(ALL, async (c) => {
  if (!(await db.bankTransaction.findFirst({ where: { id: c.params.txId, clientId: c.client.id } }))) throw new HttpError(404, "Buchung nicht gefunden");
  const batches = (await batchCandidates(c.params.txId)).map((x) => ({ batchId: x.batch.id, plugin: x.batch.clientPlugin.plugin.name, externalSettlementId: x.batch.externalSettlementId, totalNetAmount: Number(x.batch.totalNetAmount), periodStart: x.batch.periodStart, periodEnd: x.batch.periodEnd, diff: Math.round(x.diff * 100) / 100 }));
  const vouchers = (await candidates(c.params.txId)).map((x) => ({ voucherId: x.voucher.id, voucherNumber: x.voucher.voucherNumber, contactName: x.voucher.contactName, totalAmount: Number(x.voucher.totalAmount), voucherDate: x.voucher.voucherDate, diff: Math.round(x.diff * 100) / 100 }));
  return { vouchers, batches };
});
