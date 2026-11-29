"use client";
import { useEffect, useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, XAxis, YAxis, ReferenceLine } from "recharts";
import { ChevronDown, ChevronRight, Printer } from "lucide-react";
import { t } from "@/lib/i18n";
import { useApi, qs } from "@/lib/client";
import { L } from "@/lib/labels";
import { fmtDate, fmtEur, fmtNum } from "@/lib/format";
import { Btn, Card, Chip, Empty, ErrorBox, Loading, Metric, PageHeader, Select, Table, Td, TableRow } from "@/components/app-ui";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { useClient } from "@/components/client/ctx";
import { cn } from "@/lib/utils";

const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
function periodFor(k: string): { from: string; to: string } {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth();
  switch (k) {
    case "month": return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
    case "lastmonth": return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    case "quarter": { const q = Math.floor(m / 3) * 3; return { from: iso(new Date(y, q, 1)), to: iso(new Date(y, q + 3, 0)) }; }
    case "lastyear": return { from: iso(new Date(y - 1, 0, 1)), to: iso(new Date(y - 1, 11, 31)) };
    default: return { from: iso(new Date(y, 0, 1)), to: iso(new Date(y, 11, 31)) };
  }
}
const KEY = "vb_reports_tab";

export default function Reports() {
  const { id, client } = useClient(); const accrual = client.accountingMethod === "bilanzierung";
  const [tab, setTab] = useState("bwa"); useEffect(() => { const q = new URLSearchParams(location.search).get("tab"); if (q) setTab(q); }, []); const [per, setPer] = useState("year"); const [cmp, setCmp] = useState("");
  useEffect(() => { try { const v = sessionStorage.getItem(KEY); if (v) setTab(v); } catch {} }, []); // last-opened tab persists for the session
  const choose = (v: string) => { setTab(v); try { sessionStorage.setItem(KEY, v); } catch {} };
  const p = periodFor(per); const tabNow = tab === "balance" && !accrual ? "bwa" : tab;
  const tpl = useApi<any[]>("/report-templates");
  const template = tpl.data?.find((x) => x.id === client.reportTemplateId) ?? tpl.data?.find((x) => x.isDefault);
  return <>
    <div className="hidden print:block" style={{ borderTop: `4px solid ${template?.brandingColor ?? "#000"}`, paddingTop: 8, marginBottom: 12 }}>{template?.brandingLogoUrl && <img src={template.brandingLogoUrl} alt="" className="mb-2 h-8" />}<div className="text-lg font-semibold">{client.name}</div><div className="text-sm">{fmtDate(p.from)} – {fmtDate(p.to)}</div></div>
    <PageHeader title={t("Berichte")}>
      <Select value={per} onChange={(v) => setPer(v || "year")} placeholder={t("Zeitraum")} options={[["month", t("Dieser Monat")], ["lastmonth", t("Letzter Monat")], ["quarter", t("Dieses Quartal")], ["year", t("Dieses Jahr")], ["lastyear", t("Letztes Jahr")]]} />
      <Select value={cmp} onChange={setCmp} placeholder={t("Ohne Vergleich")} options={[["prev", t("vs. Vorperiode")], ["yoy", t("vs. Vorjahr")]]} />
    </PageHeader>
    <Tabs value={tabNow} onValueChange={choose}>
      <TabsList className="mb-4 h-auto flex-wrap print:hidden">
        <TabsTrigger value="bwa">{t("BWA / GuV")}</TabsTrigger>{accrual && <TabsTrigger value="balance">{t("Bilanz")}</TabsTrigger>}<TabsTrigger value="runway">{t("Liquiditätsreichweite")}</TabsTrigger><TabsTrigger value="margin">{t("Marge nach Kanal")}</TabsTrigger><TabsTrigger value="ratios">{t("Kostenquoten & Benchmarking")}</TabsTrigger>
      </TabsList>
      <TabsContent value="bwa"><Bwa id={id} p={p} cmp={cmp} template={template} /></TabsContent>
      {accrual && <TabsContent value="balance"><Balance id={id} /></TabsContent>}
      <TabsContent value="runway"><Runway id={id} /></TabsContent>
      <TabsContent value="margin"><Margin id={id} p={p} /></TabsContent>
      <TabsContent value="ratios"><Ratios id={id} p={p} /></TabsContent>
    </Tabs>
    {template?.footerDisclaimer && <div className="mt-6 hidden text-xs print:block">{template.footerDisclaimer}</div>}
  </>;
}

