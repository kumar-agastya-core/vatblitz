import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
export const GET = croute(ALL, async (c) => db.clientTask.findMany({ where: { clientId: c.client.id }, orderBy: [{ done: "asc" }, { createdAt: "desc" }] }));
export const POST = croute(["admin", "bookkeeper"], async (c) => {
  const { title } = z.object({ title: z.string().trim().min(1).max(300) }).parse(await c.req.json());
  const t = await db.clientTask.create({ data: { clientId: c.client.id, title, createdByUserId: c.s.userId } });
  c.audit({ action: "task.added", targetRef: `client/${c.client.id}`, after: { title } });
  return t;
});
