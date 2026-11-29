import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL, WRITERS } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { categoryTotals } from "@/lib/sync/plugin-push";
import { REVENUE_CATEGORY_LEXWARE } from "@/lib/lexware/categories";
import { REVENUE_CATEGORIES, round2 } from "@/lib/plugins/contract";

const TOL = 0.01; // same tolerance ingestBatches uses for its own sum-vs-payout check


// Manual correction for a batch the AI misread - rather than delete + re-upload, a bookkeeper can adjust line
// amounts (and/or the stated total) directly. Recomputes sum-vs-payout exactly like ingestBatches does at ingest
// time, and flips the batch between "open" and "mismatch" accordingly - this is the only other place that check
// runs, so the two can never disagree about what counts as balanced. Every edit is audit-logged with the before
// and after values of whichever lines changed.
const PatchBody = z.object({
  totalNetAmount: z.number().optional(),
  lines: z.array(z.object({ id: z.string(), amount: z.number(), revenueCategory: z.enum(REVENUE_CATEGORIES as [string, ...string[]]).optional(), description: z.string().optional() })).min(1),
});

export const PATCH = croute(WRITERS, async (c) => {
  const batch = await db.pluginSettlementBatch.findFirst({ where: { id: c.params.batchId, clientPluginId: c.params.pluginId, clientId: c.client.id }, include: { lines: true } });
  if (!batch) throw new HttpError(404, "Abrechnung nicht gefunden");
  const body = PatchBody.parse(await c.req.json());

  const before = batch.lines.map((l) => ({ id: l.id, amount: Number(l.amount), revenueCategory: l.revenueCategory }));
  for (const edit of body.lines) {
    const line = batch.lines.find((l) => l.id === edit.id);
    if (!line) throw new HttpError(422, `Zeile ${edit.id} gehört nicht zu dieser Abrechnung`);
    await db.pluginSettlementLine.update({ where: { id: edit.id }, data: { amount: round2(edit.amount), ...(edit.revenueCategory ? { revenueCategory: edit.revenueCategory as never } : {}), ...(edit.description ? { description: edit.description } : {}) } });
  }

  const newTotal = body.totalNetAmount != null ? round2(body.totalNetAmount) : Number(batch.totalNetAmount);
  const freshLines = await db.pluginSettlementLine.findMany({ where: { batchId: batch.id } });
  const sum = round2(freshLines.reduce((s, l) => s + Number(l.amount), 0));
  const mismatchReason = Math.abs(sum - newTotal) > TOL ? `sum:${sum.toFixed(2)}|${newTotal.toFixed(2)}` : null;
  const updated = await db.pluginSettlementBatch.update({
    where: { id: batch.id },
    data: { totalNetAmount: newTotal, status: batch.status === "reconciled" ? "reconciled" : (mismatchReason ? "mismatch" : "open"), mismatchReason },
  });

  c.audit({ action: "plugin.settlement_edit", targetRef: `client/${c.client.id}`, before: { lines: before, totalNetAmount: Number(batch.totalNetAmount) }, after: { lines: body.lines, totalNetAmount: newTotal, status: updated.status } });
  return { id: updated.id, status: updated.status, mismatchReason: updated.mismatchReason, totalNetAmount: Number(updated.totalNetAmount), linesSum: sum };
});

export const GET = croute(ALL, async (c) => {
  const b = await db.pluginSettlementBatch.findFirst({ where: { id: c.params.batchId, clientPluginId: c.params.pluginId, clientId: c.client.id }, include: { lines: true, mappings: true, attachments: { select: { id: true, fileName: true } }, clientPlugin: { include: { plugin: true } } } });
  if (!b) throw new HttpError(404, "Abrechnung nicht gefunden");
  const cmaps = await db.categoryMapping.findMany({ where: { firmId: c.s.firmId, skrVersion: c.client.skrVersion, lexwareCategoryId: { in: Object.values(REVENUE_CATEGORY_LEXWARE) } } });
  const accts = await db.accountTemplate.findMany({ where: { firmId: c.s.firmId, skrVersion: c.client.skrVersion } });
  const tx = b.bankTransactionId ? await db.bankTransaction.findUnique({ where: { id: b.bankTransactionId } }) : null;
  const items = categoryTotals(b.lines).map(([cat, amount]) => {
    const m = b.mappings.find((x) => x.revenueCategory === cat); const acc = cmaps.find((x) => x.lexwareCategoryId === REVENUE_CATEGORY_LEXWARE[cat])?.accountNumber ?? null; const a = accts.find((x) => x.accountNumber === acc);
    return { revenueCategory: cat, amount, status: m?.status ?? "pending", pluginTransactionId: `${b.externalSettlementId}:${cat}`, lexwareVoucherId: m?.lexwareVoucherId ?? null, failureReason: m?.failureReason ?? null, accountNumber: acc, accountName: a?.accountNameDe ?? null, lineCount: b.lines.filter((l) => l.revenueCategory === cat).length, pushed: !!m };
  });
  const linesSum = Math.round(b.lines.reduce((s, l) => s + Number(l.amount), 0) * 100) / 100;
  const { lines, mappings, clientPlugin, ...header } = b; // header already carries `attachments` via the spread
  return { ...header, plugin: clientPlugin.plugin.name, channelScope: clientPlugin.channelScope, linesSum, items, rawLines: lines.map((l) => ({ ...l, amount: Number(l.amount) })), bankTransaction: tx ? { id: tx.id, bookingDate: tx.bookingDate, amount: Number(tx.amount), description: tx.description } : null };
});