function Bwa({ id, p, cmp, template }: { id: string; p: { from: string; to: string }; cmp: string; template: any }) {
  const { data, loading, error } = useApi<any>(`/clients/${id}/reports/bwa${qs({ ...p, compare: cmp })}`); const [open, setOpen] = useState<Record<string, boolean>>({});
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  const cur = data.current, prev = data.compare;
  const delta = (a: number, b?: number) => (b === undefined ? null : a - b);
  const prevGroup = (g: any) => prev?.groups.find((x: any) => x.bwaCategory === g.bwaCategory && x.kind === g.kind)?.total ?? 0;
  const empty = !cur.groups.length;
  return <>
    <div className="mb-4 grid gap-3 sm:grid-cols-3"><Metric label={t("Erlöse")} value={fmtEur(cur.revenue)} /><Metric label={t("Aufwand")} value={fmtEur(cur.expenses)} /><Metric label={t("Ergebnis")} value={fmtEur(cur.result)} red={cur.result < 0} /></div>
    {(cur.unratedAmount !== 0 || cur.unmappedAmount !== 0) && <Alert className="mb-4"><AlertDescription>{t("Unbewertete Konten und nicht zugeordnete Kategorien sind in den Summen nicht enthalten, bis sie bewertet sind.")}</AlertDescription></Alert>}
    <div className="mb-3 flex justify-end print:hidden"><Btn onClick={() => window.print()}><Printer className="size-4" />{t("Als PDF exportieren")}</Btn></div>
    {empty ? <Empty>{t("Keine Buchungen im Zeitraum")}</Empty> : <Table head={[t("Position"), t("Betrag"), ...(prev ? ["Vergleich", "Abweichung"] : [])]}>
      {(["revenue", "expense"] as const).flatMap((kind) => [<TableRow key={kind} className="bg-muted/50 font-medium"><Td>{kind === "revenue" ? t("Erlöse") : t("Aufwand")}</Td><Td>{fmtEur(kind === "revenue" ? cur.revenue : cur.expenses)}</Td>{prev && <><Td>{fmtEur(kind === "revenue" ? prev.revenue : prev.expenses)}</Td><Td>{fmtEur((kind === "revenue" ? cur.revenue - prev.revenue : cur.expenses - prev.expenses))}</Td></>}</TableRow>,
        ...cur.groups.filter((g: any) => g.kind === kind).flatMap((g: any) => { const k = kind + g.bwaCategory; return [
          <TableRow key={k} className="cursor-pointer" onClick={() => setOpen({ ...open, [k]: !open[k] })}><Td><span className="inline-flex items-center gap-1">{open[k] ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}{t(g.bwaCategory)}</span> {Object.entries(g.byTag).map(([tg, v]: any) => <Chip key={tg}>{(L.tag as any)[tg]}: {fmtNum(v, 0)}</Chip>)}</Td><Td>{fmtEur(g.total)}</Td>{prev && <><Td>{fmtEur(prevGroup(g))}</Td><Td>{fmtEur(delta(g.total, prevGroup(g))!)}</Td></>}</TableRow>,
          ...(open[k] ? g.lines.map((l: any) => <TableRow key={k + l.accountNumber + l.tag}><Td className="pl-8 text-muted-foreground">{l.accountNumber} {l.accountName} {l.unrated ? <Chip t="red">{t("unbewertet")}</Chip> : <Chip>{(L.tag as any)[l.tag]}</Chip>}</Td><Td className={l.unrated ? "text-muted-foreground line-through" : ""}>{fmtEur(l.amount)}</Td>{prev && <><Td /><Td /></>}</TableRow>) : [])]; })])}
      <TableRow className="font-semibold"><Td>{t("Ergebnis")}</Td><Td>{fmtEur(cur.result)}</Td>{prev && <><Td>{fmtEur(prev.result)}</Td><Td>{fmtEur(cur.result - prev.result)}</Td></>}</TableRow>
    </Table>}
  </>;
}

