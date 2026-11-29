import { proute } from "@/lib/portal/api";
import { bwa, type Period } from "@/lib/reports";

// Owner reports: month / quarter / year, current or N periods back, plus the previous period for the "what changed" callout.
const range = (kind: string, back: number): Period => {
  const n = new Date(); const y = n.getUTCFullYear(), m = n.getUTCMonth();
  if (kind === "year") return { from: new Date(Date.UTC(y - back, 0, 1)), to: new Date(Date.UTC(y - back, 11, 31)) };
  if (kind === "quarter") { const q = Math.floor(m / 3) - back; return { from: new Date(Date.UTC(y, q * 3, 1)), to: new Date(Date.UTC(y, q * 3 + 3, 0)) }; }
  return { from: new Date(Date.UTC(y, m - back, 1)), to: new Date(Date.UTC(y, m - back + 1, 0)) };
};
const slim = (r: Awaited<ReturnType<typeof bwa>>) => ({ period: r.period, revenue: r.revenue, expenses: r.expenses, result: r.result, unratedAmount: r.unratedAmount, unmappedAmount: r.unmappedAmount,
  groups: ((r as any).groups ?? []).map((g: any) => ({ bwaCategory: g.bwaCategory, kind: g.kind, total: Math.round(g.total * 100) / 100, lines: g.lines.map((l: any) => ({ accountName: l.accountName, amount: l.amount })) })) });
export const GET = proute(async (c) => {
  const sp = c.req.nextUrl.searchParams; const kind = ["month", "quarter", "year"].includes(sp.get("period") ?? "") ? sp.get("period")! : "month"; const back = Math.min(24, Math.max(0, Number(sp.get("back")) || 0));
  const [cur, prev] = await Promise.all([bwa(c.clientId, range(kind, back)), bwa(c.clientId, range(kind, back + 1))]);
  return { kind, back, current: slim(cur), previous: { period: prev.period, revenue: prev.revenue, expenses: prev.expenses, result: prev.result } };
});
