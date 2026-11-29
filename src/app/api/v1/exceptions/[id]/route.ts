import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { assertClientAccess, HttpError } from "@/lib/permissions";

const body = z.object({ status: z.enum(["resolved", "dismissed", "reassigned"]), resolutionNote: z.string().optional(), assignedUserId: z.string().nullable().optional() });
export const PATCH = route(["admin", "bookkeeper", "reviewer"], async (c) => {
  const b = body.parse(await c.req.json());
  const e = await db.exception.findFirst({ where: { id: c.params.id, client: { firmId: c.s.firmId } } });
  if (!e) throw new HttpError(404, "Ausnahme nicht gefunden");
  await assertClientAccess(c.s, e.clientId, { write: true });
  if (b.status === "dismissed" && !b.resolutionNote?.trim()) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { resolutionNote: ["Begründung erforderlich"] } });
  if (b.status === "reassigned" && c.s.role !== "admin" && c.s.role !== "reviewer" && !b.assignedUserId) throw new HttpError(422, "Zielperson fehlt");
  if (b.assignedUserId) {
    const u = await db.user.findFirst({ where: { id: b.assignedUserId, firmId: c.s.firmId } });
    if (!u) throw new HttpError(404, "Benutzer nicht gefunden");
  }
  const data = b.status === "reassigned" ? { assignedUserId: b.assignedUserId ?? null }
    : { resolvedAt: new Date(), resolutionNote: b.resolutionNote ?? null, dismissed: b.status === "dismissed" };
  const after = await db.exception.update({ where: { id: e.id }, data });
  c.audit({ action: `exception.${b.status}`, targetRef: `exception/${e.id}`, clientId: e.clientId, before: { assignedUserId: e.assignedUserId, resolvedAt: e.resolvedAt }, after: data });
  return after;
});