function Balance({ id }: { id: string }) {
  const { data, loading, error } = useApi<any>(`/clients/${id}/reports/balance-sheet`);
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  const ag = (a: any) => <Table head={[t("Nicht fällig"), t("1–30 Tage"), t("31–60 Tage"), t("61–90 Tage"), t("> 90 Tage")]}><TableRow><Td>{fmtEur(a.current)}</Td><Td>{fmtEur(a.d30)}</Td><Td>{fmtEur(a.d60)}</Td><Td>{fmtEur(a.d90)}</Td><Td>{fmtEur(a.over90)}</Td></TableRow></Table>;
  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-4"><Metric label={t("Forderungen")} value={fmtEur(data.receivables.total)} /><Metric label={t("Verbindlichkeiten")} value={fmtEur(data.payables.total)} /><Metric label={t("Liquide Mittel")} value={fmtEur(data.cash)} /><Metric label={t("Darlehen")} value={fmtEur(data.loans)} /></div>
    <Card title={t("Forderungen (Altersstruktur)")}>{ag(data.receivables.aging)}</Card><Card title={t("Verbindlichkeiten (Altersstruktur)")}>{ag(data.payables.aging)}</Card>
    <Card title={t("Anlagevermögen & Eröffnungsbilanz")}><p className="text-sm text-muted-foreground">{t("Für Anlagevermögen (inkl. Abschreibungsplan) und Eröffnungsbilanzwerte liegt noch keine Datenquelle vor.")}</p></Card>
  </div>;
}

function Runway({ id }: { id: string }) {
  const { data, loading, error } = useApi<any>(`/clients/${id}/reports/cash-runway`);
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  if (!data.hasBank) return <Empty>{t("Kein Bankkonto verbunden – Liquiditätsreichweite nicht berechenbar")}</Empty>;
  const cfg = { actual: { label: t("Kontostand"), color: "var(--foreground)" }, projected: { label: t("Prognose"), color: "var(--foreground)" } } satisfies ChartConfig; const lastActual = data.series.filter((s: any) => !s.projected).at(-1)?.month;
  const rs = data.series.map((s: any) => ({ month: s.month, actual: s.projected ? null : s.balance, projected: s.projected || s.month === lastActual ? s.balance : null })); const threshold = Math.round(data.targetBuffer); // target = 3 months of operating costs (avg. monthly outflow of the bank feed)
  return <>
    <div className="mb-4 grid gap-3 sm:grid-cols-3"><Metric label={t("Reichweite (Monate)")} value={data.runwayMonths ?? "∞"} red={data.runwayMonths !== null && data.runwayMonths < 3} /><Metric label={t("Kontostand")} value={fmtEur(data.balance)} /><Metric label={t("Monatlicher Cash-Burn")} value={fmtEur(data.monthlyBurn)} /></div>
    {data.dataQualityNote && <Alert className="mb-4"><AlertDescription>{t("Abgleich-Abdeckung: {p} % der Bankbuchungen sind zugeordnet – die Reichweite kann ungenau sein.", { p: data.reconciliationCoverage })}</AlertDescription></Alert>}
    <Card title={t("Kontostand (Verlauf und Prognose)")}><ChartContainer config={cfg} className="h-72 w-full"><AreaChart data={rs} margin={{ left: 4, right: 12 }}>
      <defs><linearGradient id="rwFill" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="var(--foreground)" stopOpacity={0.35} /><stop offset="95%" stopColor="var(--foreground)" stopOpacity={0.02} /></linearGradient></defs>
      <CartesianGrid vertical={false} /><XAxis dataKey="month" tickLine={false} axisLine={false} /><YAxis tickLine={false} axisLine={false} width={56} /><ChartTooltip content={<ChartTooltipContent />} />
      <Area dataKey="actual" type="monotone" stroke="var(--foreground)" strokeWidth={2} fill="url(#rwFill)" connectNulls={false} />
      <Area dataKey="projected" type="monotone" stroke="var(--foreground)" strokeWidth={2} strokeDasharray="5 4" fill="var(--foreground)" fillOpacity={0.05} connectNulls={false} />
      {threshold > 0 && <ReferenceLine y={threshold} stroke="var(--destructive)" strokeDasharray="6 4" label={{ value: t("Ziel: 3 Monate Betriebskosten"), position: "insideTopRight", fill: "var(--destructive)", fontSize: 11 }} />}
    </AreaChart></ChartContainer></Card>
  </>;
}

