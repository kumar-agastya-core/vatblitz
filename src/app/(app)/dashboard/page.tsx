"use client";
import { t } from "@/lib/i18n";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApi } from "@/lib/client";
import type { ColumnDef } from "@tanstack/react-table";
import { Btn, Card, Chip, ErrorBox, Loading, Metric, PageHeader, Select, Empty, sevTone } from "@/components/app-ui";
import { DataTable, SortHeader, multiFilter } from "@/components/data-table";
import { HBars, TrendArea } from "@/components/charts";
import { fmtDate, fmtDateTime, ageDays } from "@/lib/format";
import { L } from "@/lib/labels";

export default function Dashboard() {
  const r = useRouter(); const [range, setRange] = useState("this");
  const d = useApi<any>("/dashboard"); const w = useApi<any[]>("/workload");
  if (d.loading) return <Loading />; if (d.error) return <ErrorBox e={d.error} />;
  const { kpis, nextDeadlines, exceptions, activity, exceptionTrend } = d.data;
  const exRows = exceptions.map((e: any) => ({ ...e, clientName: e.client.name, age: ageDays(e.openedAt), assignee: e.assignedUserName ?? "–" }));
  const cols: ColumnDef<any>[] = [
    { accessorKey: "clientName", header: t("Mandant"), meta: { label: t("Mandant") } },
    { accessorKey: "type", header: t("Typ"), filterFn: multiFilter, meta: { label: t("Typ") }, cell: ({ row }) => <Chip>{(L.exception as any)[row.original.type] ?? row.original.type}</Chip> },
    { accessorKey: "severity", header: ({ column }) => <SortHeader column={column} title={t("Schwere")} />, filterFn: multiFilter, meta: { label: t("Schwere") }, sortingFn: (a, b) => ["low", "medium", "high"].indexOf(a.original.severity) - ["low", "medium", "high"].indexOf(b.original.severity), cell: ({ row }) => <Chip t={sevTone(row.original.severity)}>{(L.severity as any)[row.original.severity]}</Chip> },
    { accessorKey: "age", header: ({ column }) => <SortHeader column={column} title={t("Alter")} />, meta: { label: t("Alter") }, cell: ({ row }) => `${row.original.age} ${t("Tage")}` },
    { accessorKey: "assignee", header: t("Zugewiesener Buchhalter"), filterFn: multiFilter, meta: { label: t("Zugewiesener Buchhalter") } },
  ];
  const staff = (w.data ?? []).map((u) => ({ name: u.name, value: u.openExceptions + u.upcomingDeadlines + u.pendingCloses }));
  return <>
    <PageHeader title={t("Dashboard")} sub={t("Was braucht heute Ihre Aufmerksamkeit?")}>
      <Select value={range} onChange={(v) => setRange(v || "this")} placeholder={t("Zeitraum")} options={[["this", t("Dieser Monat")], ["last", t("Letzter Monat")], ["custom", t("Benutzerdefiniert")]]} />
    </PageHeader>
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Metric label={t("Aktive Mandanten")} value={kpis.activeClients} href="/clients?status=active" />
      <Metric label={t("Mandanten mit Prüfbedarf")} value={kpis.clientsNeedingReview} red={kpis.clientsNeedingReview > 0} href="/exceptions" />
      <Metric label={t("Fristen (7 Tage)")} value={kpis.upcomingDeadlines} href="/deadlines" />
      <Metric label={t("Unter Liquiditätsschwelle")} value={kpis.belowRunway} red={kpis.belowRunway > 0} href="/clients" />
    </div>
    <div className="mb-4"><Card title={t("Offene Ausnahmen – letzte 30 Tage")}><TrendArea data={exceptionTrend} xKey="date" yKey="open" label={t("Offene Ausnahmen")} /></Card></div>
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={t("Nächste 5 Fristen")}>
        {nextDeadlines.length === 0 ? <Empty>{t("Keine Fristen im Zeitraum")}</Empty> : nextDeadlines.map((x: any) => <div key={x.id} className="flex justify-between border-b py-1 text-sm"><span>{x.client.name} – {(L.deadline as any)[x.type]}</span><span>{fmtDate(x.dueDate)}</span></div>)}
        <Link className="mt-2 inline-block text-sm text-primary underline-offset-4 hover:underline" href="/deadlines">{t("Alle ansehen")}</Link>
      </Card>
      <Card title={t("Auslastung pro Buchhalter")}>
        {w.error ? <div className="text-sm text-muted-foreground">{t("Nur für Admin/Prüfer sichtbar")}</div> : staff.length === 0 ? <Empty>{t("Keine Daten")}</Empty> : <><HBars data={staff} label={t("Offene Aufgaben")} />
          <Link className="mt-2 inline-block text-sm text-primary underline-offset-4 hover:underline" href="/workload">{t("Alle ansehen")}</Link></>}
      </Card>
    </div>
    <div className="mt-4"><Card title={t("Top 10 offene Ausnahmen")}>
      {exceptions.length === 0 ? <Empty>{t("Keine Ausnahmen offen")}</Empty> :
        <DataTable columns={cols} data={exRows} getRowId={(e: any) => e.id} pageSize={10} searchPlaceholder={t("Ausnahme suchen")} onRowClick={(e: any) => r.push(`/clients/${e.client.id}/exceptions`)}
          facets={[{ id: "severity", title: t("Schwere"), options: Object.entries(L.severity) as [string, string][] }, { id: "assignee", title: t("Zugewiesener Buchhalter") }]} />}
    </Card></div>
    <div className="mt-4"><Card title={t("Letzte Aktivitäten")}><div className="max-h-64 overflow-y-auto">
      {activity.map((a: any) => <div key={a.id} className="flex justify-between border-b py-1 text-sm"><span>{t(a.action)}</span><span className="text-muted-foreground">{fmtDateTime(a.createdAt)}</span></div>)}</div></Card></div>
    <div className="mt-4 flex gap-2"><Btn v="primary" onClick={() => r.push("/onboarding")}>{t("Mandant anlegen")}</Btn><Btn onClick={() => r.push("/clients")}>{t("Alle Mandanten")}</Btn></div>
  </>;
}
