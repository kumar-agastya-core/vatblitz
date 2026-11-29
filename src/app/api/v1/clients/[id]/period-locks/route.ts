import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL, WRITERS } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";

// Lock state is tracked independently here (decision: Festschreibung source of truth).
export const GET = croute(ALL, async (c) => {
  const locks = await db.periodLock.findMany({ where: { clientId: c.client.id }, orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }] });
  const unlocks = await db.activityLogEntry.findMany({ where: { firmId: c.s.firmId, clientId: c.client.id, action: "period.unlocked" }, orderBy: { createdAt: "desc" } });
  const users = await db.user.findMany({ where: { firmId: c.s.firmId }, select: { id: true, name: true } });
  const high = await db.exception.findMany({ where: { clientId: c.client.id, severity: "high", resolvedAt: null, dismissed: false }, select: { id: true, description: true, type: true } });
  return { blockedBy: high, items: locks.map((l) => { const u = unlocks.find((e) => (e.afterValue as any)?.periodYear === l.periodYear && (e.afterValue as any)?.periodMonth === l.periodMonth); return { ...l, lockedBy: users.find((x) => x.id === l.lockedByUserId)?.name ?? null, unlockReason: !l.lockedAt ? (u?.afterValue as any)?.reason ?? null : null, unlockedBy: !l.lockedAt && u ? users.find((x) => x.id === u.userId)?.name ?? null : null, unlockedAt: !l.lockedAt ? u?.createdAt ?? null : null }; }) };
});
export const POST = croute(WRITERS, async (c) => {
  const b = z.object({ year: z.number().int(), month: z.number().int().min(1).max(12) }).parse(await c.req.json());
  const blocking = await db.exception.findMany({ where: { clientId: c.client.id, severity: "high", resolvedAt: null, dismissed: false } }); // enforced server-side
  if (blocking.length) throw new HttpError(422, "Sperren blockiert durch offene Ausnahmen mit hoher Schwere", { exceptions: blocking.map((e) => ({ id: e.id, type: e.type, description: e.description })) });
  const where = { clientId_periodYear_periodMonth: { clientId: c.client.id, periodYear: b.year, periodMonth: b.month } };
  const before = await db.periodLock.findUnique({ where });
  const after = await db.periodLock.upsert({ where, update: { lockedAt: new Date(), lockedByUserId: c.s.userId }, create: { clientId: c.client.id, periodYear: b.year, periodMonth: b.month, lockedAt: new Date(), lockedByUserId: c.s.userId } });
  c.audit({ action: "period.locked", targetRef: `client/${c.client.id}`, before, after });
  return after;
});
