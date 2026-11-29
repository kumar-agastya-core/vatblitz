import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { refreshClientEnv } from "@/lib/automation/env";

const bank: Record<string, "eur" | "bilanzierung"> = { gmbh: "bilanzierung", ug: "bilanzierung", ohg: "bilanzierung", kg: "bilanzierung", einzelunternehmen: "eur", freiberufler: "eur", gbr: "eur" };
export const GET = croute(ALL, async (c) => {
  const [assignments, templates] = await Promise.all([db.clientAssignment.findMany({ where: { clientId: c.client.id }, include: { user: { select: { id: true, name: true, role: true } } } }), db.reportTemplate.findMany({ where: { firmId: c.s.firmId } })]);
  return { client: c.client, assignments: assignments.map((a) => a.user), templates, firmDefaultTemplateId: templates.find((t) => t.isDefault)?.id ?? null };
});
export const PATCH = croute(["admin"], async (c) => {
  const b = z.object({ name: z.string().min(1).max(255), legalForm: z.enum(["einzelunternehmen", "freiberufler", "gbr", "ohg", "kg", "gmbh", "ug"]), industryTag: z.string().min(1), accountingMethod: z.enum(["eur", "bilanzierung"]), fiscalYearStartMonth: z.number().int().min(1).max(12), skrVersion: z.enum(["SKR03", "SKR04"]), reportTemplateId: z.string().nullable(), status: z.enum(["onboarding", "active", "inactive", "needs_attention"]), assigneeIds: z.array(z.string()),
    vatId: z.preprocess((v) => (typeof v === "string" ? v.replace(/\s+/g, "").toUpperCase() || null : v), z.string().regex(/^[A-Z]{2}[A-Z0-9]{2,12}$/, "Ungültiger Wert").nullable()),
    ibans: z.preprocess((v) => (typeof v === "string" ? v.split(/[\n,;]+/) : v), z.array(z.string().transform((x) => x.replace(/\s+/g, "").toUpperCase()).pipe(z.string().regex(/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/, "Ungültiger Wert"))).transform((a) => [...new Set(a.filter(Boolean))])) }).partial().parse(await c.req.json());
  const before = c.client; const warnings: string[] = [];
  if (b.legalForm && b.legalForm !== before.legalForm && bank[b.legalForm] !== (b.accountingMethod ?? before.accountingMethod)) warnings.push("legal_form_accounting");
  if (b.skrVersion && b.skrVersion !== before.skrVersion) warnings.push("skr_changed");
  if (b.accountingMethod && b.accountingMethod !== before.accountingMethod) warnings.push("method_changed");
  if (b.reportTemplateId && !(await db.reportTemplate.findFirst({ where: { id: b.reportTemplateId, firmId: c.s.firmId } }))) throw new HttpError(404, "Vorlage nicht gefunden");
  const { assigneeIds, ...data } = b;
  const after = await db.client.update({ where: { id: before.id }, data });
  void refreshClientEnv(before.id); // vatId / ibans / name feed the generated invoice-automation .env
  if (assigneeIds) {
    const users = await db.user.findMany({ where: { id: { in: assigneeIds }, firmId: c.s.firmId, status: "active" } });
    await db.clientAssignment.deleteMany({ where: { clientId: before.id } });
    await db.clientAssignment.createMany({ data: users.map((u) => ({ firmId: c.s.firmId, clientId: before.id, userId: u.id, assignedByUserId: c.s.userId })) });
    c.audit({ action: "client.reassigned", targetRef: `client/${before.id}`, after: { userIds: users.map((u) => u.id) } });
  }
  c.audit({ action: "client.updated", targetRef: `client/${before.id}`, before, after });
  return { client: after, warnings };
});
