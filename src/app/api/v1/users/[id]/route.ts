import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { HttpError } from "@/lib/permissions";
export const PATCH = route(["admin"], async (c) => {
  const b = z.object({ role: z.enum(["admin", "bookkeeper", "reviewer", "read_only"]).optional(), status: z.enum(["active", "disabled"]).optional() }).parse(await c.req.json());
  const before = await db.user.findFirst({ where: { id: c.params.id, firmId: c.s.firmId } });
  if (!before) throw new HttpError(404, "Benutzer nicht gefunden");
  if (before.id === c.s.userId && (b.status === "disabled" || (b.role && b.role !== "admin"))) throw new HttpError(422, "Eigenes Konto kann nicht herabgestuft/deaktiviert werden");
  const after = await db.user.update({ where: { id: before.id }, data: b });
  c.audit({ action: b.role ? "role.changed" : "user.status_changed", targetRef: `user/${before.id}`, before: { role: before.role, status: before.status }, after: { role: after.role, status: after.status } });
  const { passwordHash, ...safe } = after; return safe;
});
