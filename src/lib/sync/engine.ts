import crypto from "crypto";
import { db } from "../db";
import { getSecret, putSecret } from "../vault";
import { lexwareFor, lexwareMode } from "../lexware";
import { automationEnabled } from "../automation/config";
import { refreshClientEnv } from "../automation/env";
import { AuthError, LexwareError, VoucherDetail } from "../lexware/types";
import { enqueue, registerHandler } from "../jobs";
import { REPORTABLE, resolveAccount } from "./mapping";
import { attachQuestion, refreshClientContext } from "../portal/context";

export const appUrl = () => process.env.APP_URL ?? "http://localhost:3000";
export const EVENT_TYPES = ["invoice.created", "invoice.changed", "invoice.status.changed", "invoice.deleted", "credit-note.created", "credit-note.changed", "credit-note.deleted", "voucher.created", "voucher.changed", "voucher.status.changed", "voucher.deleted", "payment.changed", "contact.created", "contact.changed", "contact.deleted", "down-payment-invoice.created", "down-payment-invoice.changed", "down-payment-invoice.deleted"];

/** Exception descriptions are stored language-neutral ("i18n:{k,p}") and rendered in the UI language. */
export const desc = (k: string, p: Record<string, string | number> = {}) => "i18n:" + JSON.stringify({ k, p });

