import { refreshClientContext } from "./portal/context";
import crypto from "crypto";
import { db } from "./db";
import { REPORTABLE } from "./sync/mapping";
import { desc, ensureException, resolveExceptions } from "./sync/engine";
import { refreshBatchStatus } from "./sync/plugin-push";

// Provider-agnostic: swap `mockProvider` for finAPI / GoCardless etc. Lexware has no bank API, so bank truth is first-party.
export interface BankProvider {
  name: string;
  connect(clientId: string): Promise<{ externalAccountId: string; ibanMasked: string; displayName: string; balance: number; transactions: { id: string; date: Date; amount: number; description: string; counterparty: string | null }[] }>;
}
const rnd = (seed: string) => { let h = parseInt(crypto.createHash("sha1").update(seed).digest("hex").slice(0, 8), 16); return () => ((h = (h * 1664525 + 1013904223) >>> 0) / 4294967296); };

export const mockProvider: BankProvider = {
  name: "MockBank",
  async connect(clientId) {
    const r = rnd(clientId);
    const paid = await db.voucherMirror.findMany({ where: { clientId, voucherStatus: { in: ["paid", "paidoff"] }, archived: false }, include: { payment: true }, orderBy: { voucherDate: "desc" }, take: 80 });
    const tx = paid.filter(() => r() < 0.88).map((v) => {
      const sign = v.voucherType.startsWith("sales") ? (v.voucherType === "salesinvoice" ? 1 : -1) : v.voucherType === "purchaseinvoice" ? -1 : 1;
      const date = v.payment?.paidDate ?? new Date(v.voucherDate.getTime() + 10 * 864e5);
      return { id: `tx-${v.id.slice(0, 12)}`, date, amount: sign * Number(v.totalAmount), description: `${v.voucherNumber ?? ""} ${v.contactName ?? ""}`.trim(), counterparty: v.contactName };
    });
    // One deposit per plugin settlement batch = the NET of all its vouchers (many-to-one). The newest batch has no deposit yet.
    const batches = await db.pluginSettlementBatch.findMany({ where: { clientId, status: { not: "mismatch" } }, include: { clientPlugin: { include: { plugin: true } } }, orderBy: { periodStart: "desc" } });
    batches.slice(1).forEach((b) => { const date = b.depositDate ?? new Date((b.periodEnd ?? b.periodStart).getTime() + 2 * 864e5); if (date <= new Date()) tx.push({ id: `tx-batch-${b.id.slice(0, 12)}`, date, amount: Number(b.totalNetAmount), description: `${b.clientPlugin.plugin.name.toUpperCase()} ${b.externalSettlementId}`, counterparty: b.clientPlugin.plugin.name }); });
    for (let i = 0; i < 14; i++) tx.push({ id: `tx-noise-${i}`, date: new Date(Date.now() - Math.floor(r() * 150) * 864e5), amount: -Math.round((8 + r() * 900) * 100) / 100, description: ["Kontoführungsgebühr", "Versicherung", "Tankstelle", "SEPA-Lastschrift", "Online-Dienst"][i % 5], counterparty: null });
    const balance = Math.round((8000 + r() * 40000) * 100) / 100;
    return { externalAccountId: `acc-${clientId.slice(0, 8)}`, ibanMasked: `DE89 **** **** ${String(1000 + Math.floor(r() * 8999)).slice(0, 4)} 00`, displayName: "Geschäftskonto", balance, transactions: tx };
  },
};

