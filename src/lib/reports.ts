import { db } from "./db";
import { REPORTABLE } from "./sync/mapping";

const n = (x: unknown) => Number(x);
const isSales = (t: string) => t.startsWith("sales");
const sign = (t: string) => (t === "salesinvoice" || t === "purchaseinvoice" ? 1 : -1); // credit notes reverse
export interface Period { from: Date; to: Date }

export function parsePeriod(sp: URLSearchParams): Period {
  const now = new Date(); const from = sp.get("from") ? new Date(sp.get("from")!) : new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const to = sp.get("to") ? new Date(sp.get("to")!) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
  return { from, to };
}
export function comparePeriod(p: Period, mode: string | null): Period | null {
  if (mode === "yoy") return { from: new Date(Date.UTC(p.from.getUTCFullYear() - 1, p.from.getUTCMonth(), p.from.getUTCDate())), to: new Date(Date.UTC(p.to.getUTCFullYear() - 1, p.to.getUTCMonth(), p.to.getUTCDate())) };
  if (mode === "prev") { const len = p.to.getTime() - p.from.getTime(); return { from: new Date(p.from.getTime() - len - 864e5), to: new Date(p.from.getTime() - 864e5) }; }
  return null;
}

export async function reportableVouchers(clientId: string, p: Period) {
  return db.voucherMirror.findMany({ where: { clientId, archived: false, voucherStatus: { in: [...REPORTABLE] }, voucherDate: { gte: p.from, lte: p.to } } });
}

