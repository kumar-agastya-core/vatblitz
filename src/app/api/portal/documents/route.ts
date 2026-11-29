import { db } from "@/lib/db";
import { proute } from "@/lib/portal/api";
import { HttpError } from "@/lib/permissions";
import { stageUpload } from "@/lib/upload";
import { logPortalEvent, refreshClientContext } from "@/lib/portal/context";

// Owner-facing status: received -> processing -> booked, or needs_input (an open question about this document) / flagged (rejected by the firm).
export const GET = proute(async (c) => {
  const docs = await db.stagedDocument.findMany({ where: { clientId: c.clientId, uploadedBy: "client" }, orderBy: { createdAt: "desc" }, take: 100 });
  const vouchers = await db.voucherMirror.findMany({ where: { clientId: c.clientId, lexwareVoucherId: { in: docs.map((d) => d.lexwareVoucherId) } }, select: { id: true, lexwareVoucherId: true } });
  const asked = await db.exception.findMany({ where: { clientId: c.clientId, resolvedAt: null, dismissed: false, answerableByClient: true, sourceRecordRef: { in: vouchers.map((v) => `voucher/${v.id}`) } }, select: { id: true, sourceRecordRef: true, clientAnswer: true } });
  return { items: docs.map((d) => {
    const v = vouchers.find((x) => x.lexwareVoucherId === d.lexwareVoucherId); const q = v ? asked.find((a) => a.sourceRecordRef === `voucher/${v.id}`) : undefined;
    const status = d.reviewStatus === "approved" ? "booked" : d.reviewStatus === "rejected" ? "flagged" : q && !q.clientAnswer ? "needs_input" : "processing";
    return { id: d.id, fileName: d.fileName, createdAt: d.createdAt, status, exceptionId: status === "needs_input" ? q!.id : null, isImage: /\.(jpe?g|png)$/i.test(d.fileName) };
  }) };
});

export const POST = proute(async (c) => {
  const file = (await c.req.formData()).get("file");
  if (!(file instanceof File)) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { file: ["Pflichtfeld"] } });
  const client = await db.client.findUniqueOrThrow({ where: { id: c.clientId } });
  const doc = await stageUpload(client, file, { kind: "client", id: c.u.portalUserId });
  await logPortalEvent(c.clientId, "document_uploaded", { documentId: doc.id, fileName: file.name });
  await db.activityLogEntry.create({ data: { firmId: client.firmId, userId: c.u.portalUserId, action: "portal.document_uploaded", targetRef: `document/${doc.id}`, clientId: c.clientId, afterValue: { file: file.name } } });
  await refreshClientContext(c.clientId);
  return { id: doc.id };
});
