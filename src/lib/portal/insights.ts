// Precomputed owner-facing numbers (charts, loans) that feed ClientContext. Actuals only - nothing projected.
import { db } from "../db";
import { reportableVouchers, type Period } from "../reports";

const num = (v: unknown) => Number(v ?? 0);
const r2 = (x: number) => Math.round(x * 100) / 100;
const signOf = (t: string) => (t === "salesinvoice" || t === "purchaseinvoice" ? 1 : -1);
import { DIRECT } from "./constants";
export { DIRECT };

export async function computeCharts(clientId: string) {
  const client = await db.client.findUniqueOrThrow({ where: { id: clientId } });
  const now = new Date(); const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1)); const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
  const period: Period = { from, to };
  const [vs, accts] = await Promise.all([reportableVouchers(clientId, period), db.accountTemplate.findMany({ where: { firmId: client.firmId, skrVersion: client.skrVersion } })]);
  const mappingIds = vs.filter((v) => v.pluginMappingId).map((v) => v.pluginMappingId!);
  const mappings = mappingIds.length ? await db.pluginTransactionMapping.findMany({ where: { id: { in: mappingIds } }, include: { clientPlugin: { include: { plugin: true } } } }) : [];
  const months: string[] = []; for (let i = 0; i < 12; i++) months.push(new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + i, 1)).toISOString().slice(0, 7));
  const income = new Map<string, Record<string, number>>(months.map((m) => [m, {}])); const expenses = new Map<string, number>(); const expByMonth = new Map<string, number>(months.map((m) => [m, 0])); const profitByMonth = new Map<string, number>(months.map((m) => [m, 0]));
  for (const v of vs) {
    const m = v.voucherDate.toISOString().slice(0, 7); const amt = signOf(v.voucherType) * num(v.totalAmount); if (!income.has(m)) continue;
    const a = v.accountNumber ? accts.find((x) => x.accountNumber === v.accountNumber) : undefined;
    if (!v.accountNumber || a?.bwaCategory === "Privat" || a?.bwaCategory === "Umsatzsteuer") continue; // unmapped, private and VAT pass-through never count as business income/expense
    if (v.voucherType.startsWith("sales")) {
      const src = (v.pluginMappingId && mappings.find((x) => x.id === v.pluginMappingId)?.clientPlugin.plugin.name) || DIRECT;
      const row = income.get(m)!; row[src] = r2((row[src] ?? 0) + amt); profitByMonth.set(m, profitByMonth.get(m)! + amt);
    } else { const cat = a?.bwaCategory ?? "Sonstige Kosten"; expenses.set(cat, r2((expenses.get(cat) ?? 0) + amt)); expByMonth.set(m, r2(expByMonth.get(m)! + amt)); profitByMonth.set(m, profitByMonth.get(m)! - amt); }
  }
  const sources = [...new Set([...income.values()].flatMap((r) => Object.keys(r)))];
  const incomeByMonth = months.map((m) => { const row = income.get(m)!; return { month: m, total: r2(Object.values(row).reduce((s, x) => s + x, 0)), ...Object.fromEntries(sources.map((s) => [s, row[s] ?? 0])) }; });
  const lastWithIncome = [...incomeByMonth].reverse().find((r) => r.total > 0);
  const concentration = lastWithIncome ? sources.map((s) => ({ name: s, value: (lastWithIncome as any)[s] as number, pct: r2(((lastWithIncome as any)[s] / lastWithIncome.total) * 100) })).filter((x) => x.value > 0).sort((a, b) => b.value - a.value) : [];
  const thisYear = String(now.getUTCFullYear()); const profitYtd = r2([...profitByMonth].filter(([m]) => m.startsWith(thisYear)).reduce((s, [, x]) => s + x, 0));
  const monthly = incomeByMonth.map((r) => ({ month: r.month, income: r.total, expenses: expByMonth.get(r.month) ?? 0 })); // money in vs money out per month (feeds the live area chart)
  return { months, sources, incomeByMonth, monthly, expensesByCategory: [...expenses].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value), profit: { ytd: profitYtd, trend: months.map((m) => ({ month: m, value: r2(profitByMonth.get(m)!) })) }, concentration, concentrationMonth: lastWithIncome?.month ?? null };
}

export async function computeLoans(clientId: string) {
  const loans = await db.loan.findMany({ where: { clientId, status: "active" } });
  return loans.map((l) => ({ lender: l.lenderName, original: num(l.originalAmount), balance: num(l.currentBalance), paid: r2(num(l.originalAmount) - num(l.currentBalance)), paidPct: num(l.originalAmount) > 0 ? Math.min(100, Math.max(0, r2(((num(l.originalAmount) - num(l.currentBalance)) / num(l.originalAmount)) * 100))) : 0, nextPaymentDate: l.nextPaymentDate?.toISOString() ?? null }));
}
