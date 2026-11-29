import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { PORTAL_COOKIE, PORTAL_SESSION_HOURS, signPortalSession, throttled } from "@/lib/portal/auth";
import { LANG_COOKIE, parseLang, tr } from "@/lib/i18n";

// Three distinct failure states (wrong credentials / disabled / invite not activated) - by design, per spec.
export async function POST(req: NextRequest) {
  const lang = parseLang(req.cookies.get(LANG_COOKIE)?.value); const fail = (m: string, status: number) => NextResponse.json({ error: tr(lang, m), code: m }, { status });
  const b = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return fail("Ungültige Eingabe", 422);
  const email = b.data.email.toLowerCase();
  if (throttled(`login:${req.headers.get("x-forwarded-for") ?? "local"}:${email}`)) return fail("Zu viele Versuche – bitte später erneut versuchen", 429);
  const u = await db.clientPortalUser.findUnique({ where: { email } });
  if (!u) return fail("E-Mail oder Passwort falsch", 401);
  if (u.status === "invited" && !u.passwordHash) return fail("Einladung noch nicht aktiviert – bitte den Link aus der Einladungs-E-Mail öffnen", 403);
  if (!u.passwordHash || !(await bcrypt.compare(b.data.password, u.passwordHash))) return fail("E-Mail oder Passwort falsch", 401);
  if (u.status === "disabled") return fail("Dieser Zugang wurde deaktiviert – bitte Ihren Buchhalter kontaktieren", 403);
  await db.clientPortalUser.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(PORTAL_COOKIE, await signPortalSession({ portalUserId: u.id, clientId: u.clientId, name: u.name }), { httpOnly: true, sameSite: "lax", path: "/", maxAge: PORTAL_SESSION_HOURS * 3600 });
  return res;
}
