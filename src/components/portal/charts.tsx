"use client";
// Portal charts on the template's shadcn chart tokens (--chart-1..5), so they follow light/dark like the rest of the app.
import { useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Label, LabelList, Pie, PieChart, PolarGrid, PolarRadiusAxis, RadialBar, RadialBarChart, XAxis, YAxis } from "recharts";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { t } from "@/lib/i18n";
import { fmtEur } from "@/lib/format";
import { DIRECT } from "@/lib/portal/constants";

const SERIES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
const label = (s: string) => (s === DIRECT ? t(DIRECT) : s);
const month = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString(undefined, { month: "short" });
const compact = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k`.replace(".0", "") : String(v));
const whole = (n: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);
/** Colour follows the entity: Direct is always slot 1, other sources keep alphabetical order. */
export const sourceOrder = (sources: string[]) => [...sources].sort((a, b) => (a === DIRECT ? -1 : b === DIRECT ? 1 : a.localeCompare(b)));
export const colorOf = (sources: string[], name: string) => SERIES[Math.min(sourceOrder(sources).indexOf(name), SERIES.length - 1)];

export function IncomeStacked({ months, sources }: { months: any[]; sources: string[] }) {
  const order = sourceOrder(sources); const cfg: ChartConfig = Object.fromEntries(order.map((s) => [s, { label: label(s), color: colorOf(sources, s) }]));
  return <div className="overflow-x-auto"><ChartContainer config={cfg} className="h-56 min-w-[340px] w-full"><BarChart data={months} margin={{ left: 0, right: 4 }}>
    <CartesianGrid vertical={false} /><XAxis dataKey="month" tickLine={false} axisLine={false} tickFormatter={month} interval={0} /><YAxis tickLine={false} axisLine={false} width={40} tickFormatter={compact} />
    <ChartTooltip content={<ChartTooltipContent formatter={(v: any, n: any) => <span className="flex w-full justify-between gap-4"><span>{label(String(n))}</span><span className="font-medium tabular-nums">{fmtEur(Number(v))}</span></span>} />} />
    {order.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
    {order.map((s, i) => <Bar key={s} dataKey={s} stackId="in" fill={colorOf(sources, s)} maxBarSize={28} radius={i === order.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />)}
  </BarChart></ChartContainer></div>;
}
export function ExpenseBars({ rows }: { rows: { name: string; value: number }[] }) {
  const data = rows.map((r) => ({ ...r, name: t(r.name) })); const cfg: ChartConfig = { value: { label: t("Ausgaben"), color: "var(--chart-1)" } };
  return <ChartContainer config={cfg} className="w-full" style={{ height: Math.max(140, data.length * 44 + 12) }}><BarChart data={data} layout="vertical" margin={{ left: 0, right: 72 }}>
    <YAxis dataKey="name" type="category" tickLine={false} axisLine={false} width={130} /><XAxis type="number" hide />
    <ChartTooltip content={<ChartTooltipContent hideLabel formatter={(v: any) => <span className="font-medium tabular-nums">{fmtEur(Number(v))}</span>} />} />
    <Bar dataKey="value" fill="var(--color-value)" maxBarSize={22} radius={4} isAnimationActive={false}><LabelList dataKey="value" position="right" formatter={(v: any) => whole(Number(v))} className="fill-foreground" fontSize={13} /></Bar>
  </BarChart></ChartContainer>;
}
export function ProfitTrend({ data }: { data: { month: string; value: number }[] }) {
  const cfg: ChartConfig = { value: { label: t("Gewinn"), color: "var(--chart-1)" } };
  return <ChartContainer config={cfg} className="h-24 w-full"><AreaChart data={data} margin={{ left: 4, right: 8, top: 4 }}><defs><linearGradient id="g-profit" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="var(--color-value)" stopOpacity={0.45} /><stop offset="95%" stopColor="var(--color-value)" stopOpacity={0.03} /></linearGradient></defs><XAxis dataKey="month" hide />
    <ChartTooltip content={<ChartTooltipContent formatter={(v: any) => <span className="font-medium tabular-nums">{fmtEur(Number(v))}</span>} />} />
    <Area dataKey="value" type="monotone" stroke="var(--color-value)" strokeWidth={2} fill="url(#g-profit)" isAnimationActive={false} /></AreaChart></ChartContainer>;
}

/** shadcn "Area Chart - Interactive" + gradient: money in vs money out per month, with a 3 / 6 / 12 month range. Tooltip with line indicator. */
export function MoneyInOut({ monthly }: { monthly: { month: string; income: number; expenses: number }[] }) {
  const [range, setRange] = useState("12"); const data = monthly.slice(-Number(range));
  const cfg: ChartConfig = { income: { label: t("Einnahmen"), color: "var(--chart-1)" }, expenses: { label: t("Ausgaben"), color: "var(--chart-2)" } };
  return <div className="grid gap-3">
    <ToggleGroup type="single" variant="outline" size="sm" value={range} onValueChange={(v) => v && setRange(v)} className="justify-self-end" aria-label={t("Zeitraum")}>
      {["3", "6", "12"].map((r) => <ToggleGroupItem key={r} value={r}>{t("{n} Monate", { n: r })}</ToggleGroupItem>)}</ToggleGroup>
    <ChartContainer config={cfg} className="h-64 w-full"><AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
      <defs>{["income", "expenses"].map((k) => <linearGradient key={k} id={`g-${k}`} x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor={`var(--color-${k})`} stopOpacity={0.5} /><stop offset="95%" stopColor={`var(--color-${k})`} stopOpacity={0.05} /></linearGradient>)}</defs>
      <CartesianGrid vertical={false} /><XAxis dataKey="month" tickLine={false} axisLine={false} tickFormatter={month} minTickGap={16} /><YAxis tickLine={false} axisLine={false} width={40} tickFormatter={compact} />
      <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="line" labelFormatter={(v) => new Date(`${v}-01T12:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric" })} formatter={(v: any, n: any, item: any) => <span className="flex w-full items-center justify-between gap-4"><span className="flex items-center gap-2"><span className="h-2.5 w-1 rounded-sm" style={{ background: item.color }} />{cfg[String(n)]?.label}</span><span className="font-medium tabular-nums">{fmtEur(Number(v))}</span></span>} />} />
      <ChartLegend content={<ChartLegendContent />} />
      <Area dataKey="expenses" type="monotone" stroke="var(--color-expenses)" strokeWidth={2} fill="url(#g-expenses)" isAnimationActive={false} />
      <Area dataKey="income" type="monotone" stroke="var(--color-income)" strokeWidth={2} fill="url(#g-income)" isAnimationActive={false} />
    </AreaChart></ChartContainer></div>;
}

