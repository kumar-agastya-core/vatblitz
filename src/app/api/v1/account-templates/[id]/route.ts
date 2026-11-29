import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { HttpError } from "@/lib/permissions";

export const PATCH = route(["admin"], async (c) => {
  const b = z.object({ behavioralTag: z.enum(["fixed", "variable", "semi_variable", "one_off", "owner_related", "vat_passthrough"]), notes: z.string().nullable().optional() }).parse(await c.req.json());
  const before = await db.accountTemplate.findFirst({ where: { id: c.params.id, firmId: c.s.firmId } });
  if (!before) throw new HttpError(404, "Konto nicht gefunden");
  const after = await db.accountTemplate.update({ where: { id: before.id }, data: { ...b, updatedByUserId: c.s.userId } });
  c.audit({ action: "account_mapping.updated", targetRef: `account_template/${before.id}`, before: { tag: before.behavioralTag, notes: before.notes }, after: { tag: after.behavioralTag, notes: after.notes } });
  return after;
});
