import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { assertClientAccess, HttpError } from "@/lib/permissions";

export const POST = route(["admin"], async (c) => {
  await assertClientAccess(c.s, c.params.id);
  const { userId } = z.object({ userId: z.string() }).parse(await c.req.json());
  const u = await db.user.findFirst({ where: { id: userId, firmId: c.s.firmId, status: "active" } });
  if (!u) throw new HttpError(404, "Benutzer nicht gefunden");
  // reassign = replace existing bookkeeper assignments
  const old = await db.clientAssignment.findMany({ where: { clientId: c.params.id, user: { role: "bookkeeper" } } });
  await db.clientAssignment.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  const a = await db.clientAssignment.upsert({
    where: { clientId_userId: { clientId: c.params.id, userId } },
    update: {}, create: { firmId: c.s.firmId, clientId: c.params.id, userId, assignedByUserId: c.s.userId },
  });
  c.audit({ action: "client.reassigned", targetRef: `client/${c.params.id}`, before: { userIds: old.map((o) => o.userId) }, after: { userId } });
  return a;
});