/** BWA/P&L: only reportable vouchers with a resolved account AND a behavioral tag count; the rest are listed as "unbewertet". */
export async function bwa(clientId: string, p: Period) {
  const client = await db.client.findUniqueOrThrow({ where: { id: clientId } });
  const [vs, accts] = await Promise.all([reportableVouchers(clientId, p), db.accountTemplate.findMany({ where: { firmId: client.firmId, skrVersion: client.skrVersion } })]);
  const lines = new Map<string, { accountNumber: string; accountName: string; bwaCategory: string; tag: string | null; kind: "revenue" | "expense"; amount: number; unrated: boolean }>();
  let unmapped = 0;
  for (const v of vs) {
    const kind = isSales(v.voucherType) ? "revenue" : "expense"; const amount = sign(v.voucherType) * n(v.totalAmount);
    const a = v.accountNumber ? accts.find((x) => x.accountNumber === v.accountNumber) : undefined;
    if (!v.accountNumber) { unmapped += amount; continue; } // unresolved category: excluded until mapped (an Exception exists)
    const tag = v.behavioralTagOverride ?? a?.behavioralTag ?? null;
    const key = `${v.accountNumber}|${tag}|${kind}`;
    const l = lines.get(key) ?? { accountNumber: v.accountNumber, accountName: a?.accountNameDe ?? v.accountNumber, bwaCategory: a?.bwaCategory ?? "–", tag, kind, amount: 0, unrated: tag === null };
    l.amount += amount; lines.set(key, l);
  }
  const all = [...lines.values()].map((l) => ({ ...l, amount: Math.round(l.amount * 100) / 100 }));
  const rated = all.filter((l) => !l.unrated);
  const sum = (k: "revenue" | "expense") => Math.round(rated.filter((l) => l.kind === k).reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const groups = new Map<string, { bwaCategory: string; kind: string; total: number; byTag: Record<string, number>; lines: typeof all }>();
  for (const l of all) { const g = groups.get(l.bwaCategory + l.kind) ?? { bwaCategory: l.bwaCategory, kind: l.kind, total: 0, byTag: {}, lines: [] }; g.lines.push(l); if (!l.unrated) { g.total += l.amount; g.byTag[l.tag!] = (g.byTag[l.tag!] ?? 0) + l.amount; } groups.set(l.bwaCategory + l.kind, g); }
  const revenue = sum("revenue"), expenses = sum("expense");
  return { period: { from: p.from, to: p.to }, revenue, expenses, result: Math.round((revenue - expenses) * 100) / 100, unratedAmount: Math.round(all.filter((l) => l.unrated).reduce((s, l) => s + l.amount, 0) * 100) / 100, unmappedAmount: Math.round(unmapped * 100) / 100, groups: [...groups.values()].map((g) => ({ ...g, total: Math.round(g.total * 100) / 100 })) };
}

export async function balanceSheet(clientId: string) {
  const [vs, banks, loans] = await Promise.all([
    db.voucherMirror.findMany({ where: { clientId, archived: false, voucherStatus: "open" } }),
    db.bankAccount.findMany({ where: { clientId } }), db.loan.findMany({ where: { clientId, status: "active" } }),
  ]);
  const aging = (list: typeof vs) => { const b = { current: 0, d30: 0, d60: 0, d90: 0, over90: 0 }; for (const v of list) { const late = v.dueDate ? Math.floor((Date.now() - v.dueDate.getTime()) / 864e5) : 0; const x = n(v.openAmount) * sign(v.voucherType); if (late <= 0) b.current += x; else if (late <= 30) b.d30 += x; else if (late <= 60) b.d60 += x; else if (late <= 90) b.d90 += x; else b.over90 += x; } return Object.fromEntries(Object.entries(b).map(([k, x]) => [k, Math.round(x * 100) / 100])); };
  const ar = vs.filter((v) => isSales(v.voucherType)), ap = vs.filter((v) => !isSales(v.voucherType));
  const sumOpen = (l: typeof vs) => Math.round(l.reduce((s, v) => s + n(v.openAmount) * sign(v.voucherType), 0) * 100) / 100;
  const cash = Math.round(banks.reduce((s, b) => s + n(b.currentBalance), 0) * 100) / 100; const loanBal = Math.round(loans.reduce((s, l) => s + n(l.currentBalance), 0) * 100) / 100;
  return { receivables: { total: sumOpen(ar), aging: aging(ar) }, payables: { total: sumOpen(ap), aging: aging(ap) }, cash, loans: loanBal, fixedAssets: [] as unknown[], openingBalances: null, assets: Math.round((cash + sumOpen(ar)) * 100) / 100, liabilities: Math.round((sumOpen(ap) + loanBal) * 100) / 100, notes: { fixedAssetsAvailable: false } };
}

export async function cashRunway(clientId: string) {
  const [banks, txs] = await Promise.all([db.bankAccount.findMany({ where: { clientId } }), db.bankTransaction.findMany({ where: { clientId }, orderBy: { bookingDate: "asc" } })]);
  const balance = banks.reduce((s, b) => s + n(b.currentBalance), 0);
  const now = new Date(); const months: { month: string; net: number; out: number }[] = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)); const e = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)); const inM = txs.filter((t) => t.bookingDate >= d && t.bookingDate < e); months.push({ month: d.toISOString().slice(0, 7), net: Math.round(inM.reduce((s, t) => s + n(t.amount), 0) * 100) / 100, out: Math.round(inM.filter((t) => n(t.amount) < 0).reduce((s, t) => s - n(t.amount), 0) * 100) / 100 }); }
  const last3 = months.slice(2, 5); const monthlyOutflow = last3.reduce((s, m) => s + m.out, 0) / 3; const avgNet = last3.reduce((s, m) => s + m.net, 0) / 3; const burn = avgNet < 0 ? -avgNet : 0;
  let b = balance; const back: number[] = []; for (let i = months.length - 1; i >= 0; i--) { back.unshift(b); b -= months[i].net; }
  const series = months.map((m, i) => ({ month: m.month, balance: Math.round(back[i] * 100) / 100, projected: false }));
  let p = balance; for (let i = 1; i <= 6; i++) { p += avgNet; series.push({ month: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1)).toISOString().slice(0, 7), balance: Math.round(p * 100) / 100, projected: true }); }
  const matched = txs.filter((t) => t.matchStatus === "matched").length; const coverage = txs.length ? matched / txs.length : 0;
  return { hasBank: banks.length > 0, balance: Math.round(balance * 100) / 100, monthlyBurn: Math.round(burn * 100) / 100, monthlyOutflow: Math.round(monthlyOutflow * 100) / 100, targetBuffer: Math.round(monthlyOutflow * 3 * 100) / 100, runwayMonths: !banks.length ? null : burn > 0 ? Math.round((balance / burn) * 10) / 10 : null, growing: burn === 0 && banks.length > 0, series, reconciliationCoverage: Math.round(coverage * 100), dataQualityNote: !banks.length ? "no_bank" : coverage < 0.9 ? "low_coverage" : null };
}

