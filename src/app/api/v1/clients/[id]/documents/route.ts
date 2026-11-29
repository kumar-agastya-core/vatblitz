import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { stageUpload } from "@/lib/upload";

export const GET = croute(ALL, async (c) => {
  const docs = await db.stagedDocument.findMany({ where: { clientId: c.client.id }, orderBy: { createdAt: "desc" } });
  const locks = await db.periodLock.findMany({ where: { clientId: c.client.id, lockedAt: { not: null } } });
  const portalUsers = await db.clientPortalUser.findMany({ where: { clientId: c.client.id }, select: { id: true, name: true } });
  const users = await db.user.findMany({ where: { firmId: c.s.firmId }, select: { id: true, name: true } });
  return { items: docs.map((d) => ({ ...d, fromClient: d.uploadedBy === "client", uploadedBy: d.uploadedBy === "client" ? (portalUsers.find((u) => u.id === d.uploadedByUserId)?.name ?? "–") : (users.find((u) => u.id === d.uploadedByUserId)?.name ?? "–"), voucherStatus: d.reviewStatus === "approved" ? "open" : "unchecked", locked: !!d.extractedDate && locks.some((l) => l.periodYear === d.extractedDate!.getFullYear() && l.periodMonth === d.extractedDate!.getMonth() + 1) })) };
});

export const POST = croute(["admin", "bookkeeper"], async (c) => {
  const form = await c.req.formData(); const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { file: ["Pflichtfeld"] } });
  const doc = await stageUpload(c.client, file, { kind: "firm", id: c.s.userId });
  c.audit({ action: "document.uploaded", targetRef: `client/${c.client.id}`, after: { file: file.name } });
  return doc;
});
