import { z } from "zod";
import { HttpError } from "@/lib/permissions";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { assertClientAccess } from "@/lib/permissions";
import { generateGobdExport } from "@/lib/export";
import { isoDate } from "@/lib/validation";
export const POST = route(["admin", "reviewer"], async (c) => {
  await assertClientAccess(c.s, c.params.clientId);
  const b = z.object({ dateRange: z.object({ from: isoDate, to: isoDate }) }).parse(await c.req.json());
  if (b.dateRange.to < b.dateRange.from) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { to: ["Ende liegt vor dem Beginn"] } });
  const j = await db.exportJob.create({ data: { firmId: c.s.firmId, clientId: c.params.clientId, requestedByUserId: c.s.userId, dateFrom: new Date(b.dateRange.from), dateTo: new Date(b.dateRange.to) } });
  await generateGobdExport(j.id);
  c.audit({ action: "export.generated", targetRef: `client/${c.params.clientId}`, clientId: c.params.clientId, after: b.dateRange });
  return { jobId: j.id, status: "ready" };
});
