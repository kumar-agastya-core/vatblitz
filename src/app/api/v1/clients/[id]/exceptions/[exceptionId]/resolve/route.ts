import { z } from "zod";
import { db } from "@/lib/db";
import { croute, WRITERS } from "@/lib/client-route";
import { HttpError, requireRole } from "@/lib/permissions";
import { reapplyMapping } from "@/lib/sync/engine";
import { enqueue } from "@/lib/jobs";
import { refreshClientContext } from "@/lib/portal/context";

const body = z.object({ action: z.enum(["assign", "acknowledge", "update_vat_profile", "accept_batch"]), accountNumber: z.string().optional(), behavioralTag: z.enum(["fixed", "variable", "semi_variable", "one_off", "owner_related", "vat_passthrough"]).optional(), note: z.string().optional() });
export const PATCH = croute(WRITERS, async (c) => {
  const b = body.parse(await c.req.json());
  const e = await db.exception.findFirst({ where: { id: c.params.exceptionId, clientId: c.client.id, resolvedAt: null } });
  if (!e) throw new HttpError(404, "Ausnahme nicht gefunden");
  let note = b.note ?? "";
  if (b.action === "assign") {
    if (!b.accountNumber) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { accountNumber: ["Pflichtfeld"] } });
    const acct = await db.accountTemplate.findFirst({ where: { firmId: c.s.firmId, skrVersion: c.client.skrVersion, accountNumber: b.accountNumber } });
    if (!acct) throw new HttpError(404, "Konto nicht gefunden");
    const [kind, ref] = e.sourceRecordRef.split("/");
    if (kind !== "voucher") throw new HttpError(422, "Diese Ausnahme erlaubt keine Kontozuordnung");
    const v = await db.voucherMirror.findUnique({ where: { id: ref } }); if (!v) throw new HttpError(404, "Beleg nicht gefunden");
    // Never guess: the manual choice is stored as the (firm-wide) category mapping, then re-applied to every affected voucher.
    await db.categoryMapping.upsert({ where: { firmId_skrVersion_lexwareCategoryId: { firmId: c.s.firmId, skrVersion: c.client.skrVersion, lexwareCategoryId: v.lexwareCategoryId } }, update: { accountNumber: acct.accountNumber, confidence: "manual", updatedByUserId: c.s.userId }, create: { firmId: c.s.firmId, skrVersion: c.client.skrVersion, lexwareCategoryId: v.lexwareCategoryId, lexwareCategoryName: v.lexwareCategoryId, accountNumber: acct.accountNumber, confidence: "manual", updatedByUserId: c.s.userId } });
    const n = await reapplyMapping(c.s.firmId, c.client.skrVersion, v.lexwareCategoryId, acct.accountNumber);
    if (b.behavioralTag) await db.voucherMirror.update({ where: { id: v.id }, data: { behavioralTagOverride: b.behavioralTag } });
    note = note || `Konto ${acct.accountNumber} zugeordnet (${n} Belege)`;
  }
  if (b.action === "update_vat_profile") {
    requireRole(c.s, ["admin"]); // VAT profile edits are admin-only everywhere
    const conn = await db.integrationConnection.findUnique({ where: { clientId: c.client.id } });
    const cur = await db.vatProfile.findFirst({ where: { clientId: c.client.id, effectiveTo: null }, orderBy: { effectiveFrom: "desc" } });
    if (conn?.smallBusiness === null || conn?.smallBusiness === undefined || !cur) throw new HttpError(422, "Kein Lexware-Profil verfügbar");
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    await db.vatProfile.update({ where: { id: cur.id }, data: { effectiveTo: new Date(today.getTime() - 864e5) } });
    await db.vatProfile.create({ data: { clientId: c.client.id, filingFrequency: cur.filingFrequency, kleinunternehmer: conn.smallBusiness, effectiveFrom: today, standardRate: cur.standardRate, reducedRate: cur.reducedRate } });
    note = note || "VAT-Profil an Lexware angepasst";
  }
  if (b.action === "accept_batch") { // bookkeeper acknowledges the difference: header total is aligned to the Σ of the lines, then the batch may be pushed
    const [kind, ref] = e.sourceRecordRef.split("/"); if (kind !== "plugin-batch") throw new HttpError(422, "Diese Ausnahme betrifft keine Abrechnung");
    if (!b.note?.trim()) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { note: ["Begründung erforderlich"] } });
    const batch = await db.pluginSettlementBatch.findFirst({ where: { id: ref, clientId: c.client.id }, include: { lines: true } }); if (!batch) throw new HttpError(404, "Abrechnung nicht gefunden");
    if (batch.mismatchReason?.startsWith("non_eur")) throw new HttpError(422, "Fremdwährung kann nicht übernommen werden");
    const sum = Math.round(batch.lines.reduce((s2, l) => s2 + Number(l.amount), 0) * 100) / 100;
    await db.pluginSettlementBatch.update({ where: { id: batch.id }, data: { totalNetAmount: sum, status: "open", mismatchReason: null } });
    await enqueue("plugin_push", c.client.id, {}, { priority: 2 }); // push the accepted batch right away
    note = `${note} (Gesamtbetrag ${Number(batch.totalNetAmount).toFixed(2)} → ${sum.toFixed(2)})`;
  }
  const after = await db.exception.update({ where: { id: e.id }, data: { resolvedAt: new Date(), resolutionNote: note || "Bestätigt" } });
  c.audit({ action: "exception.resolved", targetRef: `exception/${e.id}`, before: { type: e.type }, after: { action: b.action, note } });
  void refreshClientContext(c.client.id); // portal snapshot
  return after;
});