function Margin({ id, p }: { id: string; p: { from: string; to: string } }) {
  const { data, loading, error } = useApi<any[]>(`/clients/${id}/reports/margin-by-channel${qs(p)}`);
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  if (!data?.length) return <Empty>{t("Keine Einnahmequelle verbunden")}</Empty>;
  const cfg = { revenue: { label: t("Umsatz"), color: "var(--chart-1)" }, cogs: { label: t("Kosten (Gebühren)"), color: "var(--chart-4)" }, margin: { label: t("Marge"), color: "var(--chart-2)" } } satisfies ChartConfig;
  return <><Card title={t("Umsatz, Kosten und Marge je Kanal")}><ChartContainer config={cfg} className="h-72 w-full"><BarChart data={data} margin={{ left: 4, right: 12 }}><CartesianGrid vertical={false} /><XAxis dataKey="name" tickLine={false} axisLine={false} /><YAxis domain={[0, "auto"]} tickLine={false} axisLine={false} width={56} /><ChartTooltip content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} />{(["revenue", "cogs", "margin"] as const).map((k) => <Bar key={k} dataKey={k} fill={`var(--color-${k})`} radius={4}><LabelList dataKey={k} position="top" className="fill-foreground text-[10px]" formatter={(v: any) => fmtNum(Number(v), 0)} /></Bar>)}</BarChart></ChartContainer></Card>
    <div className="mt-4"><Table head={[t("Kanal"), t("Umsatz"), t("Kosten"), t("Marge"), t("Marge %")]}>{data.map((m) => <TableRow key={m.pluginId}><Td>{m.name}</Td><Td>{fmtEur(m.revenue)}</Td><Td>{fmtEur(m.cogs)}</Td><Td>{fmtEur(m.margin)}</Td><Td>{fmtNum(m.marginPct, 1)} %</Td></TableRow>)}</Table></div></>;
}

function Ratios({ id, p }: { id: string; p: { from: string; to: string } }) {
  const { data, loading, error } = useApi<any>(`/clients/${id}/reports/benchmarking${qs(p)}`);
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  const rows = data.items.map((i: any) => ({ metric: (L.metric as any)[i.metric], value: i.value ?? 0, median: i.benchmark?.median ?? null }));
  const cfg = { value: { label: t("Dieser Mandant"), color: "var(--chart-1)" }, median: { label: t("Kohorten-Median"), color: "var(--chart-2)" } } satisfies ChartConfig;
  return <>
    <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{data.items.map((i: any) => <Card key={i.metric}><div className="text-sm text-muted-foreground">{(L.metric as any)[i.metric]}</div><div className="text-3xl font-semibold tabular-nums">{i.value === null ? "–" : `${fmtNum(i.value, 1)} %`}</div>
      {i.benchmark ? <div className="mt-1 text-xs text-muted-foreground">{t("Median")} {fmtNum(i.benchmark.median, 1)} % · {fmtNum(i.benchmark.low, 1)}–{fmtNum(i.benchmark.high, 1)} %</div> : <div className="mt-1 text-xs text-muted-foreground">{t("Kein Vergleich (Kohorte unter 5 Mandanten)")}</div>}</Card>)}</div>
    {data.benchmarkAvailable ? <Card title={t("Dieser Mandant vs. Kohorten-Median")}><ChartContainer config={cfg} className="h-72 w-full"><BarChart data={rows} margin={{ left: 4, right: 12 }}><CartesianGrid vertical={false} /><XAxis dataKey="metric" tickLine={false} axisLine={false} /><YAxis tickLine={false} axisLine={false} width={36} unit="%" /><ChartTooltip content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} /><Bar dataKey="value" fill="var(--color-value)" radius={4} /><Bar dataKey="median" fill="var(--color-median)" radius={4} /></BarChart></ChartContainer></Card>
      : <Empty>{t("Für diese Kohorte liegen aus Datenschutzgründen keine Benchmarks vor (weniger als 5 Mandanten).")}</Empty>}
  </>;
}
