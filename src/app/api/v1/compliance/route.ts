import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { clientWhere } from "@/lib/scope";
export const GET = route(["admin", "bookkeeper", "reviewer"], async (c) => {
  const firm = await db.firm.findUniqueOrThrow({ where: { id: c.s.firmId } });
  const clients = await db.client.findMany({ where: await clientWhere(c.s), orderBy: { name: "asc" }, include: { periodLocks: { where: { lockedAt: { not: null } } }, deadlines: { where: { type: "ust_voranmeldung", status: { not: "done" }, dueDate: { lt: new Date() } } }, _count: { select: { exceptions: { where: { resolvedAt: null, dismissed: false } } } } } });
  const prevEnd = new Date(); prevEnd.setDate(0); // end of previous month
  const rows = clients.map((cl) => {
    const last = [...cl.periodLocks].sort((a, b) => b.periodYear - a.periodYear || b.periodMonth - a.periodMonth)[0];
    const openFrom = last ? new Date(last.periodYear, last.periodMonth, 1) : null; // first unlocked month
    const openEnd = openFrom ? new Date(openFrom.getFullYear(), openFrom.getMonth() + 1, 0) : prevEnd;
    const daysPast = Math.floor((Date.now() - openEnd.getTime()) / 864e5);
    return { client: { id: cl.id, name: cl.name }, lastLockedPeriod: last ? { year: last.periodYear, month: last.periodMonth } : null,
      openPeriodStatus: daysPast > firm.periodOverdueThresholdDays ? "overdue" : "on_track", vatUpToDate: cl.deadlines.length === 0, exceptionCount: cl._count.exceptions };
  });
  const exportsOpen = await db.exportJob.count({ where: { firmId: c.s.firmId, status: "generating" } });
  return { periodOverdueThresholdDays: firm.periodOverdueThresholdDays, summary: { fullyLocked: rows.filter((r) => r.openPeriodStatus === "on_track").length, overdue: rows.filter((r) => r.openPeriodStatus === "overdue").length, openExports: exportsOpen }, items: rows };
});