export const webhookToken = (secret: string, clientId: string) => crypto.createHmac("sha256", secret).update(clientId).digest("base64url");
export function verifyWebhookToken(secret: string, clientId: string, token: string) {
  const a = Buffer.from(webhookToken(secret, clientId)), b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function ensureException(clientId: string, type: any, severity: "low" | "medium" | "high", description: string, ref: string) {
  const open = await db.exception.findFirst({ where: { clientId, type, sourceRecordRef: ref, resolvedAt: null, dismissed: false } });
  if (open) return open;
  const a = await db.clientAssignment.findFirst({ where: { clientId, user: { role: "bookkeeper" } } });
  const created = await db.exception.create({ data: { clientId, type, severity, description, sourceRecordRef: ref, assignedUserId: a?.userId ?? null } });
  await attachQuestion(created.id).catch(() => {}); // portal: plain-language question, written once at creation (only for types the firm marked answerable)
  void refreshClientContext(clientId);
  return created;
}
export const resolveExceptions = (clientId: string, type: any, ref: string, note: string) =>
  db.exception.updateMany({ where: { clientId, type, sourceRecordRef: ref, resolvedAt: null, dismissed: false }, data: { resolvedAt: new Date(), resolutionNote: note } });

export async function ctxFor(clientId: string) {
  const client = await db.client.findUniqueOrThrow({ where: { id: clientId }, include: { firm: true } });
  const conn = await db.integrationConnection.findUnique({ where: { clientId } });
  if (!conn || conn.sourceSystem !== "lexoffice") throw new Error("no lexoffice connection");
  const { apiKey } = await getSecret(conn.credentialsRef);
  return { client, firm: client.firm, conn, apiKey, api: lexwareFor(apiKey, clientId) };
}
type Ctx = Awaited<ReturnType<typeof ctxFor>>;

/** 401 tracking: token.revoked or 3 consecutive 401s -> needs_reauth. Never flips back to connected here. */
export async function markNeedsReauth(clientId: string, reason: string) {
  await db.integrationConnection.update({ where: { clientId }, data: { status: "needs_reauth", lastError: reason } });
  await db.client.update({ where: { id: clientId }, data: { status: "needs_attention" } });
  await ensureException(clientId, "sync_error", "high", desc("Lexware-Zugang abgelaufen – bitte neuen API-Schlüssel hinterlegen"), "connection/reauth");
}
export async function tracked<T>(clientId: string, fn: () => Promise<T>): Promise<T> {
  try {
    const r = await fn();
    await db.integrationConnection.updateMany({ where: { clientId, consecutive401: { gt: 0 } }, data: { consecutive401: 0 } });
    return r;
  } catch (e) {
    if (e instanceof AuthError) {
      const c = await db.integrationConnection.update({ where: { clientId }, data: { consecutive401: { increment: 1 } } });
      if (c.consecutive401 >= 3) await markNeedsReauth(clientId, "3× 401 Unauthorized");
    } else if (!(e instanceof LexwareError && e.status === 404)) {
      await db.integrationConnection.updateMany({ where: { clientId }, data: { lastError: String((e as Error).message).slice(0, 300) } });
    }
    throw e;
  }
}

export async function profileChecks(ctx: { client: { id: string } }, profile: { smallBusiness: boolean; businessFeatures: string[]; companyName: string }) {
  const id = ctx.client.id;
  if (!profile.businessFeatures.includes("BOOKKEEPING")) await ensureException(id, "sync_error", "medium", desc("Lexware-Tarif ohne Buchhaltung (BOOKKEEPING) – Belegdaten sind eingeschränkt"), "profile/businessFeatures");
  else await resolveExceptions(id, "sync_error", "profile/businessFeatures", "Tarif enthält BOOKKEEPING");
  const vp = await db.vatProfile.findFirst({ where: { clientId: id, effectiveTo: null }, orderBy: { effectiveFrom: "desc" } });
  if (vp && vp.kleinunternehmer !== profile.smallBusiness) await ensureException(id, "sync_error", "medium", desc("Lexware meldet Kleinunternehmer = {lexware}, VAT-Profil sagt {ours}", { lexware: profile.smallBusiness ? "ja" : "nein", ours: vp.kleinunternehmer ? "ja" : "nein" }), "profile/smallBusiness");
  else await resolveExceptions(id, "sync_error", "profile/smallBusiness", "Profil stimmt überein");
}

export async function connectLexware(clientId: string, firmId: string, apiKey: string) {
  const client = await db.client.findFirstOrThrow({ where: { id: clientId, firmId } });
  const api = lexwareFor(apiKey, clientId);
  const profile = await api.profile(); // throws on bad key -> nothing saved
  const prev = await db.integrationConnection.findUnique({ where: { clientId } });
  if (prev?.webhookSecret) { // replace old subscriptions
    const old = await db.webhookSubscription.findMany({ where: { clientId, status: "active" } });
    try { const oldKey = (await getSecret(prev.credentialsRef)).apiKey; const oapi = lexwareFor(oldKey, clientId); for (const s of old) await oapi.deleteSubscription(s.lexwareSubscriptionId).catch(() => {}); } catch {}
    await db.webhookSubscription.updateMany({ where: { clientId }, data: { status: "deleted" } });
  }
  const ref = await putSecret(firmId, { apiKey });
  const secret = prev?.webhookSecret ?? crypto.randomBytes(24).toString("hex");
  const data = { sourceSystem: "lexoffice" as const, status: "connected" as const, credentialsRef: ref, lastError: null, companyName: profile.companyName, taxType: profile.taxType, smallBusiness: profile.smallBusiness, businessFeatures: profile.businessFeatures, consecutive401: 0, webhookSecret: secret, nameMismatch: profile.companyName.trim().toLowerCase() !== client.name.trim().toLowerCase(), syncPhase: "queued", syncDone: 0, syncTotal: 0, dashboardReady: false };
  const conn = await db.integrationConnection.upsert({ where: { clientId }, update: data, create: { clientId, ...data } });
  await resolveExceptions(clientId, "sync_error", "connection/reauth", "Neuer Schlüssel hinterlegt");
  const callbackUrl = `${appUrl()}/webhooks/lexware/${clientId}/${webhookToken(secret, clientId)}`;
  for (const eventType of EVENT_TYPES) {
    const s = await api.createSubscription(eventType, callbackUrl);
    await db.webhookSubscription.create({ data: { clientId, eventType, lexwareSubscriptionId: s.subscriptionId, callbackUrl } });
  }
  await profileChecks({ client }, profile);
  await refreshClientEnv(clientId); // key (re)connected / rotated -> regenerate the invoice-automation .env
  await enqueue("backfill_recent", clientId, {}, { priority: 1 }); // returns immediately; onboarding never waits on backfill
  return { profile, tierGap: !profile.businessFeatures.includes("BOOKKEEPING"), nameMismatch: data.nameMismatch };
}

const CAT_NAME: Record<string, string> = {};
export async function catName(id: string) { if (!CAT_NAME[id]) { const { MOCK_CATEGORIES } = await import("../lexware/categories"); for (const c of MOCK_CATEGORIES) CAT_NAME[c.id] = c.name; } return CAT_NAME[id] ?? id; }

export async function upsertVoucher(ctx: Ctx, v: VoucherDetail, fetchPayment: boolean) {
  const { client, firm } = ctx;
  const account = await resolveAccount(firm.id, client.skrVersion, v.categoryId);
  const pm = v.remark?.match(/\[VB:([^\]]+)\]/);
  const mapping = pm ? await db.pluginTransactionMapping.findFirst({ where: { clientId: client.id, pluginTransactionId: pm[1] } }) : null;
  const data = { voucherType: v.voucherType, voucherStatus: v.voucherStatus, voucherNumber: v.voucherNumber, voucherDate: new Date(v.voucherDate), dueDate: v.dueDate ? new Date(v.dueDate) : null, contactName: v.contactName, contactId: v.contactId, totalAmount: v.totalAmount, openAmount: v.openAmount, lexwareCategoryId: v.categoryId, accountNumber: account, remark: v.remark, archived: v.archived, lexwareUpdatedAt: new Date(v.updatedDate), syncedAt: new Date(), origin: (mapping ? "plugin" : "lexware_native") as "plugin" | "lexware_native", pluginMappingId: mapping?.id ?? null };
  const m = await db.voucherMirror.upsert({ where: { clientId_lexwareVoucherId: { clientId: client.id, lexwareVoucherId: v.id } }, update: data, create: { clientId: client.id, lexwareVoucherId: v.id, ...data } });
  const reportable = (REPORTABLE as readonly string[]).includes(v.voucherStatus);
  if (!account && reportable) await ensureException(client.id, "unclassified_invoice", "medium", desc("Kategorie „{category}“ ist keinem Konto zugeordnet (Beleg {voucher})", { category: await catName(v.categoryId), voucher: v.voucherNumber ?? v.id.slice(0, 8) }), `voucher/${m.id}`);
  else if (account) await resolveExceptions(client.id, "unclassified_invoice", `voucher/${m.id}`, "Konto zugeordnet");
  if (fetchPayment && v.voucherStatus === "open") {
    const p = await tracked(client.id, () => ctx.api.payments(v.id)).catch(() => null);
    if (p) { const pd = { openAmount: p.openAmount, paymentStatus: p.paymentStatus, paidDate: p.paidDate ? new Date(p.paidDate) : null, paymentItems: p.paymentItems as never, syncedAt: new Date() }; await db.paymentMirror.upsert({ where: { voucherMirrorId: m.id }, update: pd, create: { clientId: client.id, voucherMirrorId: m.id, ...pd } }); }
  }
  return m;
}
/** Re-run category resolution for vouchers of a firm after a CategoryMapping was added (resolves their exceptions). */
export async function reapplyMapping(firmId: string, skr: "SKR03" | "SKR04", categoryId: string, accountNumber: string) {
  const vs = await db.voucherMirror.findMany({ where: { client: { firmId, skrVersion: skr }, lexwareCategoryId: categoryId, accountNumber: null } });
  for (const v of vs) { await db.voucherMirror.update({ where: { id: v.id }, data: { accountNumber } }); await resolveExceptions(v.clientId, "unclassified_invoice", `voucher/${v.id}`, "Konto zugeordnet"); }
  return vs.length;
}

