import { z } from "zod";
import { db } from "@/lib/db";
import { croute, WRITERS } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { isoDate } from "@/lib/validation";
import { ctxFor, tracked } from "@/lib/sync/engine";

const body = z.object({ vendor: z.string().optional(), amount: z.number().positive().optional(), date: isoDate.optional(), accountNumber: z.string().optional(), behavioralTag: z.enum(["fixed", "variable", "semi_variable", "one_off", "owner_related", "vat_passthrough"]).optional() });
export const PATCH = croute(WRITERS, async (c) => {
  const b = body.parse(await c.req.json());
  const d = await db.stagedDocument.findFirst({ where: { id: c.params.docId, clientId: c.client.id } });
  if (!d) throw new HttpError(404, "Dokument nicht gefunden");
  if (d.reviewStatus === "approved") throw new HttpError(409, "Bereits freigegeben");
  const account = b.accountNumber ?? d.suggestedAccountNumber; const tag = b.behavioralTag ?? d.suggestedBehavioralTag; // approval needs both, suggested or overridden
  if (!account || !tag) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { ...(account ? {} : { accountNumber: ["Pflichtfeld"] }), ...(tag ? {} : { behavioralTag: ["Pflichtfeld"] }) } });
  const acct = await db.accountTemplate.findFirst({ where: { firmId: c.s.firmId, skrVersion: c.client.skrVersion, accountNumber: account } });
  if (!acct) throw new HttpError(404, "Konto nicht gefunden");
  const cat = await db.categoryMapping.findFirst({ where: { firmId: c.s.firmId, skrVersion: c.client.skrVersion, accountNumber: account } });
  const v = await db.voucherMirror.findFirstOrThrow({ where: { clientId: c.client.id, lexwareVoucherId: d.lexwareVoucherId } });
  const ctx = await ctxFor(c.client.id);
  const amount = b.amount ?? Number(d.extractedAmount ?? v.totalAmount); const date = b.date ?? (d.extractedDate ?? v.voucherDate).toISOString().slice(0, 10); const vendor = b.vendor ?? d.extractedVendorName ?? v.contactName;
  try { await tracked(c.client.id, () => ctx.api.patchVoucher(d.lexwareVoucherId, { categoryId: cat?.lexwareCategoryId ?? v.lexwareCategoryId, totalAmount: amount, voucherDate: date, contactName: vendor, voucherStatus: "open" })); }
  catch (e: any) { throw new HttpError(409, e.message); } // unchecked/open vouchers only are writable
  await db.voucherMirror.update({ where: { id: v.id }, data: { voucherStatus: "open", totalAmount: amount, openAmount: amount, voucherDate: new Date(date), contactName: vendor, lexwareCategoryId: cat?.lexwareCategoryId ?? v.lexwareCategoryId, accountNumber: account, behavioralTagOverride: tag, origin: "manual_upload", dueDate: new Date(new Date(date).getTime() + 14 * 864e5) } }); // enters the real books now
  const after = await db.stagedDocument.update({ where: { id: d.id }, data: { reviewStatus: "approved", reviewedByUserId: c.s.userId, reviewedAt: new Date(), extractedVendorName: vendor, extractedAmount: amount, extractedDate: new Date(date), suggestedAccountNumber: account, suggestedBehavioralTag: tag } });
  c.audit({ action: "document.approved", targetRef: `client/${c.client.id}`, after: { file: d.fileName, account } });
  return after;
});
