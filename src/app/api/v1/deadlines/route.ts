import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { clientWhere } from "@/lib/scope";

export const GET = route("any", async (c) => {
  const sp = c.req.nextUrl.searchParams;
  const where: any = { client: await clientWhere(c.s) };
  if (sp.get("type")) where.type = { in: sp.get("type")!.split(",") };
  if (sp.get("clientId")) where.clientId = sp.get("clientId");
  const from = sp.get("from") ? new Date(sp.get("from")!) : new Date(Date.now() - 365 * 864e5);
  const to = sp.get("to") ? new Date(sp.get("to")!) : new Date(Date.now() + 30 * 864e5);
  where.dueDate = { gte: from, lte: to };
  const rows = await db.deadline.findMany({ where, orderBy: { dueDate: "asc" }, include: { client: { select: { id: true, name: true, assignments: { include: { user: { select: { name: true } } } } } } } });
  const now = Date.now();
  return rows.map((d) => ({ ...d, status: d.status !== "done" && d.dueDate.getTime() < now ? "overdue" : d.status }));
});