function fiscalCutoff(startMonth: number) { // start of the prior fiscal year
  const now = new Date(); let y = now.getFullYear(); if (now.getMonth() + 1 < startMonth) y -= 1;
  return new Date(Date.UTC(y - 1, startMonth - 1, 1));
}
export async function syncCategories(ctx: Ctx) {
  const cats = await tracked(ctx.client.id, () => ctx.api.postingCategories()); const now = new Date();
  for (const c of cats) { const f = { name: c.name, type: c.type, groupName: c.groupName, splitAllowed: c.splitAllowed, contactRequired: c.contactRequired, syncedAt: now }; await db.postingCategory.upsert({ where: { clientId_lexwareId: { clientId: ctx.client.id, lexwareId: c.id } }, update: f, create: { clientId: ctx.client.id, lexwareId: c.id, ...f } }); }
  await db.postingCategory.deleteMany({ where: { clientId: ctx.client.id, syncedAt: { lt: now } } }); // categories removed in Lexware disappear here too
  return cats.length;
}
export async function syncContacts(ctx: Ctx) {
  for (let page = 0; ; page++) {
    const r = await tracked(ctx.client.id, () => ctx.api.contacts(page, 100));
    for (const c of r.content) { const f = { displayName: c.displayName, roles: c.roles, email: c.email, phone: c.phone, vatId: c.vatId ?? null, taxNumber: c.taxNumber ?? null, street: c.street ?? null, zip: c.zip ?? null, city: c.city ?? null, countryCode: c.countryCode ?? null }; await db.contactMirror.upsert({ where: { clientId_lexwareContactId: { clientId: ctx.client.id, lexwareContactId: c.id } }, update: { ...f, syncedAt: new Date() }, create: { clientId: ctx.client.id, lexwareContactId: c.id, ...f } }); } // IBAN is not in Lexware's contact schema: keep the locally learned value
    if (r.last) break;
  }
  await setWatermark(ctx.client.id, "contact", new Date());
}
export async function setWatermark(clientId: string, resourceType: "voucher" | "contact" | "payment", at: Date) {
  const w = await db.syncWatermark.findUnique({ where: { clientId_resourceType: { clientId, resourceType } } });
  const next = w && w.lastSyncedAt > at ? w.lastSyncedAt : at; // never regress
  await db.syncWatermark.upsert({ where: { clientId_resourceType: { clientId, resourceType } }, update: { lastSyncedAt: next }, create: { clientId, resourceType, lastSyncedAt: next } });
}

