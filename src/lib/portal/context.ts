// The one permission-checked read layer for the portal (and, later, the AI concierge): pages read the precomputed ClientContext,
// never raw tables. Isolation is enforced in getClientContext(), once.
import { db } from "../db";
import { HttpError } from "../permissions";
import { computeCharts, computeLoans } from "./insights";

const desc = (k: string, p: Record<string, string | number> = {}) => "i18n:" + JSON.stringify({ k, p });
const num = (v: unknown) => Number(v ?? 0);

// ---- answerable exception config (a table, not if-statements) ----
const OLD_TEMPLATES = ["Was bedeutet die Beschreibung „{d}“ bei Ihren {plugin}-Buchungen?"]; // earlier default wording: upgraded in place if the firm never edited it
export const ANSWERABLE_DEFAULTS = [
  { exceptionType: "unclassified_invoice", questionTemplate: "Wofür war die Rechnung {nr} von {vendor} über {amount}?" },
  { exceptionType: "plugin_new_description", questionTemplate: "Auf Ihrer {plugin}-Abrechnung steht eine neue Position „{d}“. Können Sie uns kurz sagen, worum es sich dabei handelt?" },
];
/** Plugin line keys look like "Order|Promotion|Shipping" or "other-transaction|other-transaction|Storage Fee" (transaction-type|amount-type|description).
 *  Owners never see that: drop the generic transaction type and filler, split camelCase / dashes, join with " / ". */
export function humanizeDescription(key: string): string {
  const GENERIC = new Set(["other-transaction", "other", "other transaction", "order", "refund", "transaction", "n/a", ""]);
  const pretty = (x: string) => x.trim().replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").replace(/^./, (c) => c.toUpperCase());
  const parts = key.split("|").map((x) => x.trim()); const seen = new Set<string>(); const out: string[] = [];
  const keep = parts.filter((x, i) => !(GENERIC.has(x.toLowerCase()) && (parts.length > 1 || i > 0) && parts.some((y, j) => j !== i && !GENERIC.has(y.toLowerCase()))));
  for (const x of (keep.length ? keep : parts)) { const k = x.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(pretty(x)); } }
  return out.join(" / ") || pretty(key);
}
export async function ensureAnswerableDefaults(firmId: string) {
  for (const d of ANSWERABLE_DEFAULTS) {
    await db.answerableExceptionType.upsert({ where: { firmId_exceptionType: { firmId, exceptionType: d.exceptionType } }, update: {}, create: { firmId, ...d } });
    await db.answerableExceptionType.updateMany({ where: { firmId, exceptionType: d.exceptionType, questionTemplate: { in: OLD_TEMPLATES } }, data: { questionTemplate: d.questionTemplate } });
  }
}
/** One-off repair: re-render the stored question of OPEN exceptions (used after the humanisation fix). The owner's answer is untouched. */
export async function regenerateOpenQuestions(clientId?: string) {
  const open = await db.exception.findMany({ where: { ...(clientId ? { clientId } : {}), resolvedAt: null, dismissed: false, answerableByClient: true } });
  let n = 0; for (const e of open) { await ensureAnswerableDefaults((await db.client.findUniqueOrThrow({ where: { id: e.clientId } })).firmId); await db.exception.update({ where: { id: e.id }, data: { clientQuestion: null } }); await attachQuestion(e.id); n++; await refreshClientContext(e.clientId); }
  return n;
}
/** An exception's answerable key: the type, or a sub-type derived from its source reference. */
export const answerableKey = (type: string, ref: string) => type === "data_completeness" && ref.startsWith("plugin-desc/") ? "plugin_new_description" : type;

