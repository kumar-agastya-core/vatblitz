import { db } from "@/lib/db";
import { proute } from "@/lib/portal/api";
export const GET = proute(async (c) => {
  const [profile, dls] = await Promise.all([db.vatProfile.findFirst({ where: { clientId: c.clientId, effectiveTo: null }, orderBy: { effectiveFrom: "desc" } }), db.deadline.findMany({ where: { clientId: c.clientId, type: "ust_voranmeldung" }, orderBy: { dueDate: "desc" }, take: 24 })]);
  const now = Date.now(); const open = dls.filter((d) => d.status !== "done").sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())[0];
  return { frequency: profile?.filingFrequency ?? null, kleinunternehmer: profile?.kleinunternehmer ?? false, standardRate: profile ? Number(profile.standardRate) : null, reducedRate: profile ? Number(profile.reducedRate) : null,
    current: open ? { dueDate: open.dueDate, overdue: open.dueDate.getTime() < now } : null,
    history: dls.map((d) => ({ id: d.id, dueDate: d.dueDate, filedAt: d.completedAt, status: d.status === "done" ? "filed" : d.dueDate.getTime() < now ? "overdue" : "upcoming" })) };
});
