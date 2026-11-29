import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { newToken, throttled } from "@/lib/portal/auth";
import { sendMail } from "@/lib/mail";
import { LANG_COOKIE, parseLang, tr } from "@/lib/i18n";

/** Always answers the same, so it cannot be used to find out which addresses have an account. */
export async function POST(req: NextRequest) {
  const lang = parseLang(req.cookies.get(LANG_COOKIE)?.value);
  const b = z.object({ email: z.string().email() }).safeParse(await req.json().catch(() => ({})));
  if (b.success && !throttled(`forgot:${req.headers.get("x-forwarded-for") ?? "local"}`, 10)) {
    const u = await db.clientPortalUser.findUnique({ where: { email: b.data.email.toLowerCase() } });
    if (u && u.status === "active") {
      const tk = newToken();
      await db.clientPortalUser.update({ where: { id: u.id }, data: { tokenHash: tk.hash, tokenKind: "reset", tokenExpiresAt: new Date(Date.now() + 2 * 3600_000) } });
      await sendMail(u.email, tr(lang, "Vatblitz: Passwort zurücksetzen"), `${tr(lang, "Über diesen Link können Sie ein neues Passwort festlegen (2 Stunden gültig):")}\n${req.nextUrl.origin}/portal/setup?token=${tk.raw}`);
    }
  }
  return NextResponse.json({ ok: true });
}
