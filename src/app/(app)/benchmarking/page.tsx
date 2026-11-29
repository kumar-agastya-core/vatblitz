"use client";
import { t } from "@/lib/i18n";
import { useState } from "react";
import { qs, useApi } from "@/lib/client";
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Card, Empty, ErrorBox, Loading, PageHeader, Select, Table, Td, TableRow } from "@/components/app-ui";
import { fmtNum } from "@/lib/format";
import { L } from "@/lib/labels";

export default function Benchmarking() {
  const [f, setF] = useState({ industryTag: "ecommerce", sizeBand: "250k-1m", legalForm: "gmbh" }); const [trend, setTrend] = useState(false);
  const { data, loading, error } = useApi<any[]>(`/benchmarks${qs(f)}`);
  const latest = new Map<string, any>(); (data ?? []).forEach((s) => latest.set(s.metric, s)); // list sorted ascending by period -> last wins
  const metrics = Object.keys(L.metric);
  const barData = metrics.map((m) => { const s = latest.get(m); return s ? { metric: (L.metric as any)[m], low: s.low, median: s.median, high: s.high } : null; }).filter(Boolean) as any[];
  const barCfg = { low: { label: t("Kohorten-Minimum"), color: "var(--chart-2)" }, median: { label: t("Kohorten-Median"), color: "var(--chart-1)" }, high: { label: t("Kohorten-Maximum"), color: "var(--chart-4)" } } satisfies ChartConfig;
  const periods = [...new Set((data ?? []).map((s) => `${String(s.periodMonth).padStart(2, "0")}/${s.periodYear}`))];
  const trendData = periods.map((pd) => Object.fromEntries([["period", pd], ...metrics.map((m) => [m, (data ?? []).find((s) => s.metric === m && `${String(s.periodMonth).padStart(2, "0")}/${s.periodYear}` === pd)?.median ?? null])]));
  const trendCfg = Object.fromEntries(metrics.map((m, i) => [m, { label: (L.metric as any)[m], color: `var(--chart-${i + 1})` }])) satisfies ChartConfig;
  return <>
    <PageHeader title={t("Benchmarking")} />
    <div className="mb-3 flex gap-2"><Select value={f.industryTag} onChange={(v) => setF({ ...f, industryTag: v })} placeholder={t("Branche")} options={["restaurant", "ecommerce", "saas", "services"].map((x) => [x, (L.industry as any)[x]])} />
      <Select value={f.sizeBand} onChange={(v) => setF({ ...f, sizeBand: v })} placeholder={t("Größe")} options={["0-250k", "250k-1m", "1m+"].map((x) => [x, (L.sizeBand as any)[x]])} />
      <Select value={f.legalForm} onChange={(v) => setF({ ...f, legalForm: v })} placeholder={t("Rechtsform")} options={Object.entries(L.legalForm)} />
      <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={trend} onChange={(e) => setTrend(e.target.checked)} />{t("Zeitverlauf")}</label></div>
    <ErrorBox e={error} />
    <div className="mb-4 rounded-md border border-info/30 bg-info/10 p-3 text-sm text-info">{t("Datenschutz: Benchmarks werden nur bei mindestens 5 Mandanten pro Kohorte angezeigt.")}</div>
    {loading ? <Loading /> : !data?.length ? <Empty>{t("Für diese Kohorte liegen aus Datenschutzgründen keine Benchmarks vor (weniger als 5 Mandanten).")}</Empty> : <>
      <Table head={[t("Kennzahl"), t("Wert dieses Mandanten"), t("Kohorten-Median"), t("Spanne")]}>{metrics.map((m) => { const s = latest.get(m); return s && <TableRow key={m}><Td>{(L.metric as any)[m]}</Td><Td>–</Td><Td>{fmtNum(s.median)} %</Td><Td>{fmtNum(s.low)} – {fmtNum(s.high)} %</Td></TableRow>; })}</Table>
      <div className="mt-4"><Card title={trend ? t("Verlauf Median") : t("Vergleich: Kohorte je Kennzahl")}>
        {trend ? <ChartContainer config={trendCfg} className="h-72 w-full"><LineChart data={trendData} margin={{ left: 4, right: 12 }}><CartesianGrid vertical={false} /><XAxis dataKey="period" tickLine={false} axisLine={false} /><YAxis tickLine={false} axisLine={false} width={36} unit="%" /><ChartTooltip content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} />
          {metrics.map((m) => <Line key={m} dataKey={m} type="monotone" stroke={`var(--color-${m})`} strokeWidth={2} dot={false} />)}</LineChart></ChartContainer>
          : <ChartContainer config={barCfg} className="h-72 w-full"><BarChart data={barData} margin={{ left: 4, right: 12 }}><CartesianGrid vertical={false} /><XAxis dataKey="metric" tickLine={false} axisLine={false} tickMargin={8} /><YAxis tickLine={false} axisLine={false} width={36} unit="%" /><ChartTooltip content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} />
            <Bar dataKey="low" fill="var(--color-low)" radius={4} /><Bar dataKey="median" fill="var(--color-median)" radius={4} /><Bar dataKey="high" fill="var(--color-high)" radius={4} /></BarChart></ChartContainer>}</Card></div></>}
  </>;
}