/** Margin per channel from the plugins' normalized lines: fees and gross sales are different cost drivers, so they stay separate. */
export async function marginByChannel(clientId: string, p: Period) {
  const cps = await db.clientPlugin.findMany({ where: { clientId }, include: { plugin: true, batches: { where: { status: { not: "mismatch" }, periodStart: { gte: p.from, lte: p.to } }, include: { lines: true } } } });
  return cps.map((cp) => {
    const sum = (cats: string[]) => cp.batches.flatMap((b) => b.lines).filter((l) => cats.includes(l.revenueCategory)).reduce((s, l) => s + n(l.amount), 0);
    const gross = sum(["gross_sales", "shipping_income"]), refunds = -sum(["refund"]), fees = -sum(["marketplace_fee", "processor_fee"]), adj = sum(["adjustment"]);
    const revenue = gross - refunds; const margin = revenue - fees + adj;
    return { pluginId: cp.id, name: cp.plugin.name, category: cp.plugin.category, channelScope: cp.channelScope, revenue: Math.round(revenue * 100) / 100, cogs: Math.round(fees * 100) / 100, margin: Math.round(margin * 100) / 100, marginPct: revenue ? Math.round((margin / revenue) * 1000) / 10 : 0 };
  });
}

const CAT = { cogs: "Materialaufwand", personnel: "Personalaufwand", marketing: "Werbe- und Reisekosten" };
export async function costRatios(clientId: string, p: Period) {
  const client = await db.client.findUniqueOrThrow({ where: { id: clientId } }); const b = await bwa(clientId, p);
  const sumCat = (c: string) => b.groups.filter((g) => g.kind === "expense" && g.bwaCategory === c).reduce((s, g) => s + g.total, 0);
  const pct = (x: number) => (b.revenue ? Math.round((x / b.revenue) * 1000) / 10 : null);
  const ratios = { cogs_pct_revenue: pct(sumCat(CAT.cogs)), personnel_pct_revenue: pct(sumCat(CAT.personnel)), marketing_pct_revenue: pct(sumCat(CAT.marketing)), net_margin_pct: pct(b.result) };
  const days = Math.max(1, (p.to.getTime() - p.from.getTime()) / 864e5); const annual = b.revenue * (365 / days);
  const sizeBand = annual <= 250_000 ? "0-250k" : annual <= 1_000_000 ? "250k-1m" : "1m+";
  const snaps = await db.benchmarkSnapshot.findMany({ where: { industryTag: client.industryTag, sizeBand, legalForm: client.legalForm, cohortSize: { gte: 5 } }, orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }] }); // cohort < 5 is never served
  const items = (Object.keys(ratios) as (keyof typeof ratios)[]).map((m) => { const s = snaps.find((x) => x.metric === m); return { metric: m, value: ratios[m], benchmark: s ? { median: n(s.median), low: n(s.low), high: n(s.high), cohortSize: s.cohortSize } : null }; });
  return { sizeBand, revenue: b.revenue, items, benchmarkAvailable: items.some((i) => i.benchmark) };
}
