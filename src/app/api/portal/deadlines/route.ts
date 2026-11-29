import { db } from "@/lib/db";
import { proute } from "@/lib/portal/api";
// Shown honestly (upcoming / filed / overdue) even though the firm manages the filing itself.
export const GET = proute(async (c) => {
  const rows = await db.deadline.findMany({ where: { clientId: c.clientId }, orderBy: { dueDate: "asc" } });
  const now = Date.now();
  return { items: rows.map((d) => ({ id: d.id, type: d.type, dueDate: d.dueDate, completedAt: d.completedAt, status: d.status === "done" ? "filed" : d.dueDate.getTime() < now ? "overdue" : "upcoming" })) };
});
