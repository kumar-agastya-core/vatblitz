import { z } from "zod";
import { db } from "@/lib/db";
import { croute, WRITERS } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { applyBatchMatch, applyMatch } from "@/lib/bank";

const TOL = 0.01;
export const PATCH = croute(WRITERS, async (c) => {
  const b = z.object({ voucherId: z.string().nullable().optional(), batchId: z.string().optional(), force: z.boolean().optional() }).parse(await c.req.json());
  const t = await db.bankTransaction.findFirst({ where: { id: c.params.txId, clientId: c.client.id } });
  if (!t) throw new HttpError(404, "Buchung nicht gefunden");
  if (b.batchId) { // many-to-one: the deposit is the NET of all vouchers of one settlement batch
    const batch = await db.pluginSettlementBatch.findFirst({ where: { id: b.batchId, clientId: c.client.id } }); if (!batch) throw new HttpError(404, "Abrechnung nicht gefunden");
    if (batch.status === "mismatch") throw new HttpError(409, "Abrechnung ist als Abweichung markiert – zuerst die Ausnahme klären");
    const diff = Math.round(Math.abs(Number(t.amount) - Number(batch.totalNetAmount)) * 100) / 100;
    if (diff > TOL && !b.force) throw new HttpError(409, "Betrag weicht ab – Zuordnung trotzdem bestätigen?", { requiresConfirmation: true, diff });
    const after = await applyBatchMatch(t.id, batch.id); c.audit({ action: "bank.matched", targetRef: `client/${c.client.id}`, after: { batch: batch.externalSettlementId, amount: Number(t.amount) } }); return after;
  }
  if (b.voucherId) {
    const v = await db.voucherMirror.findFirst({ where: { id: b.voucherId, clientId: c.client.id } });
    if (!v) throw new HttpError(404, "Beleg nicht gefunden");
    const diff = Math.abs(Math.abs(Number(t.amount)) - Number(v.openAmount.toString() === "0" ? v.totalAmount : v.openAmount)); const diffTotal = Math.abs(Math.abs(Number(t.amount)) - Number(v.totalAmount));
    if (Math.min(diff, diffTotal) > TOL && !b.force) throw new HttpError(409, "Betrag weicht ab – Zuordnung trotzdem bestätigen?", { requiresConfirmation: true, diff: Math.round(Math.min(diff, diffTotal) * 100) / 100 });
  }
  const after = await applyMatch(t.id, b.voucherId ?? null);
  c.audit({ action: b.voucherId ? "bank.matched" : "bank.unmatched", targetRef: `client/${c.client.id}`, after: { amount: Number(t.amount) } });
  return after;
});
