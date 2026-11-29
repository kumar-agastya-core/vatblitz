import { db } from "@/lib/db";
import { proute } from "@/lib/portal/api";
export const GET = proute(async (c) => {
  const before = c.req.nextUrl.searchParams.get("before"); const take = 30;
  const rows = await db.portalEvent.findMany({ where: { clientId: c.clientId, ...(before ? { at: { lt: new Date(before) } } : {}) }, orderBy: { at: "desc" }, take: take + 1 });
  return { items: rows.slice(0, take), next: rows.length > take ? rows[take - 1].at : null };
});
