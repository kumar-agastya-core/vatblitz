import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { clientWhere } from "@/lib/scope";
import { ageBuckets } from "@/lib/labels";

export const GET = route("any", async (c) => {
  const sp = c.req.nextUrl.searchParams;
  const where: any = { client: await clientWhere(c.s), resolvedAt: null, dismissed: false };
  if (sp.get("type")) where.type = { in: sp.get("type")!.split(",") };
  if (sp.get("clientId")) where.clientId = sp.get("clientId");
  if (sp.get("severity")) where.severity = sp.get("severity");
  if (sp.get("assignedUserId")) where.assignedUserId = sp.get("assignedUserId");
  const b = ageBuckets.find((x) => x[0] === sp.get("ageBucket"));
  if (b) where.openedAt = { lte: new Date(Date.now() - b[1] * 864e5), ...(b[2] < 99999 ? { gte: new Date(Date.now() - (b[2] + 1) * 864e5) } : {}) };
  const [total, items] = await Promise.all([
    db.exception.count({ where }),
    db.exception.findMany({ where, orderBy: { openedAt: "asc" }, skip: (c.page - 1) * c.pageSize, take: c.pageSize, include: { client: { select: { id: true, name: true } } } }),
  ]);
  return { total, page: c.page, pageSize: c.pageSize, items };
});