/** Written ONCE, when the exception is created (or the first time it is seen with a config entry): plain language, no accounting terms. */
export async function attachQuestion(exceptionId: string) {
  const ex = await db.exception.findUnique({ where: { id: exceptionId }, include: { client: true } }); if (!ex || ex.clientQuestion) return;
  const key = answerableKey(ex.type, ex.sourceRecordRef); const where = { firmId_exceptionType: { firmId: ex.client.firmId, exceptionType: key } };
  let cfg = await db.answerableExceptionType.findUnique({ where });
  if (!cfg && ANSWERABLE_DEFAULTS.some((d) => d.exceptionType === key)) { await ensureAnswerableDefaults(ex.client.firmId); cfg = await db.answerableExceptionType.findUnique({ where }); } // first use: seed the two default types (afterwards the firm's table is the truth)
  if (!cfg?.answerableByClient) return;
  const [kind, ref] = ex.sourceRecordRef.split("/"); let vars: Record<string, string | number> | null = null;
  if (kind === "voucher") { const v = await db.voucherMirror.findUnique({ where: { id: ref } }); if (v) vars = { nr: v.voucherNumber ?? "ohne Nummer", vendor: v.contactName ?? "einem unbekannten Lieferanten", amount: `${num(v.totalAmount).toFixed(2)} €` }; }
  if (kind === "plugin-desc") { const [cpId, ...rest] = ref.split(":"); const cp = await db.clientPlugin.findUnique({ where: { id: cpId }, include: { plugin: true } }); if (cp) vars = { d: humanizeDescription(rest.join(":")), plugin: cp.plugin.name }; }
  if (!vars) return;
  await db.exception.update({ where: { id: ex.id }, data: { answerableByClient: true, clientQuestion: desc(cfg.questionTemplate, vars) } });
}

// ---- context ----
export type CtxStatus = "green" | "amber" | "red";
export interface ClientContextData {
  nextDeadline: { type: string; dueAt: string } | null;
  vatPosition: null; // not derivable from the voucher mirror yet (no tax amounts); the field exists so pages and the agent keep one shape
  openExceptions: { id: string; clientQuestion: string; documentId?: string }[];
  answeredWaiting: { id: string; clientQuestion: string; answer: string; answeredAt: string }[];
  incomeSources: { name: string; connected: boolean }[];
  bankAccounts: { name: string; ibanMasked: string; balance: number; lastSyncedAt: string | null }[];
  bankSync: { connected: boolean; lastSyncedAt: string | null; unmatchedCount: number };
  receivables: { total: number; overdueCount: number }; payables: { total: number };
  charts: Awaited<ReturnType<typeof computeCharts>> | null;
  loans: Awaited<ReturnType<typeof computeLoans>>;
}