export async function connectBank(clientId: string, provider: BankProvider = mockProvider) {
  const c = await provider.connect(clientId);
  const acc = await db.bankAccount.upsert({ where: { id: (await db.bankAccount.findFirst({ where: { clientId, externalAccountId: c.externalAccountId } }))?.id ?? "00000000-0000-0000-0000-000000000000" }, update: { currentBalance: c.balance, lastSyncedAt: new Date(), status: "connected" }, create: { clientId, provider: provider.name, externalAccountId: c.externalAccountId, ibanMasked: c.ibanMasked, displayName: c.displayName, currentBalance: c.balance, lastSyncedAt: new Date() } });
  for (const t of c.transactions) await db.bankTransaction.upsert({ where: { bankAccountId_externalTransactionId: { bankAccountId: acc.id, externalTransactionId: t.id } }, update: {}, create: { clientId, bankAccountId: acc.id, externalTransactionId: t.id, bookingDate: t.date, amount: t.amount, description: t.description, counterpartyName: t.counterparty } });
  await autoMatch(clientId); await flagStaleUnmatched(clientId); void refreshClientContext(clientId); // portal snapshot
  return acc;
}

const MATCH_TOL = 0.01;
/** Candidate vouchers for a transaction: amount within ±0.01 of voucher total/open amount, right direction, ±45 days. */
export async function candidates(txId: string) {
  const t = await db.bankTransaction.findUniqueOrThrow({ where: { id: txId } });
  const amt = Math.abs(Number(t.amount)); const inflow = Number(t.amount) > 0;
  const vs = await db.voucherMirror.findMany({ where: { clientId: t.clientId, archived: false, voucherStatus: { in: [...REPORTABLE] }, voucherType: inflow ? { in: ["salesinvoice", "purchasecreditnote"] } : { in: ["purchaseinvoice", "salescreditnote"] }, voucherDate: { gte: new Date(t.bookingDate.getTime() - 90 * 864e5), lte: new Date(t.bookingDate.getTime() + 45 * 864e5) } } });
  const taken = new Set((await db.bankTransaction.findMany({ where: { clientId: t.clientId, matchStatus: "matched", NOT: { id: t.id } }, select: { matchedVoucherMirrorId: true } })).map((x) => x.matchedVoucherMirrorId));
  return vs.filter((v) => !taken.has(v.id)).map((v) => ({ voucher: v, diff: Math.abs(Number(v.totalAmount) - amt) })).sort((a, b) => a.diff - b.diff).slice(0, 5);
}
/** Many-to-one: a deposit is the NET of every voucher a settlement batch produced, so it matches the batch's total (±0.01 €). */
export async function batchCandidates(txId: string) {
  const t = await db.bankTransaction.findUniqueOrThrow({ where: { id: txId } });
  if (Number(t.amount) <= 0) return [];
  const bs = await db.pluginSettlementBatch.findMany({ where: { clientId: t.clientId, bankTransactionId: null, status: { not: "mismatch" } }, include: { clientPlugin: { include: { plugin: true } } } });
  return bs.map((b) => ({ batch: b, diff: Math.abs(Number(b.totalNetAmount) - Number(t.amount)) })).sort((a, b) => a.diff - b.diff).slice(0, 5);
}
export async function autoMatch(clientId: string) {
  for (const t of await db.bankTransaction.findMany({ where: { clientId, matchStatus: "unmatched" } })) {
    const bc = (await batchCandidates(t.id)).filter((x) => x.diff <= MATCH_TOL);
    if (bc.length === 1) { await applyBatchMatch(t.id, bc[0].batch.id); continue; }
    const c = (await candidates(t.id)).filter((x) => x.diff <= MATCH_TOL);
    if (c.length === 1) await applyMatch(t.id, c[0].voucher.id);
  }
}
export async function applyBatchMatch(txId: string, batchId: string | null) {
  const cur = await db.bankTransaction.findUniqueOrThrow({ where: { id: txId } });
  if (cur.matchedSettlementBatchId) await db.pluginSettlementBatch.updateMany({ where: { id: cur.matchedSettlementBatchId }, data: { bankTransactionId: null } }); // unmatch first
  const t = await db.bankTransaction.update({ where: { id: txId }, data: batchId ? { matchStatus: "matched", matchedSettlementBatchId: batchId, matchedVoucherMirrorId: null } : { matchStatus: "unmatched", matchedSettlementBatchId: null } });
  if (batchId) await db.pluginSettlementBatch.update({ where: { id: batchId }, data: { bankTransactionId: txId } });
  for (const id of [cur.matchedSettlementBatchId, batchId].filter(Boolean) as string[]) await refreshBatchStatus(id);
  if (batchId) await resolveExceptions(t.clientId, "unmatched_bank_txn", `bank-txn/${t.id}`, "Zugeordnet");
  return t;
}
export async function applyMatch(txId: string, voucherId: string | null) {
  const prev = await db.bankTransaction.findUniqueOrThrow({ where: { id: txId } });
  if (prev.matchedSettlementBatchId) await applyBatchMatch(txId, null); // switching from a batch match to a single voucher releases the batch
  const t = await db.bankTransaction.update({ where: { id: txId }, data: voucherId ? { matchStatus: "matched", matchedVoucherMirrorId: voucherId } : { matchStatus: "unmatched", matchedVoucherMirrorId: null } });
  if (voucherId) await resolveExceptions(t.clientId, "unmatched_bank_txn", `bank-txn/${t.id}`, "Zugeordnet");
  return t;
}
export async function flagStaleUnmatched(clientId: string, days = 14) {
  const cutoff = new Date(Date.now() - days * 864e5);
  for (const t of await db.bankTransaction.findMany({ where: { clientId, matchStatus: "unmatched", bookingDate: { lt: cutoff } }, orderBy: { bookingDate: "asc" }, take: 8 })) // cap: oldest eight per client
    await ensureException(clientId, "unmatched_bank_txn", "medium", desc("Bankbuchung €{a} nicht zugeordnet seit {d}", { a: Math.abs(Number(t.amount)).toFixed(2), d: t.bookingDate.toISOString().slice(0, 10).split("-").reverse().join(".") }), `bank-txn/${t.id}`);
}

