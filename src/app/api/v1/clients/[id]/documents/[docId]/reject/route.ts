import { db } from "@/lib/db";
import { croute, WRITERS } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
// The Lexware voucher cannot be deleted via the API: it stays `unchecked` (excluded from reporting) and is flagged rejected here.
export const PATCH = croute(WRITERS, async (c) => {
  const d = await db.stagedDocument.findFirst({ where: { id: c.params.docId, clientId: c.client.id } });
  if (!d) throw new HttpError(404, "Dokument nicht gefunden");
  if (d.reviewStatus === "approved") throw new HttpError(409, "Bereits freigegeben");
  const after = await db.stagedDocument.update({ where: { id: d.id }, data: { reviewStatus: "rejected", reviewedByUserId: c.s.userId, reviewedAt: new Date() } });
  c.audit({ action: "document.rejected", targetRef: `client/${c.client.id}`, after: { file: d.fileName } });
  return after;
});