/** shadcn "Pie Chart - Donut with Text": share of this month's income per source. */
export function ShareDonut({ rows, sources, total }: { rows: { name: string; value: number }[]; sources: string[]; total: number }) {
  const cfg: ChartConfig = Object.fromEntries(rows.map((r) => [r.name, { label: label(r.name), color: colorOf(sources, r.name) }]));
  return <ChartContainer config={cfg} className="mx-auto aspect-square h-52"><PieChart>
    <ChartTooltip content={<ChartTooltipContent hideLabel nameKey="name" formatter={(v: any, n: any) => <span className="flex w-full justify-between gap-4"><span>{label(String(n))}</span><span className="font-medium tabular-nums">{fmtEur(Number(v))}</span></span>} />} />
    <Pie data={rows} dataKey="value" nameKey="name" innerRadius="62%" strokeWidth={4} isAnimationActive={false}>
      {rows.map((r) => <Cell key={r.name} fill={colorOf(sources, r.name)} />)}
      <Label content={({ viewBox }: any) => viewBox?.cx == null ? null : <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle"><tspan x={viewBox.cx} y={viewBox.cy - 2} className="fill-foreground text-xl font-semibold">{whole(total)}</tspan><tspan x={viewBox.cx} y={viewBox.cy + 18} className="fill-muted-foreground text-xs">{t("diesen Monat")}</tspan></text>} />
    </Pie></PieChart></ChartContainer>;
}

/** shadcn "Radial Chart - Text": how much of a loan is paid off. */
export function LoanRadial({ pct, name }: { pct: number; name: string }) {
  const cfg: ChartConfig = { paid: { label: t("getilgt"), color: "var(--chart-1)" } };
  return <ChartContainer config={cfg} className="mx-auto aspect-square h-36" role="img" aria-label={`${name}: ${t("{p} % getilgt", { p: pct })}`}>
    <RadialBarChart data={[{ name, paid: pct, fill: "var(--color-paid)" }]} startAngle={90} endAngle={90 - 3.6 * Math.max(pct, 0.5)} innerRadius={52} outerRadius={72}>
      <PolarGrid gridType="circle" radialLines={false} stroke="none" className="first:fill-muted last:fill-card" polarRadius={[58, 46]} />
      <RadialBar dataKey="paid" background cornerRadius={8} isAnimationActive={false} />
      <PolarRadiusAxis tick={false} tickLine={false} axisLine={false}><Label content={({ viewBox }: any) => viewBox?.cx == null ? null : <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle"><tspan className="fill-foreground text-2xl font-semibold">{pct}%</tspan></text>} /></PolarRadiusAxis>
    </RadialBarChart></ChartContainer>;
}
