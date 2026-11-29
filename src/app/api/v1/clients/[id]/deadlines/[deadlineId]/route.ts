import { z } from "zod";
import { db } from "@/lib/db";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
export const PATCH = croute(["admin", "bookkeeper"], async (c) => {
  const { status } = z.object({ status: z.enum(["done", "upcoming"]) }).parse(await c.req.json());
  const d = await db.deadline.findFirst({ where: { id: c.params.deadlineId, clientId: c.client.id } });
  if (!d) throw new HttpError(404, "Frist nicht gefunden");
  const after = await db.deadline.update({ where: { id: d.id }, data: status === "done" ? { status: "done", completedAt: new Date(), completedByUserId: c.s.userId } : { status: "upcoming", completedAt: null, completedByUserId: null } });
  c.audit({ action: status === "done" ? "deadline.done" : "deadline.reopened", targetRef: `deadline/${d.id}`, before: { status: d.status }, after: { status } });
  return after;
});
