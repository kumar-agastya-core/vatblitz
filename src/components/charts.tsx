"use client";
// Black & white themed chart helpers on top of shadcn's ChartContainer (recharts).
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Label, LabelList, Line, LineChart, Pie, PieChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";

export const shade = (i: number, n: number) => 1 - (i / Math.max(n, 1)) * 0.8; // 1 → 0.2 opacity of the foreground color

/** Donut with centered total. data values should be non-negative (use absolute amounts for composition). */
export function Donut({ data, centerLabel, centerValue, className = "mx-auto aspect-square h-52" }: { data: { name: string; value: number }[]; centerLabel: string; centerValue: string; className?: string }) {
  const cfg: ChartConfig = Object.fromEntries(data.map((d) => [d.name, { label: d.name }]));
  return <ChartContainer config={cfg} className={className}>
    <PieChart>
      <ChartTooltip content={<ChartTooltipContent hideLabel nameKey="name" />} />
      <Pie data={data} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="95%" stroke="var(--card)" strokeWidth={2} startAngle={90} endAngle={-270}>
        {data.map((d, i) => <Cell key={d.name} fill="var(--foreground)" fillOpacity={shade(i, data.length)} />)}
        <Label content={({ viewBox }: any) => viewBox?.cx == null ? null : <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
          <tspan x={viewBox.cx} y={viewBox.cy - 4} className="fill-foreground text-lg font-semibold">{centerValue}</tspan>
          <tspan x={viewBox.cx} y={viewBox.cy + 14} className="fill-muted-foreground text-xs">{centerLabel}</tspan></text>} />
      </Pie>
    </PieChart>
  </ChartContainer>;
}

/** Horizontal bars, one per row (e.g. open tasks per bookkeeper). */
export function HBars({ data, label, className }: { data: { name: string; value: number }[]; label: string; className?: string }) {
  const cfg: ChartConfig = { value: { label, color: "var(--foreground)" } };
  return <ChartContainer config={cfg} className={className ?? "w-full"} style={{ height: Math.max(120, data.length * 44 + 16) }}>
    <BarChart data={data} layout="vertical" margin={{ left: 0, right: 28 }}>
      <CartesianGrid horizontal={false} />
      <YAxis dataKey="name" type="category" tickLine={false} axisLine={false} width={130} />
      <XAxis type="number" hide allowDecimals={false} />
      <ChartTooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltipContent hideLabel />} />
      <Bar dataKey="value" fill="var(--foreground)" radius={4} barSize={22}><LabelList dataKey="value" position="right" className="fill-foreground text-xs tabular-nums" /></Bar>
    </BarChart>
  </ChartContainer>;
}

/** Small area trend (daily counts by default; pass xTickFormatter for other period shapes like "YYYY-MM" or "YYYY-Qn"). */
export function TrendArea({ data, xKey, yKey, label, className = "h-56 w-full", xTickFormatter }: { data: any[]; xKey: string; yKey: string; label: string; className?: string; xTickFormatter?: (v: string) => string }) {
  const cfg: ChartConfig = { [yKey]: { label, color: "var(--foreground)" } }; const id = `tr-${yKey}`;
  return <ChartContainer config={cfg} className={className}>
    <AreaChart data={data} margin={{ left: 4, right: 12 }}>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="var(--foreground)" stopOpacity={0.3} /><stop offset="95%" stopColor="var(--foreground)" stopOpacity={0.02} /></linearGradient></defs>
      <CartesianGrid vertical={false} />
      <XAxis dataKey={xKey} tickLine={false} axisLine={false} minTickGap={24} tickFormatter={xTickFormatter ?? ((v) => String(v).slice(5))} />
      {/* Explicit domain anchored at 0: with very few data points (e.g. a single month of real data), recharts'
          "nice ticks" auto-domain can produce a non-monotonic or oddly-spaced tick set. Anchoring at 0 with a
          computed, padded max keeps the axis sane regardless of how many points there are. */}
      <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} domain={[0, (max: number) => (max > 0 ? Math.ceil(max * 1.15) : 1)]} />
      <ChartTooltip content={<ChartTooltipContent />} />
      <Area dataKey={yKey} type="monotone" stroke="var(--foreground)" strokeWidth={2} fill={`url(#${id})`} />
    </AreaChart>
  </ChartContainer>;
}

/** Multi-series trend: one line per series on a shared axis (e.g. revenue alongside every expense/deduction
 *  category — refunds, marketplace fees, shipping income, other adjustments, net), so you can see how each one
 *  moved month to month in one chart instead of only reading it off the table underneath. Monochrome by design
 *  (this app's charts use shade, not hue, for identity — see `shade()`), so each line also gets its own dash
 *  pattern and width: identity must never rest on color alone, and that matters doubly here since the "color"
 *  distinction between series is only a difference in opacity. A legend is always shown (>= 2 series), and the
 *  shared tooltip gives the exact value of every series at a given point on hover. */
export function TrendMultiLine<T extends Record<string, any>>({
  data, xKey, series, className = "h-64 w-full", xTickFormatter,
}: {
  data: T[];
  xKey: string;
  series: { key: string; label: string; opacity?: number; width?: number; dash?: string }[];
  className?: string;
  xTickFormatter?: (v: string) => string;
}) {
  const cfg: ChartConfig = Object.fromEntries(series.map((s) => [s.key, { label: s.label, color: "var(--foreground)" }]));
  return <ChartContainer config={cfg} className={className}>
    <LineChart data={data} margin={{ left: 4, right: 12, top: 8 }}>
      <CartesianGrid vertical={false} />
      <XAxis dataKey={xKey} tickLine={false} axisLine={false} minTickGap={24} tickFormatter={xTickFormatter ?? ((v) => String(v).slice(5))} />
      {/* Unlike TrendArea's single non-negative series, these can go negative (refunds, fees are stored as signed
          deductions) — so the floor is 0 only when every series stays non-negative; otherwise it extends down to
          a padded dataMin instead of clipping the negative lines against the axis. */}
      <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40}
        domain={[(min: number) => (min < 0 ? Math.floor(min * 1.15) : 0), (max: number) => (max > 0 ? Math.ceil(max * 1.15) : 1)]} />
      <ChartTooltip content={<ChartTooltipContent />} />
      <ChartLegend content={<ChartLegendContent />} />
      {series.map((s) => <Line key={s.key} dataKey={s.key} type="monotone" stroke="var(--foreground)" strokeOpacity={s.opacity ?? 1} strokeWidth={s.width ?? 1.75} strokeDasharray={s.dash} dot={false} activeDot={{ r: 3 }} />)}
    </LineChart>
  </ChartContainer>;
}
