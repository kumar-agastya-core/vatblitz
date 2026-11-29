"use client";
import { t, trDesc } from "@/lib/i18n";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, qs, useApi } from "@/lib/client";
import type { ColumnDef } from "@tanstack/react-table";
import { Bars, Btn, Card, Chip, ErrorBox, Loading, Modal, PageHeader, Select, sevTone, Field, inputCls } from "@/components/app-ui";
import { DataTable, SortHeader, multiFilter } from "@/components/data-table";
import { Checkbox } from "@/components/ui/checkbox";
import { ageDays } from "@/lib/format";
import { ageBuckets, L } from "@/lib/labels";

function Inner() {
  const sp = useSearchParams(); const r = useRouter();
  const clientId = sp.get("clientId") ?? "";
  const [sel, setSel] = useState<string[]>([]); const [dismiss, setDismiss] = useState<string[] | null>(null); const [note, setNote] = useState(""); const [err, setErr] = useState("");
  const { data, loading, error, reload } = useApi<any>(`/exceptions${qs({ clientId, pageSize: 100 })}`);
  const users = useApi<any[]>("/users");
  const all: any[] = (data?.items ?? []).map((e: any) => ({ ...e, clientName: e.client.name, age: ageDays(e.openedAt), ageBucket: ageBuckets.find((b) => ageDays(e.openedAt) >= b[1] && ageDays(e.openedAt) <= b[2])?.[0] ?? "", assigned: e.assignedUserId ?? "" }));
  const act = async (ids: string[], body: any) => { for (const id of ids) await api(`/exceptions/${id}`, { method: "PATCH", body }); setSel([]); reload(); };
  const doDismiss = async () => { if (!note.trim()) return setErr(t("Begründung erforderlich")); await act(dismiss!, { status: "dismissed", resolutionNote: note }); setDismiss(null); setNote(""); setErr(""); };
  const people = (users.data ?? []).map((u) => [u.id, u.name] as [string, string]);
  const toggle = (id: string) => setSel((x) => x.includes(id) ? x.filter((y) => y !== id) : [...x, id]);
  const clientNames = [...new Set(all.map((e) => e.clientName))].sort().map((n) => [n, n] as [string, string]);
  const cols: ColumnDef<any>[] = [
    { id: "select", enableHiding: false, header: () => <Checkbox aria-label={t("Alle auswählen")} checked={all.length > 0 && sel.length === all.length} onCheckedChange={(v) => setSel(v ? all.map((i) => i.id) : [])} />, cell: ({ row }) => <Checkbox aria-label={t("Auswählen")} checked={sel.includes(row.original.id)} onCheckedChange={() => toggle(row.original.id)} /> },
    { accessorKey: "clientName", header: ({ column }) => <SortHeader column={column} title={t("Mandant")} />, filterFn: multiFilter, meta: { label: t("Mandant") }, cell: ({ row }) => <button className="text-primary underline-offset-4 hover:underline" onClick={() => r.push(`/exceptions?clientId=${row.original.client.id}`)}>{row.original.clientName}</button> },
    { accessorKey: "type", header: t("Typ"), filterFn: multiFilter, meta: { label: t("Typ") }, cell: ({ row }) => <Chip>{(L.exception as any)[row.original.type] ?? row.original.type}</Chip> },
    { accessorKey: "description", header: t("Beschreibung"), meta: { label: t("Beschreibung"), className: "max-w-md whitespace-normal" }, cell: ({ row }) => trDesc(row.original.description) },
    { accessorKey: "age", header: ({ column }) => <SortHeader column={column} title={t("Alter")} />, meta: { label: t("Alter") } },
    { accessorKey: "ageBucket", header: t("Altersgruppe"), filterFn: multiFilter, meta: { label: t("Altersgruppe") }, cell: ({ row }) => row.original.ageBucket },
    { accessorKey: "severity", header: ({ column }) => <SortHeader column={column} title={t("Schwere")} />, filterFn: multiFilter, meta: { label: t("Schwere") }, sortingFn: (a, b) => ["low", "medium", "high"].indexOf(a.original.severity) - ["low", "medium", "high"].indexOf(b.original.severity), cell: ({ row }) => <Chip t={sevTone(row.original.severity)}>{(L.severity as any)[row.original.severity]}</Chip> },
    { accessorKey: "assigned", header: t("Zugewiesen"), filterFn: multiFilter, meta: { label: t("Zugewiesen") }, cell: ({ row }) => <select className="bg-transparent text-sm" value={row.original.assigned} onChange={(ev) => act([row.original.id], { status: "reassigned", assignedUserId: ev.target.value || null })}><option value="">–</option>{people.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select> },
    { id: "actions", enableHiding: false, header: "", cell: ({ row }) => <div className="flex gap-1"><Btn onClick={() => act([row.original.id], { status: "resolved" })}>{t("Gelöst")}</Btn><Btn v="danger" onClick={() => setDismiss([row.original.id])}>{t("Verwerfen")}</Btn></div> },
  ];
  return <>
    <PageHeader title={t("Ausnahmen")} badge={<Chip t="blue">{data?.total ?? 0}</Chip>}>{clientId && <Btn onClick={() => r.push("/exceptions")}>{t("Alle Mandanten")}</Btn>}</PageHeader>
    <div className="mb-4 grid gap-4 md:grid-cols-2">
      <Card title={t("Nach Schwere")}><Bars data={(["low", "medium", "high"] as const).map((s) => ({ label: (L.severity as any)[s], value: all.filter((e: any) => e.severity === s).length }))} /></Card>
      <Card title={t("Nach Alter")}><Bars data={ageBuckets.map((b) => ({ label: b[0], value: all.filter((e: any) => e.ageBucket === b[0]).length }))} /></Card></div>
    {sel.length > 0 && <div className="mb-2 flex items-center gap-2 rounded bg-accent p-2 text-sm">{sel.length} {t("ausgewählt")}
      <Select value="" onChange={(u) => u && act(sel, { status: "reassigned", assignedUserId: u })} placeholder={t("Neu zuweisen")} options={people} /><Btn v="danger" onClick={() => setDismiss(sel)}>{t("Verwerfen")}</Btn></div>}
    <ErrorBox e={error} />
    {loading ? <Loading /> : <DataTable columns={cols} data={all} getRowId={(e: any) => e.id} searchPlaceholder={t("Ausnahme suchen")} initialSort={[{ id: "severity", desc: true }]} initialHidden={{ ageBucket: false }} empty={t("Keine Ausnahmen offen")}
      facets={[{ id: "type", title: t("Typ"), options: Object.entries(L.exception) as [string, string][] }, { id: "severity", title: t("Schwere"), options: Object.entries(L.severity) as [string, string][] }, { id: "clientName", title: t("Mandant"), options: clientNames },
        { id: "assigned", title: t("Zugewiesen"), options: people }, { id: "ageBucket", title: t("Alter"), options: ageBuckets.map((b) => [b[0], t("{n} Tage", { n: b[0] })] as [string, string]) }]} />}
    {dismiss && <Modal title={t("Ausnahme verwerfen")} onClose={() => setDismiss(null)}><Field label={t("Begründung (ein Satz)")} error={err}><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field><Btn v="primary" onClick={doDismiss}>{t("Verwerfen")}</Btn></Modal>}
  </>;
}
export default function Page() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }
