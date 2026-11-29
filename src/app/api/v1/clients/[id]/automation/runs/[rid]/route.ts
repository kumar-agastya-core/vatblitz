import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";

export const GET = croute(ALL, async (c) => {
  const r = await db.automationRun.findFirst({ where: { id: c.params.rid, clientId: c.client.id } });
  if (!r) throw new HttpError(404, "Nicht gefunden");
  return r;
});
