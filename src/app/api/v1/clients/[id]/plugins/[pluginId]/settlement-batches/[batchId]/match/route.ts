import { z } from "zod";
import { db } from "@/lib/db";
import { croute, WRITERS } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { applyBatchMatch } from "@/lib/bank";

const TOL = 0.01; // rule 22
/** Manual many-to-one match of a settlement batch to ONE bank deposit (or unmatch). A larger mismatch needs an explicit "match anyway". */
export const PATCH = croute(WRITERS, async (c) => {
  const b = z.object({ bankTransactionId: z.string().nullable(), force: z.boolean().optional() }).parse(await c.req.json());
  const batch = await db.pluginSettlementBatch.findFirst({ where: { id: c.params.batchId, clientPluginId: c.params.pluginId, clientId: c.client.id } });
  if (!batch) throw new HttpError(404, "Abrechnung nicht gefunden");
  if (b.bankTransactionId === null) { if (!batch.bankTransactionId) return batch; await applyBatchMatch(batch.bankTransactionId, null); c.audit({ action: "bank.unmatched", targetRef: `client/${c.client.id}`, after: { batch: batch.externalSettlementId } }); return db.pluginSettlementBatch.findUnique({ where: { id: batch.id } }); }
  const tx = await db.bankTransaction.findFirst({ where: { id: b.bankTransactionId, clientId: c.client.id } });
  if (!tx) throw new HttpError(404, "Buchung nicht gefunden");
  if (batch.status === "mismatch") throw new HttpError(409, "Abrechnung ist als Abweichung markiert – zuerst die Ausnahme klären");
  if (batch.bankTransactionId && batch.bankTransactionId !== tx.id) throw new HttpError(409, "Abrechnung ist bereits einer anderen Buchung zugeordnet");
  const diff = Math.round(Math.abs(Number(tx.amount) - Number(batch.totalNetAmount)) * 100) / 100;
  if (diff > TOL && !b.force) throw new HttpError(409, "Betrag weicht ab – Zuordnung trotzdem bestätigen?", { requiresConfirmation: true, diff, batchTotal: Number(batch.totalNetAmount) }); // compared against the batch total, not a single voucher
  await applyBatchMatch(tx.id, batch.id);
  c.audit({ action: "bank.matched", targetRef: `client/${c.client.id}`, after: { batch: batch.externalSettlementId, amount: Number(tx.amount), diff } });
  return db.pluginSettlementBatch.findUnique({ where: { id: batch.id } });
});
