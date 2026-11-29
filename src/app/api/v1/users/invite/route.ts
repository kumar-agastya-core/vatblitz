import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { HttpError } from "@/lib/permissions";
export const POST = route(["admin"], async (c) => {
  const b = z.object({ email: z.string().email(), role: z.enum(["admin", "bookkeeper", "reviewer", "read_only"]), clientIds: z.array(z.string()).optional() }).parse(await c.req.json());
  const email = b.email.toLowerCase();
  if (await db.user.findFirst({ where: { firmId: c.s.firmId, email } })) throw new HttpError(409, "Bereits eingeladen oder aktiv");
  const clients = b.clientIds?.length ? await db.client.findMany({ where: { id: { in: b.clientIds }, firmId: c.s.firmId } }) : [];
  const u = await db.user.create({
    data: { firmId: c.s.firmId, email, name: email.split("@")[0], role: b.role, status: "invited",
      assignments: { create: clients.map((cl) => ({ firmId: c.s.firmId, clientId: cl.id, assignedByUserId: c.s.userId })) } },
  });
  c.audit({ action: "user.invited", targetRef: `user/${u.id}`, after: { email, role: b.role } });
  const { passwordHash, ...safe } = u; return safe;
});
