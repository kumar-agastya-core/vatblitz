import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { newToken } from "@/lib/portal/auth";
import { ensureAnswerableDefaults } from "@/lib/portal/context";
import { sendMail } from "@/lib/mail";

const INVITE_HOURS = 72;
const link = (origin: string, raw: string) => `${origin}/portal/setup?token=${raw}`;

export const GET = croute(ALL, async (c) => {
  await ensureAnswerableDefaults(c.s.firmId);
  const [users, types] = await Promise.all([db.clientPortalUser.findMany({ where: { clientId: c.client.id }, orderBy: { invitedAt: "asc" }, select: { id: true, email: true, name: true, status: true, invitedAt: true, lastLoginAt: true } }), db.answerableExceptionType.findMany({ where: { firmId: c.s.firmId } })]);
  const unread = await db.portalMessage.count({ where: { clientId: c.client.id, authorType: "client", readAt: null } });
  return { users, answerable: types, unreadFromClient: unread };
});

/** Invite = the only way a portal account comes to exist. Mail goes to the mock outbox; the one-time link is also returned so staff can send it themselves. */
export const POST = croute(["admin", "bookkeeper"], async (c) => {
  const b = z.object({ email: z.string().trim().toLowerCase().email(), name: z.string().trim().min(1).max(120) }).parse(await c.req.json());
  const existing = await db.clientPortalUser.findUnique({ where: { email: b.email } });
  if (existing && existing.clientId !== c.client.id) throw new HttpError(409, "Diese E-Mail-Adresse hat bereits einen Portalzugang bei einem anderen Mandanten");
  if (!existing && (await db.clientPortalUser.count({ where: { clientId: c.client.id } })) >= 1) throw new HttpError(409, "Pro Mandant ist in dieser Version ein Portalzugang vorgesehen");
  const tk = newToken(); const expires = new Date(Date.now() + INVITE_HOURS * 3600_000);
  const u = existing
    ? await db.clientPortalUser.update({ where: { id: existing.id }, data: { name: b.name, tokenHash: tk.hash, tokenKind: existing.passwordHash ? "reset" : "invite", tokenExpiresAt: expires } })
    : await db.clientPortalUser.create({ data: { clientId: c.client.id, email: b.email, name: b.name, invitedByUserId: c.s.userId, tokenHash: tk.hash, tokenKind: "invite", tokenExpiresAt: expires } });
  const url = link(c.req.nextUrl.origin, tk.raw);
  await sendMail(b.email, "Vatblitz: Einladung zum Mandantenportal / invitation to your client portal", `${b.name},\n\nDE: Ihr Buchhalter (${c.s.name}) hat Sie zum Vatblitz-Portal für ${c.client.name} eingeladen. Link (${INVITE_HOURS} Std. gültig): ${url}\nEN: Your bookkeeper (${c.s.name}) invited you to the Vatblitz portal for ${c.client.name}. Link (valid ${INVITE_HOURS} h): ${url}`);
  if (!(await db.portalMessage.count({ where: { clientId: c.client.id } }))) { // never a cold, empty thread
    const a = await db.clientAssignment.findFirst({ where: { clientId: c.client.id }, include: { user: true }, orderBy: { assignedAt: "asc" } });
    const who = a?.user ?? (await db.user.findUniqueOrThrow({ where: { id: c.s.userId } }));
    await db.portalMessage.create({ data: { clientId: c.client.id, authorType: "firm", authorId: who.id, authorName: who.name, body: `Hallo ${b.name}, ich bin ${who.name}, Ihr Ansprechpartner für die Buchhaltung. Hier können Sie mir jederzeit schreiben – und Rückfragen zu Belegen beantworten Sie unter „Ihre Eingabe“. / Hi ${b.name}, I'm ${who.name}, your point of contact for bookkeeping. Write to me here any time – and answer questions about documents under "Needs your input".` } });
  }
  c.audit({ action: "portal.invited", targetRef: `portal-user/${u.id}`, after: { email: b.email } });
  return { id: u.id, setupUrl: url, expiresAt: expires };
});

export const PATCH = croute(["admin", "bookkeeper"], async (c) => {
  const b = z.object({ userId: z.string().uuid(), status: z.enum(["active", "disabled"]) }).parse(await c.req.json());
  const u = await db.clientPortalUser.findFirst({ where: { id: b.userId, clientId: c.client.id } }); if (!u) throw new HttpError(404, "Portalzugang nicht gefunden");
  if (b.status === "active" && !u.passwordHash) throw new HttpError(409, "Einladung noch nicht aktiviert – bitte erneut einladen");
  const r = await db.clientPortalUser.update({ where: { id: u.id }, data: { status: b.status } });
  c.audit({ action: b.status === "disabled" ? "portal.disabled" : "portal.enabled", targetRef: `portal-user/${u.id}` });
  return { id: r.id, status: r.status };
});
