import { NextRequest, NextResponse } from "next/server";
// Two separate auth realms. Firm pages need vb_session; portal pages need vb_portal. Neither cookie ever satisfies the other realm
// (different signing keys + token types, and firm code never reads vb_portal), so a portal session cannot reach /clients, /dashboard, /team, ... or /api/v1.
const PORTAL_PUBLIC = ["/portal/login", "/portal/setup", "/portal/forgot"];
export function proxy(req: NextRequest) {
  const p = req.nextUrl.pathname;
  if (p.startsWith("/api") || p.startsWith("/webhooks")) return NextResponse.next();
  if (p === "/portal" || p.startsWith("/portal/")) {
    if (PORTAL_PUBLIC.includes(p) || req.cookies.get("vb_portal")) return NextResponse.next();
    return NextResponse.redirect(new URL("/portal/login", req.url));
  }
  if (p === "/login") return NextResponse.next();
  if (!req.cookies.get("vb_session")) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}
export const config = { matcher: ["/((?!_next|favicon.ico|icon.png|logo-mark.png).*)"] };
