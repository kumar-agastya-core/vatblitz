import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { clientWhere } from "@/lib/scope";
export const GET = route("any", async (c) => {
  const cw = await clientWhere(c.s); const now = new Date(); const in7 = new Date(Date.now() + 7 * 864e5);
  const [active, needsReview, upcoming, nextDeadlines, exceptions, activity] = await Promise.all([
    db.client.count({ where: { ...cw, status: "active" } }),
    db.exception.groupBy({ by: ["clientId"], where: { client: cw, resolvedAt: null, dismissed: false }, _count: { _all: true } }),
    db.deadline.count({ where: { client: cw, status: { not: "done" }, dueDate: { gte: now, lte: in7 } } }),
    db.deadline.findMany({ where: { client: cw, status: { not: "done" } }, orderBy: { dueDate: "asc" }, take: 5, include: { client: { select: { id: true, name: true } } } }),
    db.exception.findMany({ where: { client: cw, resolvedAt: null, dismissed: false }, orderBy: [{ severity: "desc" }, { openedAt: "asc" }], take: 10, include: { client: { select: { id: true, name: true } } } }),
    db.activityLogEntry.findMany({ where: { firmId: c.s.firmId }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const owners = await db.user.findMany({ where: { firmId: c.s.firmId }, select: { id: true, name: true } });
  const withOwner = exceptions.map((e) => ({ ...e, assignedUserName: owners.find((u) => u.id === e.assignedUserId)?.name ?? null }));
  const hist = await db.exception.findMany({ where: { client: cw, OR: [{ resolvedAt: null }, { resolvedAt: { gte: new Date(Date.now() - 30 * 864e5) } }] }, select: { openedAt: true, resolvedAt: true, dismissed: true } });
  const exceptionTrend = Array.from({ length: 30 }, (_, i) => { const end = new Date(); end.setHours(23, 59, 59, 999); end.setDate(end.getDate() - (29 - i)); // open at end of that day
    return { date: end.toISOString().slice(0, 10), open: hist.filter((e) => e.openedAt <= end && (!e.resolvedAt || e.resolvedAt > end)).length }; });
  return { kpis: { activeClients: active, clientsNeedingReview: needsReview.length, openExceptions: needsReview.reduce((n, g) => n + g._count._all, 0), upcomingDeadlines: upcoming, belowRunway: 0 }, nextDeadlines, exceptions: withOwner, activity, exceptionTrend };
});
