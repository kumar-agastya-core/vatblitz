"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { L } from "@/lib/labels";
import { can } from "@/lib/can";
import { fmtDate } from "@/lib/format";
import { Btn, Card, Chip, Empty, ErrorBox, Loading, PageHeader, Table, Td, TableRow, statusTone } from "@/components/app-ui";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DeadlineCalendar } from "@/components/deadline-calendar";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useClient } from "@/components/client/ctx";

export default function Deadlines() {
  const { id, role } = useClient(); const [st, setSt] = useState("upcoming"); const { data, loading, error, reload } = useApi<any>(`/clients/${id}/deadlines?status=${st}`);
  const [view, setView] = useState("cal"); const [month, setMonth] = useState(new Date());
  const upc = useApi<any>(`/clients/${id}/deadlines?status=upcoming`), ovd = useApi<any>(`/clients/${id}/deadlines?status=overdue`), dne = useApi<any>(`/clients/${id}/deadlines?status=done`); // calendar shows all three
  const calItems = [...(upc.data?.items ?? []), ...(ovd.data?.items ?? []), ...(dne.data?.items ?? [])];
  const calDone = async (d: any) => { await mark(d, "done"); upc.reload(); ovd.reload(); dne.reload(); };
  const tasks = useApi<any[]>(`/clients/${id}/tasks`); const [title, setTitle] = useState(""); const w = can(role, "deadlines");
  const mark = async (d: any, status: string) => { try { await api(`/clients/${id}/deadlines/${d.id}`, { method: "PATCH", body: { status } }); reload(); } catch (e: any) { toast.error(e.message); } };
  const addTask = async () => { if (!title.trim()) return; try { await api(`/clients/${id}/tasks`, { method: "POST", body: { title } }); setTitle(""); tasks.reload(); } catch (e: any) { toast.error(e.message); } };
  const toggle = async (tk: any) => { try { await api(`/clients/${id}/tasks/${tk.id}`, { method: "PATCH", body: { done: !tk.done } }); tasks.reload(); } catch (e: any) { toast.error(e.message); } };
  return <>
    <PageHeader title={t("Fristen")} sub={t("Gefilterte Sicht auf die Fristen dieses Mandanten")} />
    <Tabs value={view} onValueChange={setView}><TabsList className="mb-4"><TabsTrigger value="cal">{t("Kalender")}</TabsTrigger><TabsTrigger value="agenda">{t("Agenda")}</TabsTrigger></TabsList>
      <TabsContent value="cal"><DeadlineCalendar items={calItems} month={month} onMonthChange={setMonth} showClient={false} onDone={w ? calDone : undefined} /></TabsContent>
      <TabsContent value="agenda">
    <Tabs value={st} onValueChange={setSt}><TabsList className="mb-4">{(["upcoming", "overdue", "done"] as const).map((k) => <TabsTrigger key={k} value={k}>{(L.deadlineStatus as any)[k]}{data && <Badge variant="secondary" className="ml-2 rounded-full px-1.5">{data.counts[k]}</Badge>}</TabsTrigger>)}</TabsList></Tabs>
    <ErrorBox e={error} />
    {loading || !data ? <Loading /> : data.items.length === 0 ? <Empty>{st === "upcoming" ? t("Keine anstehenden Fristen") : st === "overdue" ? t("Keine überfälligen Fristen") : t("Noch keine erledigten Fristen")}</Empty> :
      <Table head={[t("Fristtyp"), t("Fällig"), t("Status"), t("Erledigt von"), ""]}>{data.items.map((d: any) => <TableRow key={d.id}><Td>{(L.deadline as any)[d.type]}</Td><Td>{fmtDate(d.dueDate)}</Td><Td><Chip t={statusTone(d.status)}>{(L.deadlineStatus as any)[d.status]}</Chip></Td><Td>{d.completedBy ?? "–"}</Td><Td>{d.status === "done" ? <Btn disabled={!w} onClick={() => mark(d, "upcoming")}>{t("Rückgängig")}</Btn> : <Btn disabled={!w} onClick={() => mark(d, "done")}>{t("Erledigt")}</Btn>}</Td></TableRow>)}</Table>}
      </TabsContent></Tabs>
    <h2 className="mb-2 mt-8 font-medium">{t("Aufgaben")}</h2>
    <Card>{w && <div className="mb-3 flex gap-2"><Input placeholder={t("Aufgabe hinzufügen")} value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addTask()} /><Btn onClick={addTask}><Plus className="size-4" /></Btn></div>}
      {!tasks.data?.length ? <p className="text-sm text-muted-foreground">{t("Keine Aufgaben")}</p> : tasks.data.map((tk) => <label key={tk.id} className="flex items-center gap-2 border-b py-2 text-sm last:border-0"><input type="checkbox" checked={tk.done} disabled={!w} onChange={() => toggle(tk)} /><span className={tk.done ? "text-muted-foreground line-through" : ""}>{tk.title}</span></label>)}</Card>
  </>;
}
