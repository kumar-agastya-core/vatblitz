import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { saveAttachment } from "@/lib/portal/attachments";

export const GET = croute(ALL, async (c) => {
  await db.portalMessage.updateMany({ where: { clientId: c.client.id, authorType: "client", readAt: null }, data: { readAt: new Date() } });
  return { items: await db.portalMessage.findMany({ where: { clientId: c.client.id }, orderBy: { createdAt: "asc" }, take: 500 }) };
});
export const POST = croute(["admin", "bookkeeper"], async (c) => {
  let body: string, att: { ref: string; name: string } | null = null;
  if ((c.req.headers.get("content-type") ?? "").startsWith("multipart/")) { const fd = await c.req.formData(); body = String(fd.get("body") ?? ""); const f = fd.get("file"); if (f instanceof File && f.size) att = await saveAttachment(c.client.id, f); }
  else body = String((await c.req.json()).body ?? "");
  const b = z.object({ body: z.string().trim().max(2000) }).refine((x) => x.body.length > 0 || att, { message: "Pflichtfeld" }).parse({ body });
  const m = await db.portalMessage.create({ data: { clientId: c.client.id, body: b.body, authorType: "firm", authorId: c.s.userId, authorName: c.s.name, attachmentRef: att?.ref ?? null, attachmentName: att?.name ?? null } });
  await db.portalEvent.create({ data: { clientId: c.client.id, type: "message_sent", payload: { messageId: m.id, by: "firm" } } });
  c.audit({ action: "portal.message_sent", targetRef: `client/${c.client.id}` });
  return m;
});
