import { z } from "zod";
import { db } from "@/lib/db";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
export const PATCH = croute(["admin", "bookkeeper"], async (c) => {
  const { done } = z.object({ done: z.boolean() }).parse(await c.req.json());
  const t = await db.clientTask.findFirst({ where: { id: c.params.taskId, clientId: c.client.id } });
  if (!t) throw new HttpError(404, "Aufgabe nicht gefunden");
  const after = await db.clientTask.update({ where: { id: t.id }, data: { done } });
  c.audit({ action: "task.updated", targetRef: `client/${c.client.id}`, after: { title: t.title, done } });
  return after;
});
