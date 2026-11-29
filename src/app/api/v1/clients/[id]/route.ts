import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { assertClientAccess } from "@/lib/permissions";
import { refreshClientEnv } from "@/lib/automation/env";

export const GET = route("any", async (c) => {
  await assertClientAccess(c.s, c.params.id);
  return db.client.findUnique({ where: { id: c.params.id }, include: { vatProfiles: true, integration: true, assignments: true } });
});

const patch = z.object({
  name: z.string().min(1).max(255), legalForm: z.enum(["einzelunternehmen", "freiberufler", "gbr", "ohg", "kg", "gmbh", "ug"]),
  accountingMethod: z.enum(["eur", "bilanzierung"]), fiscalYearStartMonth: z.number().int().min(1).max(12),
  industryTag: z.string(), status: z.enum(["onboarding", "active", "inactive", "needs_attention"]),
  reportTemplateId: z.string().nullable(), archived: z.boolean(),
}).partial();

export const PATCH = route(["admin", "bookkeeper"], async (c) => {
  const before = await assertClientAccess(c.s, c.params.id, { write: true });
  const data = patch.parse(await c.req.json());
  const after = await db.client.update({ where: { id: before.id }, data });
  void refreshClientEnv(before.id);
  c.audit({ action: data.archived ? "client.archived" : "client.updated", targetRef: `client/${before.id}`, before, after });
  return after;
});
