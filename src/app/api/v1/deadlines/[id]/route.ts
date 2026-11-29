import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { assertClientAccess, HttpError } from "@/lib/permissions";

export const PATCH = route(["admin", "bookkeeper"], async (c) => {
  z.object({ status: z.literal("done") }).parse(await c.req.json());
  const d = await db.deadline.findFirst({ where: { id: c.params.id, client: { firmId: c.s.firmId } } });
  if (!d) throw new HttpError(404, "Frist nicht gefunden");
  await assertClientAccess(c.s, d.clientId, { write: true });
  const after = await db.deadline.update({ where: { id: d.id }, data: { status: "done", completedAt: new Date(), completedByUserId: c.s.userId } });
  c.audit({ action: "deadline.done", targetRef: `deadline/${d.id}`, clientId: d.clientId, before: { status: d.status }, after: { status: "done" } });
  return after;
});
