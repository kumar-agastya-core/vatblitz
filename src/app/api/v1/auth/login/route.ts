import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { signSession, COOKIE } from "@/lib/auth";
import { LANG_COOKIE, parseLang, tr } from "@/lib/i18n";

export async function POST(req: NextRequest) {
  const lang = parseLang(req.cookies.get(LANG_COOKIE)?.value);
  const body = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(await req.json());
  if (!body.success) return NextResponse.json({ error: tr(lang, "Ungültige Eingabe") }, { status: 422 });
  const user = await db.user.findFirst({ where: { email: body.data.email.toLowerCase(), status: "active" }, include: { firm: true } });
  if (!user?.passwordHash || !(await bcrypt.compare(body.data.password, user.passwordHash)))
    return NextResponse.json({ error: tr(lang, "E-Mail oder Passwort falsch") }, { status: 401 });
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await db.activityLogEntry.create({ data: { firmId: user.firmId, userId: user.id, action: "login", targetRef: `user/${user.id}` } });
  const token = await signSession({ userId: user.id, firmId: user.firmId, role: user.role, name: user.name }, user.firm.sessionTimeoutMinutes);
  const res = NextResponse.json({ token });
  res.cookies.set(COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", maxAge: user.firm.sessionTimeoutMinutes * 60 });
  return res;
}
