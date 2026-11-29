"use client";
import { t, getLang } from "@/lib/i18n";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { de, enUS } from "react-day-picker/locale";
import { api, qs, useApi } from "@/lib/client";
import { Btn, Chip, Empty, ErrorBox, Loading, PageHeader, Select, Table, Td, statusTone, TableRow } from "@/components/app-ui";
import { DeadlineCalendar } from "@/components/deadline-calendar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtDate } from "@/lib/format";
import { L } from "@/lib/labels";

const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const parse = (k: string) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };

export default function Deadlines() {
  const r = useRouter(); const [tab, setTab] = useState("cal");
  const [f, setF] = useState({ type: "", clientId: "", from: iso(new Date()), to: iso(new Date(Date.now() + 30 * 864e5)) });
  const [month, setMonth] = useState(new Date()); const [day, setDay] = useState<Date | undefined>(new Date());
  const clients = useApi<any>("/clients?pageSize=100");
  const all = useApi<any[]>(`/deadlines${qs({ ...f, from: "2000-01-01", to: iso(new Date()) })}`); // overdue source
  const { data, loading, error, reload } = useApi<any[]>(`/deadlines${qs(f)}`);
  const cal = useApi<any[]>(`/deadlines${qs({ type: f.type, clientId: f.clientId, from: iso(new Date(month.getFullYear(), month.getMonth() - 1, 1)), to: iso(new Date(month.getFullYear(), month.getMonth() + 2, 0)) })}`);
  const overdue = (all.data ?? []).filter((d) => d.status === "overdue");
  const rows = data ?? [];
  const done = async (id: string) => { try { await api(`/deadlines/${id}`, { method: "PATCH", body: { status: "done" } }); reload(); all.reload(); cal.reload(); } catch (e: any) { alert(e.message); } };
  const exportCsv = () => { const csv = rows.map((d) => [fmtDate(d.dueDate), d.client.name, (L.deadline as any)[d.type], (L.deadlineStatus as any)[d.status]].join(";")).join("\n"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv])); a.download = "fristen.csv"; a.click(); };
  const byDay = new Map<string, any[]>(); (cal.data ?? []).forEach((d) => { const k = d.dueDate.slice(0, 10); byDay.set(k, [...(byDay.get(k) ?? []), d]); });
  const keys = [...byDay.keys()]; const withOverdue = keys.filter((k) => byDay.get(k)!.some((d) => d.status === "overdue")).map(parse);
  const normal = keys.filter((k) => !byDay.get(k)!.some((d) => d.status === "overdue")).map(parse);
  const dot = "relative after:absolute after:bottom-1 after:left-1/2 after:size-1 after:-translate-x-1/2 after:rounded-full";
  const sel = day ? byDay.get(iso(day)) ?? [] : [];
  return <>
    <PageHeader title={t("Fristen")} />
    {overdue.length > 0 && <button className="mb-3 w-full rounded-md bg-destructive/10 p-3 text-left text-destructive" onClick={() => { setTab("agenda"); setF({ ...f, from: "2000-01-01", to: iso(new Date()) }); }}>{overdue.length} {t("überfällige Fristen – anzeigen")}</button>}
    <div className="mb-3 flex flex-wrap gap-2">
      <Select multi value={f.type} onChange={(v) => setF({ ...f, type: v })} placeholder={t("Fristtyp")} options={Object.entries(L.deadline)} />
      <Select value={f.clientId} onChange={(v) => setF({ ...f, clientId: v })} placeholder={t("Mandant")} options={(clients.data?.items ?? []).map((c: any) => [c.id, c.name])} />
      {tab === "agenda" && <><input type="date" className="rounded-md border bg-card px-2 py-1 text-sm" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        <input type="date" className="rounded-md border bg-card px-2 py-1 text-sm" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></>}</div>
    <Tabs value={tab} onValueChange={setTab}><TabsList className="mb-4"><TabsTrigger value="cal">{t("Kalender")}</TabsTrigger><TabsTrigger value="agenda">{t("Agenda")}</TabsTrigger></TabsList>
      <TabsContent value="cal">
        <ErrorBox e={cal.error} />
        <DeadlineCalendar items={cal.data ?? []} month={month} onMonthChange={setMonth} onDone={(d) => done(d.id)} onOpen={(d) => r.push(`/clients/${d.clientId}/deadlines`)} />
      </TabsContent>
      <TabsContent value="agenda">
        <ErrorBox e={error} />
        {loading ? <Loading /> : rows.length === 0 ? <Empty>{t("Keine Fristen im Zeitraum")}</Empty> :
          <Table head={[t("Datum"), t("Mandant"), t("Fristtyp"), t("Status"), t("Buchhalter"), t("Erledigt")]}>{rows.map((d) => <TableRow key={d.id} className="cursor-pointer hover:bg-muted/50" onClick={() => r.push(`/clients/${d.clientId}/deadlines`)}>
            <Td>{fmtDate(d.dueDate)}</Td><Td>{d.client.name}</Td><Td>{(L.deadline as any)[d.type]}</Td><Td><Chip t={statusTone(d.status)}>{(L.deadlineStatus as any)[d.status]}</Chip></Td>
            <Td>{d.client.assignments[0]?.user.name ?? "–"}</Td><Td><span onClick={(e) => e.stopPropagation()}>{d.status !== "done" && <Btn onClick={() => done(d.id)}>{t("Erledigt")}</Btn>}</span></Td></TableRow>)}</Table>}
        <div className="mt-3"><Btn onClick={exportCsv}>{t("CSV exportieren")}</Btn></div>
      </TabsContent></Tabs>
  </>;
}
