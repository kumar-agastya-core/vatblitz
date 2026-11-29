import { db } from "@/lib/db";
import { route } from "@/lib/api";

export const GET = route(["admin", "reviewer"], async (c) => {
  const users = await db.user.findMany({ where: { firmId: c.s.firmId, status: "active", role: { in: ["bookkeeper", "admin", "reviewer"] } }, include: { assignments: true } });
  const in7 = new Date(Date.now() + 7 * 864e5);
  const monthEnd = new Date(); monthEnd.setDate(0); // last day of previous month
  return Promise.all(users.map(async (u) => {
    const clientIds = u.assignments.map((a) => a.clientId);
    const [openExceptions, upcomingDeadlines, pendingCloses] = await Promise.all([
      db.exception.count({ where: { clientId: { in: clientIds }, resolvedAt: null, dismissed: false } }),
      db.deadline.count({ where: { clientId: { in: clientIds }, status: { not: "done" }, dueDate: { lte: in7 } } }),
      db.client.count({ where: { id: { in: clientIds }, NOT: { periodLocks: { some: { lockedAt: { not: null }, periodYear: monthEnd.getFullYear(), periodMonth: monthEnd.getMonth() + 1 } } } } }),
    ]);
    const load = clientIds.length + openExceptions * 0.5 + upcomingDeadlines + pendingCloses;
    return { userId: u.id, name: u.name, role: u.role, clientCount: clientIds.length, openExceptions, upcomingDeadlines, pendingCloses, capacity: load > 30 ? "overloaded" : load > 15 ? "medium" : "light" };
  }));
});