async function pass(ctx: Ctx, mode: "recent" | "history", startPage: number) {
  const cutoff = fiscalCutoff(ctx.client.fiscalYearStartMonth); let maxUpdated = new Date(0); let stoppedAt: number | null = null;
  for (let page = startPage; ; page++) {
    const r = await tracked(ctx.client.id, () => ctx.api.voucherlist({ page, size: 250 }));
    if (page === startPage && mode === "recent") await db.integrationConnection.update({ where: { clientId: ctx.client.id }, data: { syncTotal: r.totalElements } });
    for (const row of r.content) {
      const recent = new Date(row.voucherDate) >= cutoff; if ((mode === "recent") !== recent) continue;
      if (mode === "history") { const ex = await db.voucherMirror.findUnique({ where: { clientId_lexwareVoucherId: { clientId: ctx.client.id, lexwareVoucherId: row.id } } }); if (ex?.lexwareUpdatedAt && ex.lexwareUpdatedAt >= new Date(row.updatedDate)) { await db.integrationConnection.update({ where: { clientId: ctx.client.id }, data: { syncDone: { increment: 1 } } }); continue; } }
      const detail = await tracked(ctx.client.id, () => ctx.api.voucher(row.id));
      await upsertVoucher(ctx, detail, true);
      if (new Date(row.updatedDate) > maxUpdated) maxUpdated = new Date(row.updatedDate);
      await db.integrationConnection.update({ where: { clientId: ctx.client.id }, data: { syncDone: { increment: 1 } } });
    }
    if (mode === "recent" && r.content.length && new Date(r.content[r.content.length - 1].voucherDate) < cutoff) { stoppedAt = r.last ? null : page + 1; break; }
    if (r.last) break;
  }
  return { maxUpdated, moreHistory: mode === "recent" };
}

