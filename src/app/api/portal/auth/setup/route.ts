import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { hashToken, PORTAL_COOKIE, PORTAL_SESSION_HOURS, signPortalSession, throttled } from "@/lib/portal/auth";
import { logPortalEvent } from "@/lib/portal/context";
import { LANG_COOKIE, parseLang, tr } from "@/lib/i18n";

/** One-time link (invite or password reset): sets the password, activates the account, signs in. The token is single-use and expires. */
export async function POST(req: NextRequest) {
  const lang = parseLang(req.cookies.get(LANG_COOKIE)?.value); const fail = (m: string, status: number) => NextResponse.json({ error: tr(lang, m) }, { status });
  const b = z.object({ token: z.string().min(10), password: z.string().min(10, "Mindestens 10 Zeichen") }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return fail("Das Passwort muss mindestens 10 Zeichen lang sein", 422);
  if (throttled(`setup:${req.headers.get("x-forwarded-for") ?? "local"}`, 20)) return fail("Zu viele Versuche – bitte später erneut versuchen", 429);
  const u = await db.clientPortalUser.findFirst({ where: { tokenHash: hashToken(b.data.token) } });
  if (!u || !u.tokenExpiresAt || u.tokenExpiresAt < new Date()) return fail("Der Link ist abgelaufen oder ungültig – bitte beim Buchhalter einen neuen anfordern", 410);
  if (u.status === "disabled") return fail("Dieser Zugang wurde deaktiviert – bitte Ihren Buchhalter kontaktieren", 403);
  await db.clientPortalUser.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(b.data.password, 10), status: "active", tokenHash: null, tokenKind: null, tokenExpiresAt: null, lastLoginAt: new Date() } });
  if (u.tokenKind === "invite") await logPortalEvent(u.clientId, "portal_activated", { name: u.name });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(PORTAL_COOKIE, await signPortalSession({ portalUserId: u.id, clientId: u.clientId, name: u.name }), { httpOnly: true, sameSite: "lax", path: "/", maxAge: PORTAL_SESSION_HOURS * 3600 });
  return res;
}
