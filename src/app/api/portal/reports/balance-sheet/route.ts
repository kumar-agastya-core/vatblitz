import { proute } from "@/lib/portal/api";
import { balanceSheet } from "@/lib/reports";
export const GET = proute(async (c) => { const b: any = await balanceSheet(c.clientId); return { receivables: b.receivables, payables: b.payables, cash: b.cash, loans: b.loans, assets: b.assets, liabilities: b.liabilities, equity: b.equity ?? Math.round((b.assets - b.liabilities) * 100) / 100 }; });