registerHandler("backfill_recent", async (j) => {
  const ctx = await ctxFor(j.clientId!); const id = ctx.client.id;
  await db.integrationConnection.update({ where: { clientId: id }, data: { syncPhase: "backfill_recent", syncDone: 0 } });
  await syncContacts(ctx); await syncCategories(ctx).catch(() => 0);
  const r = await pass(ctx, "recent", 0);
  await setWatermark(id, "voucher", r.maxUpdated.getTime() ? r.maxUpdated : new Date()); await setWatermark(id, "payment", new Date());
  await db.integrationConnection.update({ where: { clientId: id }, data: { dashboardReady: true, status: "connected", lastSyncedAt: new Date(), lastError: null, syncPhase: "backfill_history" } });
  if (!(await db.exception.count({ where: { clientId: id, type: "sync_error", resolvedAt: null, dismissed: false, severity: "high" } }))) await db.client.updateMany({ where: { id, status: "needs_attention" }, data: { status: "active" } });
  await enqueue("backfill_history", id, {}, { priority: 8 }); // lower priority than any webhook / pass-1 work
});
registerHandler("backfill_history", async (j) => {
  const ctx = await ctxFor(j.clientId!);
  await pass(ctx, "history", 0);
  await db.integrationConnection.update({ where: { clientId: ctx.client.id }, data: { syncPhase: "idle", lastSyncedAt: new Date() } }); void refreshClientContext(ctx.client.id); // portal snapshot
});
registerHandler("webhook_fetch", async (j) => {
  const ctx = await ctxFor(j.clientId!); const { eventType, resourceId } = j.payload as { eventType: string; resourceId: string };
  const id = ctx.client.id;
  if (/\.deleted$/.test(eventType)) { await db.voucherMirror.updateMany({ where: { clientId: id, lexwareVoucherId: resourceId }, data: { archived: true, syncedAt: new Date() } }); }
  else if (eventType.startsWith("payment.")) {
    const m = await db.voucherMirror.findUnique({ where: { clientId_lexwareVoucherId: { clientId: id, lexwareVoucherId: resourceId } } });
    if (m) { const v = await tracked(id, () => ctx.api.voucher(resourceId)); await upsertVoucher(ctx, v, true); }
  } else if (eventType.startsWith("contact.")) await syncContacts(ctx);
  else { const v = await tracked(id, () => ctx.api.voucher(resourceId)); await upsertVoucher(ctx, v, true); await setWatermark(id, "voucher", new Date(v.updatedDate)); }
  await db.integrationConnection.update({ where: { clientId: id }, data: { lastSyncedAt: new Date(), lastError: null } }); void refreshClientContext(id); // portal snapshot
});
registerHandler("safety_poll", async (j) => {
  const ctx = await ctxFor(j.clientId!); const id = ctx.client.id;
  const w = await db.syncWatermark.findUnique({ where: { clientId_resourceType: { clientId: id, resourceType: "voucher" } } });
  const from = w?.lastSyncedAt; // updatedDateFrom never regresses past the stored watermark, even on manual re-sync
  let max = w?.lastSyncedAt ?? new Date(0);
  for (let page = 0; ; page++) {
    const r = await tracked(id, () => ctx.api.voucherlist({ page, size: 250, updatedDateFrom: from?.toISOString() }));
    for (const row of r.content) {
      const m = await db.voucherMirror.findUnique({ where: { clientId_lexwareVoucherId: { clientId: id, lexwareVoucherId: row.id } } });
      if (m?.lexwareUpdatedAt && m.lexwareUpdatedAt >= new Date(row.updatedDate)) continue;
      await upsertVoucher(ctx, await tracked(id, () => ctx.api.voucher(row.id)), true);
      if (new Date(row.updatedDate) > max) max = new Date(row.updatedDate);
    }
    if (r.last) break;
  }
  await setWatermark(id, "voucher", max); // honest "last checked": always bumps the connection timestamp, even if nothing changed
  const cur = await db.integrationConnection.findUnique({ where: { clientId: id } });
  await db.integrationConnection.update({ where: { clientId: id }, data: { lastSyncedAt: new Date(), lastError: null, ...(cur?.status === "error" ? { status: "connected" as const } : {}) } });
  if (cur?.status === "error") await resolveExceptions(id, "sync_error", "connection/stale", "Synchronisierung wieder aktuell");
});

