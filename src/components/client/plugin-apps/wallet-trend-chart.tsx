// Multi-line trend at the top of each delivery-plugin app page: income, expenses, adjustments and tip over time,
// one point per settlement period. A zero reference line splits the chart exactly in half - income and positive
// adjustments plot above it, expenses (already stored as negative category amounts) and negative adjustments
// plot below it - so the shape of the business (growing, shrinking, fee-heavy) is visible at a glance without
// reading the table underneath. The Y domain is forced symmetric around zero so the two halves get equal space
// regardless of whether income or expenses happen to be larger that period.
"use client";
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { t } from "@/lib/i18n";
import { fmtEur } from "@/lib/format";

export interface WalletTrendPoint { date: string; income: number; expenses: number; adjustments: number; tip: number }

const dateLabel = (d: string) => new Date(d).toLocaleDateString(undefined, { day: "2-digit", month: "short" });
const compact = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k`.replace(".0", "") : String(Math.round(v)));

export function WalletTrendChart({ points }: { points: WalletTrendPoint[] }) {
  if (points.length < 2) return null; // a single point has no trend to show - the KPI tiles below already cover that case
  // Built inside the component (not at module scope) so the legend/tooltip labels re-translate when the language toggles.
  const CFG: ChartConfig = {
    income: { label: t("Einnahmen"), color: "var(--chart-1)" },
    expenses: { label: t("Ausgaben"), color: "var(--chart-2)" },
    adjustments: { label: t("Anpassungen"), color: "var(--chart-3)" },
    tip: { label: t("Trinkgeld"), color: "var(--chart-4)" },
  };
  const maxAbs = Math.max(1, ...points.flatMap((p) => [Math.abs(p.income), Math.abs(p.expenses), Math.abs(p.adjustments), Math.abs(p.tip)]));
  const bound = Math.ceil((maxAbs * 1.12) / 50) * 50; // round padding so the axis doesn't clip the highest line
  return <ChartContainer config={CFG} className="h-64 w-full">
    <LineChart data={points} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
      <CartesianGrid vertical={false} />
      <XAxis dataKey="date" tickLine={false} axisLine={false} tickFormatter={dateLabel} minTickGap={28} />
      <YAxis tickLine={false} axisLine={false} width={44} domain={[-bound, bound]} tickFormatter={compact} />
      <ReferenceLine y={0} stroke="var(--border)" strokeWidth={1} />
      <ChartTooltip content={<ChartTooltipContent
        labelFormatter={(v) => dateLabel(String(v))}
        formatter={(v: any, n: any, item: any) => <span className="flex w-full items-center justify-between gap-4">
          <span className="flex items-center gap-2"><span className="h-2.5 w-1 rounded-sm" style={{ background: item.color }} />{(CFG as any)[String(n)]?.label}</span>
          <span className="font-medium tabular-nums">{fmtEur(Number(v))}</span>
        </span>} />} />
      <ChartLegend content={<ChartLegendContent />} />
      <Line dataKey="income" type="monotone" stroke="var(--color-income)" strokeWidth={2} dot={false} isAnimationActive={false} />
      <Line dataKey="expenses" type="monotone" stroke="var(--color-expenses)" strokeWidth={2} dot={false} isAnimationActive={false} />
      <Line dataKey="adjustments" type="monotone" stroke="var(--color-adjustments)" strokeWidth={2} dot={false} isAnimationActive={false} />
      <Line dataKey="tip" type="monotone" stroke="var(--color-tip)" strokeWidth={2} dot={false} isAnimationActive={false} />
    </LineChart>
  </ChartContainer>;
}