export async function computeClientContext(clientId: string) {
  let ex = await db.exception.findMany({ where: { clientId, resolvedAt: null, dismissed: false }, orderBy: { openedAt: "asc" } });
  const missing = ex.filter((e) => !e.clientQuestion);
  if (missing.length) { for (const e of missing) await attachQuestion(e.id); ex = await db.exception.findMany({ where: { clientId, resolvedAt: null, dismissed: false }, orderBy: { openedAt: "asc" } }); } // backfill exceptions that predate the config entry
  const answerable = ex.filter((e) => e.answerableByClient && e.clientQuestion);
  const mine = answerable.filter((e) => !e.clientAnswer);
  const vouchers = await db.voucherMirror.findMany({ where: { id: { in: mine.filter((e) => e.sourceRecordRef.startsWith("voucher/")).map((e) => e.sourceRecordRef.split("/")[1]) } }, select: { id: true, lexwareVoucherId: true } });
  const docs = await db.stagedDocument.findMany({ where: { clientId, lexwareVoucherId: { in: vouchers.map((v) => v.lexwareVoucherId) } }, select: { id: true, lexwareVoucherId: true } });
  const docFor = (ref: string) => { const v = vouchers.find((x) => x.id === ref.split("/")[1]); return v ? docs.find((d) => d.lexwareVoucherId === v.lexwareVoucherId)?.id : undefined; };
  const [dl, plugins, accounts, unmatched, recv, pay, events] = await Promise.all([
    db.deadline.findFirst({ where: { clientId, status: { not: "done" } }, orderBy: { dueDate: "asc" } }),
    db.clientPlugin.findMany({ where: { clientId }, include: { plugin: true } }),
    db.bankAccount.findMany({ where: { clientId } }),
    db.bankTransaction.count({ where: { clientId, matchStatus: "unmatched" } }),
    db.voucherMirror.findMany({ where: { clientId, archived: false, voucherType: "salesinvoice", voucherStatus: "open" }, select: { openAmount: true, dueDate: true } }),
    db.voucherMirror.findMany({ where: { clientId, archived: false, voucherType: "purchaseinvoice", voucherStatus: "open" }, select: { openAmount: true } }),
    db.portalEvent.findMany({ where: { clientId }, orderBy: { at: "desc" }, take: 10 }),
  ]);
  const data: ClientContextData = {
    nextDeadline: dl ? { type: dl.type, dueAt: dl.dueDate.toISOString() } : null, vatPosition: null,
    openExceptions: mine.map((e) => ({ id: e.id, clientQuestion: e.clientQuestion!, documentId: docFor(e.sourceRecordRef) })),
    answeredWaiting: answerable.filter((e) => e.clientAnswer).map((e) => ({ id: e.id, clientQuestion: e.clientQuestion!, answer: (e.clientAnswer as any).text, answeredAt: (e.clientAnswer as any).answeredAt })),
    incomeSources: plugins.map((p) => ({ name: p.plugin.name, connected: p.status === "connected" })),
    bankAccounts: accounts.map((a) => ({ name: a.displayName, ibanMasked: a.ibanMasked, balance: num(a.currentBalance), lastSyncedAt: a.lastSyncedAt?.toISOString() ?? null })),
    bankSync: { connected: accounts.some((a) => a.status === "connected"), lastSyncedAt: accounts.map((a) => a.lastSyncedAt?.getTime() ?? 0).sort((a, b) => b - a)[0] ? new Date(Math.max(...accounts.map((a) => a.lastSyncedAt?.getTime() ?? 0))).toISOString() : null, unmatchedCount: unmatched },
    receivables: { total: recv.reduce((s, v) => s + num(v.openAmount), 0), overdueCount: recv.filter((v) => v.dueDate && v.dueDate < new Date()).length },
    payables: { total: pay.reduce((s, v) => s + num(v.openAmount), 0) },
    charts: await computeCharts(clientId).catch(() => null), loans: await computeLoans(clientId),
  };
  // traffic light: red = something late or high severity; amber = the owner (or the firm) has open work; green = nothing outstanding
  const late = ex.some((e) => e.severity === "high") || (dl && dl.dueDate < new Date());
  const n = mine.length;
  const status: CtxStatus = late ? "red" : n > 0 || ex.length > 0 ? "amber" : "green";
  const statusLine = status === "red" ? desc("Etwas ist überfällig – Ihr Buchhalter kümmert sich darum")
    : n === 1 ? desc("Eine Sache braucht Ihre Eingabe, nichts Dringendes")
    : n > 0 ? desc("{n} Dinge brauchen Ihre Eingabe, nichts Dringendes", { n })
    : status === "amber" ? desc("Ihr Buchhalter arbeitet an offenen Punkten – von Ihnen wird nichts gebraucht")
    : desc("Alles in Ordnung – gerade braucht nichts Ihre Aufmerksamkeit");
  const row = { computedAt: new Date(), status, statusLine, data: data as never };
  await db.clientContext.upsert({ where: { clientId }, update: row, create: { clientId, ...row } });
  return { clientId, ...row, data, recentActivity: events };
}
export const refreshClientContext = (clientId: string) => computeClientContext(clientId).catch((e) => console.error("[portal] context refresh failed", e));

export type Caller = { kind: "portal"; clientId: string } | { kind: "firm"; firmId: string };
/** The isolation boundary. A portal caller gets exactly its own client; a firm caller any client of its firm. */
export async function getClientContext(caller: Caller, clientId: string) {
  if (caller.kind === "portal" && caller.clientId !== clientId) throw new HttpError(403, "Keine Berechtigung");
  if (caller.kind === "firm" && !(await db.client.findFirst({ where: { id: clientId, firmId: caller.firmId }, select: { id: true } }))) throw new HttpError(404, "Mandant nicht gefunden");
  const row = await db.clientContext.findUnique({ where: { clientId } });
  const fresh = row && "loans" in (row.data as object) && !!(row.data as any).charts?.monthly && Date.now() - row.computedAt.getTime() < 5 * 60_000 ? row : null; // sync-time refresh keeps it current; this is only the safety net for clients that never synced
  const base = fresh ?? await computeClientContext(clientId);
  const recentActivity = await db.portalEvent.findMany({ where: { clientId }, orderBy: { at: "desc" }, take: 10 });
  return { clientId, computedAt: base.computedAt, status: base.status as CtxStatus, statusLine: base.statusLine, ...(base.data as unknown as ClientContextData), recentActivity };
}

export const logPortalEvent = (clientId: string, type: string, payload: Record<string, unknown> = {}) => db.portalEvent.create({ data: { clientId, type, payload: payload as never } });
