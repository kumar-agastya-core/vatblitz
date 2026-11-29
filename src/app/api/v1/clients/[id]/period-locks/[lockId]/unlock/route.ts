import { z } from "zod";
import { db } from "@/lib/db";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
// Bookkeepers can lock but never unlock their own work: reviewer (with reason) or admin only.
export const POST = croute(["admin", "reviewer"], async (c) => {
  const { reason } = z.object({ reason: z.string().trim().min(1, "Begründung erforderlich") }).parse(await c.req.json());
  const l = await db.periodLock.findFirst({ where: { id: c.params.lockId, clientId: c.client.id } });
  if (!l) throw new HttpError(404, "Sperre nicht gefunden");
  const after = await db.periodLock.update({ where: { id: l.id }, data: { lockedAt: null, lockedByUserId: null } });
  c.audit({ action: "period.unlocked", targetRef: `client/${c.client.id}`, before: l, after: { periodYear: l.periodYear, periodMonth: l.periodMonth, reason } });
  return after;
});
