import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { db } from "./db";
import { getSession, Role, Session } from "./auth";
import { HttpError, requireRole } from "./permissions";
import { LANG_COOKIE, Lang, parseLang, tr } from "./i18n";
import { EN } from "./i18n-dict";

interface Audit { action: string; targetRef: string; before?: unknown; after?: unknown; clientId?: string }
export interface Ctx {
  s: Session; req: NextRequest; params: Record<string, string>;
  audit: (a: Audit) => void;
  page: number; pageSize: number;
}

/** camelCase boundary: Prisma already yields camelCase; Decimals/Dates serialised here. */
/** Server-side translation of messages (dynamic ones carry values, so they are matched by pattern). */
export function trServer(lang: Lang, s: string): string {
  let m = s.match(/^Zeiträume überschneiden sich: (.+) \/ (.+)$/);
  if (m) return tr(lang, "Zeiträume überschneiden sich: {a} / {b}", { a: m[1], b: m[2] });
  m = s.match(/^Kanal (.+) ist bereits durch (.+) belegt$/);
  if (m) return tr(lang, "Kanal {scope} ist bereits durch {plugin} belegt", { scope: m[1], plugin: m[2] });
  m = s.match(/^(.+): (.+) fehlt$/);
  if (m) return tr(lang, "{plugin}: {field} fehlt", { plugin: m[1], field: m[2] });
  return tr(lang, s);
}
const trFieldErrors = (lang: Lang, fe: unknown) => !fe || typeof fe !== "object" ? fe
  : Object.fromEntries(Object.entries(fe as Record<string, unknown>).map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => (typeof x === "string" ? trServer(lang, x) : x)) : v]));
const ser = (_: string, v: unknown) => (v && typeof v === "object" && "toFixed" in (v as object) ? Number(v) : v);

/**
 * Shared handler: auth, role gate, pagination, error mapping, and the mandatory
 * ActivityLogEntry for every POST/PATCH (before/after supplied via ctx.audit).
 */
export function route(roles: Role[] | "any", fn: (c: Ctx) => Promise<unknown>) {
  return async (req: NextRequest, { params }: { params: Promise<Record<string, string>> }) => {
    const lang = parseLang(req.cookies.get(LANG_COOKIE)?.value);
    try {
      const s = await getSession();
      if (!s) throw new HttpError(401, "Nicht angemeldet");
      if (roles !== "any") requireRole(s, roles);
      const url = req.nextUrl;
      const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize")) || 25));
      const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
      const audits: Audit[] = [];
      const ctx: Ctx = { s, req, params: await params, audit: (a) => audits.push(a), page, pageSize };
      const out = await fn(ctx);
      if (req.method !== "GET") {
        const list = audits.length ? audits : [{ action: `${req.method.toLowerCase()}:${url.pathname}`, targetRef: url.pathname }];
        await db.activityLogEntry.createMany({
          data: list.map((a) => ({
            firmId: s.firmId, userId: s.userId, action: a.action, targetRef: a.targetRef, clientId: a.clientId ?? (url.pathname.startsWith("/api/v1/clients/") ? ctx.params.id : undefined),
            beforeValue: (a.before ?? undefined) as never, afterValue: (a.after ?? undefined) as never,
          })),
        });
      }
      return new NextResponse(JSON.stringify(out, ser), { headers: { "content-type": "application/json" } });
    } catch (e) {
      if (e instanceof HttpError) {
        const d: any = e.details && typeof e.details === "object" ? { ...(e.details as object) } : e.details;
        if (d?.fieldErrors) d.fieldErrors = trFieldErrors(lang, d.fieldErrors);
        return NextResponse.json({ error: trServer(lang, e.message), details: d }, { status: e.status });
      }
      if (e instanceof ZodError) {
        const fieldErrors: Record<string, string[]> = {};
        for (const i of e.issues) { const list = (fieldErrors[String(i.path.join(".") || "_")] ??= []); const m = i.message in EN ? tr(lang, i.message) : tr(lang, "Ungültiger Wert"); if (!list.includes(m)) list.push(m); }
        return NextResponse.json({ error: tr(lang, "Validierungsfehler"), fieldErrors }, { status: 422 });
      }
      if ((e as Error)?.name === "PrismaClientValidationError") return NextResponse.json({ error: tr(lang, "Validierungsfehler"), fieldErrors: { _: [tr(lang, "Ungültiger Wert")] } }, { status: 422 });
      console.error(e);
      return NextResponse.json({ error: tr(lang, "Interner Fehler") }, { status: 500 });
    }
  };
}