/** Recurring work: safety-net poll, weekly plugin reconciliation, stale-sync detection, pending plugin pushes. */
export async function scheduler() {
  const conns = await db.integrationConnection.findMany({ where: { sourceSystem: "lexoffice", status: { in: ["connected", "error"] }, dashboardReady: true }, include: { client: { include: { firm: true } } } });
  for (const c of conns) {
    const stale = c.client.firm.staleSyncThresholdHours;
    const pending = await db.job.count({ where: { clientId: c.clientId, type: "safety_poll", status: { in: ["queued", "running"] } } });
    const last = await db.job.findFirst({ where: { clientId: c.clientId, type: "safety_poll", status: "done" }, orderBy: { updatedAt: "desc" } });
    if (!pending && (!last || Date.now() - last.updatedAt.getTime() > (stale / 2) * 36e5)) await enqueue("safety_poll", c.clientId, {}, { priority: 6 });
    const rec = await db.job.findFirst({ where: { clientId: c.clientId, type: "plugin_reconcile", status: { in: ["done", "queued", "running"] } }, orderBy: { createdAt: "desc" } });
    if (!rec || (rec.status === "done" && Date.now() - rec.updatedAt.getTime() > 7 * 864e5)) await enqueue("plugin_reconcile", c.clientId, {}, { priority: 7 });
    // silently dead webhook subscriptions produce no error — flag staleness ourselves
    if (c.lastSyncedAt && Date.now() - c.lastSyncedAt.getTime() > stale * 36e5 && c.status === "connected") {
      await db.integrationConnection.update({ where: { clientId: c.clientId }, data: { status: "error", lastError: "Keine erfolgreiche Synchronisierung innerhalb der Frist" } });
      await db.client.update({ where: { id: c.clientId }, data: { status: "needs_attention" } });
      await ensureException(c.clientId, "sync_error", "high", desc("Keine erfolgreiche Synchronisierung seit über {h} Stunden", { h: stale }), "connection/stale");
    }
    // Invoice automation (Lexware "Zu prüfen" inbox -> Claude -> voucher): same 6-hour cadence as the plugin polling. Live Lexware only – the mock server has no inbox to read.
    if (lexwareMode() === "live" && automationEnabled()) {
      const lastRun = await db.job.findFirst({ where: { clientId: c.clientId, type: "invoice_automation" }, orderBy: { createdAt: "desc" } });
      if (!lastRun || (["done", "failed"].includes(lastRun.status) && Date.now() - lastRun.updatedAt.getTime() > 6 * 36e5)) await enqueue("invoice_automation", c.clientId, { trigger: "schedule" }, { priority: 6 });
    }
    // Plugins are polled on a schedule (Amazon settlement reports can never be requested on demand); new batches are then pushed per revenue category.
    const lastPoll = await db.job.findFirst({ where: { clientId: c.clientId, type: "plugin_poll" }, orderBy: { createdAt: "desc" } });
    if (!lastPoll || (lastPoll.status === "done" && Date.now() - lastPoll.updatedAt.getTime() > 6 * 36e5)) await enqueue("plugin_poll", c.clientId, {}, { priority: 5 });
    const open = await db.pluginSettlementBatch.findMany({ where: { clientId: c.clientId, status: { in: ["open", "reconciled"] } }, include: { lines: true, mappings: true } });
    const todo = open.some((b) => new Set(b.lines.filter((l) => Math.abs(Number(l.amount)) >= 0.005).map((l) => l.revenueCategory)).size > b.mappings.filter((m) => m.status === "confirmed").length);
    if (todo && !(await db.job.count({ where: { clientId: c.clientId, type: "plugin_push", status: { in: ["queued", "running"] } } }))) await enqueue("plugin_push", c.clientId, {}, { priority: 4 });
  }
}
