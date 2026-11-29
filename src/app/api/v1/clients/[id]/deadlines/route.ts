import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
export const GET = croute(ALL, async (c) => {
  const st = c.req.nextUrl.searchParams.get("status") ?? "upcoming"; const rows = await db.deadline.findMany({ where: { clientId: c.client.id }, orderBy: { dueDate: "asc" } });
  const users = await db.user.findMany({ where: { firmId: c.s.firmId }, select: { id: true, name: true } });
  const eff = rows.map((d) => ({ ...d, status: d.status !== "done" && d.dueDate.getTime() < Date.now() ? "overdue" : d.status, completedBy: users.find((u) => u.id === d.completedByUserId)?.name ?? null }));
  return { counts: { upcoming: eff.filter((d) => d.status === "upcoming").length, overdue: eff.filter((d) => d.status === "overdue").length, done: eff.filter((d) => d.status === "done").length }, items: eff.filter((d) => d.status === st) };
});
