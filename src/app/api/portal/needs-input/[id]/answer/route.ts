import { z } from "zod";
import { db } from "@/lib/db";
import { proute } from "@/lib/portal/api";
import { HttpError } from "@/lib/permissions";
import { logPortalEvent, refreshClientContext } from "@/lib/portal/context";

/** The owner ANSWERS: the answer is attached to the exception. Status / resolving stays a firm action - this route cannot touch it. */
export const POST = proute(async (c) => {
  const b = z.object({ text: z.string().trim().min(1, "Pflichtfeld").max(500) }).parse(await c.req.json());
  const e = await db.exception.findFirst({ where: { id: c.params.id, clientId: c.clientId, resolvedAt: null, dismissed: false, answerableByClient: true } });
  if (!e) throw new HttpError(404, "Ausnahme nicht gefunden");
  await db.exception.update({ where: { id: e.id }, data: { clientAnswer: { text: b.text, answeredBy: c.u.portalUserId, answeredAt: new Date().toISOString() } } });
  await logPortalEvent(c.clientId, "exception_answered", { exceptionId: e.id, answer: b.text });
  const cl = await db.client.findUniqueOrThrow({ where: { id: c.clientId }, select: { firmId: true } });
  await db.activityLogEntry.create({ data: { firmId: cl.firmId, userId: c.u.portalUserId, action: "portal.exception_answered", targetRef: `exception/${e.id}`, clientId: c.clientId, afterValue: { answer: b.text } } });
  await refreshClientContext(c.clientId);
  return { ok: true };
});
