import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { decorateEntries } from "@/lib/activity";
import { listReview } from "@/lib/automation/review";
import { automationRunnable } from "@/lib/automation/config";
import { pendingCounts } from "@/lib/automation/approvals";

export const GET = croute(ALL, async (c) => {
  const id = c.client.id; const firm = await db.firm.findUniqueOrThrow({ where: { id: c.s.firmId } });
  const now = new Date(); const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const [lock, openEx, highEx, nextDl, conn, plugins, log] = await Promise.all([
    db.periodLock.findUnique({ where: { clientId_periodYear_periodMonth: { clientId: id, periodYear: now.getFullYear(), periodMonth: now.getMonth() + 1 } } }),
    db.exception.count({ where: { clientId: id, resolvedAt: null, dismissed: false } }),
    db.exception.count({ where: { clientId: id, resolvedAt: null, dismissed: false, severity: "high" } }),
    db.deadline.findFirst({ where: { clientId: id, status: { not: "done" } }, orderBy: { dueDate: "asc" } }),
    db.integrationConnection.findUnique({ where: { clientId: id } }),
    db.clientPlugin.findMany({ where: { clientId: id }, include: { plugin: true } }),
    db.activityLogEntry.findMany({ where: { firmId: c.s.firmId, clientId: id }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  const stale = !!conn?.lastSyncedAt && Date.now() - conn.lastSyncedAt.getTime() > firm.staleSyncThresholdHours * 36e5;
  const remaining = conn ? Math.max(0, conn.syncTotal - conn.syncDone) : 0;
  const live = conn?.sourceSystem === "lexoffice" && conn.status !== "not_connected";
  const approvals = live ? await pendingCounts(id) : { vendors: 0, enrichments: 0 };
  const waiting = new Set(live ? (await db.contactCreationRequest.findMany({ where: { clientId: id, status: "pending" }, select: { files: true } })).flatMap((r) => r.files) : []); // already shown as new-vendor requests
  const reviewN = live ? listReview(id).filter((x) => !waiting.has(x.file)).length : 0;
  // First-run checklist (Lexware clients only): shown on the overview until every step is done.
  const setup = live ? [
    { key: "lexware", done: conn!.status === "connected", href: `/clients/${id}/integrations` },
    { key: "vat", done: !!c.client.vatId, href: `/clients/${id}/settings` },
    { key: "iban", done: c.client.ibans.length > 0, href: `/clients/${id}/settings` },
    { key: "categories", done: (await db.postingCategory.count({ where: { clientId: id } })) > 0, href: `/clients/${id}/integrations?tab=data` },
    ...(automationRunnable() ? [{ key: "run", done: (await db.automationRun.count({ where: { clientId: id, status: "ok" } })) > 0, href: `/clients/${id}/integrations` }] : []), // mock mode cannot run the tool: no point asking for a first run
  ] : [];
  return {
    approvals: { ...approvals, review: reviewN, total: approvals.vendors + approvals.enrichments + reviewN }, setup: setup.every((x) => x.done) ? [] : setup,
    client: c.client, period: { year: now.getFullYear(), month: now.getMonth() + 1, locked: !!lock?.lockedAt, prevYear: prev.getFullYear(), prevMonth: prev.getMonth() + 1 },
    exceptions: { open: openEx, hasHigh: highEx > 0 }, nextDeadline: nextDl,
    sync: conn ? { status: conn.status, sourceSystem: conn.sourceSystem, lastSyncedAt: conn.lastSyncedAt, stale, phase: conn.syncPhase, done: conn.syncDone, total: conn.syncTotal, dashboardReady: conn.dashboardReady, etaMinutes: Math.ceil(remaining / 120) } : null,
    syncInProgress: !!conn && conn.sourceSystem === "lexoffice" && (conn.syncPhase === "queued" || conn.syncPhase === "backfill_recent"),
    plugins: plugins.map((p) => ({ id: p.id, name: p.plugin.name, category: p.plugin.category, status: p.status, channelScope: p.channelScope })),
    activity: await decorateEntries(c.s.firmId, log),
  };
});
