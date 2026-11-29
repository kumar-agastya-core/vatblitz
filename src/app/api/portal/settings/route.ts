import { z } from "zod";
import { db } from "@/lib/db";
import { proute } from "@/lib/portal/api";
import { computeLoans } from "@/lib/portal/insights";

const slug = (s: string) => s.toLowerCase().replace(/[äöüß]/g, (c) => ({ ä: "ae", ö: "oe", ü: "ue", ß: "ss" } as Record<string, string>)[c]).replace(/\b(gmbh|ug|ohg|kg|gbr|ag|e\.?k\.?)\b/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "mandant";
export const GET = proute(async (c) => {
  const [client, me, users, banks, loans] = await Promise.all([db.client.findUniqueOrThrow({ where: { id: c.clientId }, select: { name: true } }), db.clientPortalUser.findUniqueOrThrow({ where: { id: c.u.portalUserId } }), db.clientPortalUser.findMany({ where: { clientId: c.clientId }, select: { name: true, email: true, status: true } }), db.bankAccount.findMany({ where: { clientId: c.clientId }, select: { status: true } }), computeLoans(c.clientId)]);
  return { forwardingEmail: `belege@${slug(client.name)}.vatblitz.de`, forwardingActive: false, bank: { connected: banks.some((b) => b.status === "connected"), count: banks.length }, loans, notify: { email: me.notifyEmail, push: me.notifyPush }, access: users };
});
export const PATCH = proute(async (c) => {
  const b = z.object({ email: z.boolean().optional(), push: z.boolean().optional() }).parse(await c.req.json());
  await db.clientPortalUser.update({ where: { id: c.u.portalUserId }, data: { ...(b.email !== undefined ? { notifyEmail: b.email } : {}), ...(b.push !== undefined ? { notifyPush: b.push } : {}) } });
  return { ok: true };
});
