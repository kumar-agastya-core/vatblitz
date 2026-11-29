"use client";
import { t } from "@/lib/i18n";
import { L } from "@/lib/labels";import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Card, Chip, ErrorBox, Loading, PageHeader, Select, Table, Td, TableRow } from "@/components/app-ui";
import { HBars } from "@/components/charts";

const capTone: any = { light: "green", medium: "amber", overloaded: "red" };
export default function Workload() {
  const r = useRouter(); const [who, setWho] = useState("");
  const w = useApi<any[]>("/workload"); const clients = useApi<any>("/clients?pageSize=100"); const log = useApi<any>("/activity-log?action=client.reassigned,exception.resolved,deadline.done&pageSize=100");
  if (w.loading) return <Loading />; if (w.error) return <ErrorBox e={w.error} />;
  const users = w.data!.filter((u) => !who || u.userId === who);
  // Trend: tasks closed per week (last 8 weeks) derived from activity log
  const staff = w.data!.filter((u) => u.role === "bookkeeper");
  const weekIdx = Array.from({ length: 8 }, (_, i) => 7 - i);
  const weeks = weekIdx.map((wk) => ({ label: t("KW-{n}", { n: wk + 1 }), ...Object.fromEntries(staff.map((u) => [u.userId, (log.data?.items ?? []).filter((e: any) => { const age = (Date.now() - new Date(e.createdAt).getTime()) / 6048e5; return e.userId === u.userId && age >= wk && age < wk + 1 && /resolved|done|dismissed/.test(e.action); }).length])) }));
  const cfg = Object.fromEntries(staff.map((u, i) => [u.userId, { label: u.name, color: `var(--chart-${(i % 5) + 1})` }])) satisfies ChartConfig;
  return <>
    <PageHeader title={t("Team-Auslastung")}><Select value={who} onChange={setWho} placeholder={t("Alle")} options={w.data!.map((u) => [u.userId, u.name])} /></PageHeader>
    <div className="mb-4"><Card title={t("Offene Aufgaben pro Mitarbeiter")}><HBars data={users.map((u) => ({ name: u.name, value: u.openExceptions + u.upcomingDeadlines + u.pendingCloses }))} label={t("Offene Aufgaben")} />
      <p className="mt-1 text-xs text-muted-foreground">{t("Offene Ausnahmen + Fristen (7 Tage) + offene Abschlüsse")}</p></Card></div>
    <Table head={[t("Name"), t("Mandanten"), t("Offene Ausnahmen"), t("Fristen (7 Tage)"), t("Offene Abschlüsse"), t("Kapazität")]}>{users.map((u) => <TableRow key={u.userId}>
      <Td>{u.name}</Td><Td><button className="text-primary underline-offset-4 hover:underline" onClick={() => r.push(`/clients?bookkeeperId=${u.userId}`)}>{u.clientCount}</button></Td>
      <Td><button className="text-primary underline-offset-4 hover:underline" onClick={() => r.push(`/exceptions?assignedUserId=${u.userId}`)}>{u.openExceptions}</button></Td>
      <Td><button className="text-primary underline-offset-4 hover:underline" onClick={() => r.push("/deadlines")}>{u.upcomingDeadlines}</button></Td>
      <Td><button className="text-primary underline-offset-4 hover:underline" onClick={() => r.push("/compliance")}>{u.pendingCloses}</button></Td><Td><Chip t={capTone[u.capacity]}>{(L.capacity as any)[u.capacity]}</Chip></Td></TableRow>)}</Table>
    <h2 className="mb-2 mt-6 font-medium">{t("Zuweisung")}</h2>
    <Table head={[t("Mandant"), t("Aktueller Buchhalter"), t("Neu zuweisen")]}>{(clients.data?.items ?? []).map((c: any) => <TableRow key={c.id}><Td>{c.name}</Td><Td>{c.assignments.map((a: any) => a.user.name).join(", ") || "–"}</Td>
      <Td><select className="rounded border px-1 text-sm" value="" onChange={async (e) => { if (e.target.value) { await api(`/clients/${c.id}/assignments`, { method: "POST", body: { userId: e.target.value } }); clients.reload(); w.reload(); } }}><option value="">{t("Wählen…")}</option>{w.data!.filter((u) => u.role === "bookkeeper").map((u) => <option key={u.userId} value={u.userId}>{u.name}</option>)}</select></Td></TableRow>)}</Table>
    <div className="mt-6"><Card title={t("Erledigte Aufgaben pro Woche (8 Wochen)")}><ChartContainer config={cfg} className="h-64 w-full"><LineChart data={weeks} margin={{ left: 4, right: 12 }}><CartesianGrid vertical={false} /><XAxis dataKey="label" tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} /><ChartTooltip content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} />{staff.map((u) => <Line key={u.userId} dataKey={u.userId} type="monotone" stroke={`var(--color-${u.userId})`} strokeWidth={2} dot={{ r: 3 }} />)}</LineChart></ChartContainer></Card></div>
  </>;
}
