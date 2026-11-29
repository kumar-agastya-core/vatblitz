// Route wrapper for /api/portal/*. There is deliberately NO client id in any portal URL or body: the client is always the session's client.
import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { getPortalSession, PortalSession } from "./auth";
import { HttpError } from "../permissions";
import { LANG_COOKIE, parseLang, tr } from "../i18n";

export interface PCtx { u: PortalSession; clientId: string; req: NextRequest; params: Record<string, string> }
export const errorResponse = (lang: ReturnType<typeof parseLang>, e: unknown) => {
  if (e instanceof HttpError) return NextResponse.json({ error: tr(lang, e.message), details: e.details }, { status: e.status });
  if (e instanceof ZodError) return NextResponse.json({ error: tr(lang, "Ungültige Eingabe") }, { status: 422 });
  console.error(e); return NextResponse.json({ error: tr(lang, "Interner Fehler") }, { status: 500 });
};
export function proute(fn: (c: PCtx) => Promise<unknown>) {
  return async (req: NextRequest, { params }: { params: Promise<Record<string, string>> }) => {
    const lang = parseLang(req.cookies.get(LANG_COOKIE)?.value);
    try {
      const u = await getPortalSession(); if (!u) throw new HttpError(401, "Nicht angemeldet");
      const out = await fn({ u, clientId: u.clientId, req, params: await params });
      return NextResponse.json(out);
    } catch (e) { return errorResponse(lang, e); }
  };
}
