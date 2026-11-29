import { z } from "zod";
import { db } from "@/lib/db";
import { proute } from "@/lib/portal/api";
import { logPortalEvent } from "@/lib/portal/context";
import { saveAttachment } from "@/lib/portal/attachments";

export const GET = proute(async (c) => {
  await db.portalMessage.updateMany({ where: { clientId: c.clientId, authorType: "firm", readAt: null }, data: { readAt: new Date() } }); // opening the thread = seen
  return { items: await db.portalMessage.findMany({ where: { clientId: c.clientId }, orderBy: { createdAt: "asc" }, take: 500 }) };
});
export const POST = proute(async (c) => {
  // JSON {body} or multipart {body, file}: a file may be attached to any message (stored under the client's own upload folder).
  let body: string, att: { ref: string; name: string } | null = null;
  if ((c.req.headers.get("content-type") ?? "").startsWith("multipart/")) { const fd = await c.req.formData(); body = String(fd.get("body") ?? ""); const f = fd.get("file"); if (f instanceof File && f.size) att = await saveAttachment(c.clientId, f); }
  else body = String((await c.req.json()).body ?? "");
  const b = z.object({ body: z.string().trim().max(2000) }).refine((x) => x.body.length > 0 || att, { message: "Pflichtfeld" }).parse({ body });
  const m = await db.portalMessage.create({ data: { clientId: c.clientId, body: b.body, authorType: "client", authorId: c.u.portalUserId, authorName: c.u.name, attachmentRef: att?.ref ?? null, attachmentName: att?.name ?? null } });
  await logPortalEvent(c.clientId, "message_sent", { messageId: m.id });
  const cl = await db.client.findUniqueOrThrow({ where: { id: c.clientId }, select: { firmId: true } });
  await db.activityLogEntry.create({ data: { firmId: cl.firmId, userId: c.u.portalUserId, action: "portal.message_sent", targetRef: `client/${c.clientId}`, clientId: c.clientId } });
  return m;
});
