"use client";
import { t } from "@/lib/i18n";
import Link from "next/link";
import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { api, useApi } from "@/lib/client";
import { Btn, Chip, ErrorBox, Field, Loading, Modal, PageHeader, Table, Td, inputCls, statusTone, TableRow } from "@/components/app-ui";
import { DataTable, SortHeader, multiFilter } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { fmtDateTime } from "@/lib/format";
import { L } from "@/lib/labels";

const MATRIX: [string, string[]][] = [["Mandanten ansehen", ["✓", "✓ (zugewiesen)", "✓", "✓"]], ["Mandant anlegen", ["✓", "✓", "—", "—"]], ["Mandant bearbeiten", ["✓", "✓ (zugewiesen)", "—", "—"]], ["Buchhalter neu zuweisen", ["✓", "—", "—", "—"]], ["Ausnahmen lösen/verwerfen", ["✓", "✓ (zugewiesen)", "✓", "—"]], ["Kontenrahmen-Tags bearbeiten", ["✓", "—", "—", "—"]], ["Plugins aktivieren", ["✓", "✓ (zugewiesen)", "—", "—"]], ["Plugin-Typ registrieren", ["✓", "—", "—", "—"]], ["Periode sperren", ["✓", "✓", "✓", "—"]], ["Sperre aufheben", ["✓", "—", "✓ (Begründung)", "—"]], ["GoBD-Export", ["✓", "—", "✓", "—"]], ["Team verwalten / Einstellungen / Protokoll", ["✓", "—", "—", "—"]], ["Compliance ansehen", ["✓", "✓ (zugewiesen)", "✓", "—"]], ["Benchmarking", ["✓", "✓", "✓", "✓"]]];
export default function Team() {
  const { data, loading, error, reload } = useApi<any[]>("/users"); const clients = useApi<any>("/clients?pageSize=100"); const me = useApi<any>("/me");
  const [inv, setInv] = useState(false); const [f, setF] = useState({ email: "", role: "bookkeeper", clientIds: [] as string[] }); const [err, setErr] = useState(""); const [m, setM] = useState(false);
  const admin = me.data?.role === "admin";
  const patch = async (id: string, body: any, ask?: string) => { if (ask && !confirm(t(ask))) return; try { await api(`/users/${id}`, { method: "PATCH", body }); reload(); } catch (e: any) { alert(e.message); } };
  const cols: ColumnDef<any>[] = [
    { accessorKey: "name", header: ({ column }) => <SortHeader column={column} title={t("Name")} />, meta: { label: t("Name") }, cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: "email", header: t("E-Mail"), meta: { label: t("E-Mail") } },
    { accessorKey: "role", header: t("Rolle"), filterFn: multiFilter, meta: { label: t("Rolle") }, cell: ({ row }) => <Chip>{(L.role as any)[row.original.role]}</Chip> },
    { accessorKey: "assignedClientCount", header: ({ column }) => <SortHeader column={column} title={t("Mandanten")} />, meta: { label: t("Mandanten") }, cell: ({ row }) => <span title={row.original.assignedClients.map((c: any) => c.name).join(", ") || t("Keine Mandanten")} className="tabular-nums">{row.original.assignedClientCount}</span> },
    { accessorKey: "status", header: t("Status"), filterFn: multiFilter, meta: { label: t("Status") }, cell: ({ row }) => <Chip t={statusTone(row.original.status)}>{(L.userStatus as any)[row.original.status]}</Chip> },
    { accessorKey: "lastLoginAt", header: ({ column }) => <SortHeader column={column} title={t("Letzter Login")} />, meta: { label: t("Letzter Login") }, cell: ({ row }) => fmtDateTime(row.original.lastLoginAt) },
    { id: "actions", enableHiding: false, header: "", cell: ({ row }) => { const u = row.original; if (!admin) return null; return <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={t("Aktionen")}><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end"><DropdownMenuLabel>{u.name}</DropdownMenuLabel><DropdownMenuSeparator />
        <DropdownMenuSub><DropdownMenuSubTrigger>{t("Rolle ändern")}</DropdownMenuSubTrigger><DropdownMenuSubContent><DropdownMenuRadioGroup value={u.role} onValueChange={(v) => patch(u.id, { role: v })}>{Object.entries(L.role).map(([v, l]) => <DropdownMenuRadioItem key={v} value={v}>{l}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup></DropdownMenuSubContent></DropdownMenuSub>
        {u.status === "disabled" ? <DropdownMenuItem onSelect={() => patch(u.id, { status: "active" }, "Reaktivieren?")}>{t("Reaktivieren")}</DropdownMenuItem> : <DropdownMenuItem variant="destructive" onSelect={() => patch(u.id, { status: "disabled" }, "Deaktivieren?")}>{t("Deaktivieren")}</DropdownMenuItem>}</DropdownMenuContent></DropdownMenu>; } },
  ];
  return <>
    <PageHeader title={t("Team")}>{admin && <Btn v="primary" onClick={() => setInv(true)}>{t("Benutzer einladen")}</Btn>}</PageHeader>
    <ErrorBox e={error} />
    {loading ? <Loading /> : <DataTable columns={cols} data={data!} getRowId={(u: any) => u.id} searchPlaceholder={t("Name oder E-Mail suchen")} initialSort={[{ id: "name", desc: false }]}
      facets={[{ id: "role", title: t("Rolle"), options: Object.entries(L.role) as [string, string][] }, { id: "status", title: t("Status"), options: Object.entries(L.userStatus) as [string, string][] }]} />}
    <div className="mt-4"><button className="text-sm text-primary underline-offset-4 hover:underline" onClick={() => setM(!m)}>{t("Rollenmatrix")} {m ? t("ausblenden") : t("anzeigen")}</button>
      {m && <div className="mt-2"><Table head={[t("Modul / Aktion"), t("Admin"), t("Buchhalter"), t("Prüfer"), t("Nur Lesen")]}>{MATRIX.map(([a, r]) => <TableRow key={a}><Td>{t(a)}</Td>{r.map((c, i) => <Td key={i}>{t(c)}</Td>)}</TableRow>)}</Table></div>}</div>
    <p className="mt-4 text-xs text-muted-foreground">{t("Alle Rollenänderungen werden protokolliert.")} <Link className="text-primary underline-offset-4 hover:underline" href="/activity-log?action=role.changed">{t("Aktivitätsprotokoll")}</Link></p>
    {inv && <Modal title={t("Benutzer einladen")} onClose={() => setInv(false)}>
      <Field label={t("E-Mail")} error={err}><input className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      <Field label={t("Rolle")}><select className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{Object.entries(L.role).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      <Field label={t("Mandanten (optional)")}><select multiple className={inputCls} value={f.clientIds} onChange={(e) => setF({ ...f, clientIds: [...e.target.selectedOptions].map((o) => o.value) })}>{(clients.data?.items ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Btn v="primary" onClick={async () => { try { await api("/users/invite", { method: "POST", body: f }); setInv(false); setErr(""); reload(); } catch (e: any) { setErr(e.message === "Validierungsfehler" ? t("Gültige E-Mail erforderlich") : e.message); } }}>{t("Einladung senden")}</Btn></Modal>}
  </>;
}