// ---- loans (first-party; no Lexware source) ----
export function buildSchedule(p: { originalAmount: number; interestRate: number; termMonths: number; startDate: Date }) {
  const i = p.interestRate / 100 / 12, n = p.termMonths; const pmt = i === 0 ? p.originalAmount / n : (p.originalAmount * i) / (1 - Math.pow(1 + i, -n));
  let bal = p.originalAmount; const rows: { dueDate: Date; principalAmount: number; interestAmount: number }[] = [];
  for (let k = 1; k <= n; k++) { const interest = Math.round(bal * i * 100) / 100; const principal = Math.round((k === n ? bal : pmt - interest) * 100) / 100; bal = Math.round((bal - principal) * 100) / 100; rows.push({ dueDate: new Date(Date.UTC(p.startDate.getUTCFullYear(), p.startDate.getUTCMonth() + k, p.startDate.getUTCDate())), principalAmount: principal, interestAmount: interest }); }
  return rows;
}
export async function createLoan(clientId: string, userId: string, i: { lenderName: string; originalAmount: number; interestRate: number; startDate: Date; termMonths: number; nextPaymentDate: Date | null }) {
  const rows = buildSchedule(i); const today = new Date();
  const paidPrincipal = rows.filter((r) => r.dueDate < today).reduce((s, r) => s + r.principalAmount, 0);
  const next = i.nextPaymentDate ?? rows.find((r) => r.dueDate >= today)?.dueDate ?? null;
  return db.loan.create({ data: { clientId, lenderName: i.lenderName, originalAmount: i.originalAmount, interestRate: i.interestRate, startDate: i.startDate, termMonths: i.termMonths, currentBalance: Math.round((i.originalAmount - paidPrincipal) * 100) / 100, nextPaymentDate: next, createdByUserId: userId, payments: { create: rows.map((r) => ({ ...r, status: r.dueDate < today ? "paid" as const : "scheduled" as const, paidDate: r.dueDate < today ? r.dueDate : null })) } } });
}
