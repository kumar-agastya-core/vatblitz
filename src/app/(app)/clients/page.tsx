"use client";
import { t } from "@/lib/i18n";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, qs, useApi } from "@/lib/client";
import type { ColumnDef } from "@tanstack/react-table";
import { Btn, Chip, ErrorBox, Loading, PageHeader, Select, statusTone } from "@/components/app-ui";
import { DataTable, SortHeader, multiFilter } from "@/components/data-table";
import { Checkbox } from "@/components/ui/checkbox";
import { fmtDateTime } from "@/lib/format";
import { L } from "@/lib/labels";

function Inner() {
  const sp = useSearchParams(); const r = useRouter();
  const [sel, setSel] = useState<string[]>([]);
  const users = useApi<any[]>("/users"); const { data, loading, error, reload } = useApi<any>(`/clients${qs({ q: sp.get("q") ?? "", status: sp.get("status") ?? "", pageSize: 100 })}`);
  const stale = (d: string | null) => !d || Date.now() - new Date(d).getTime() > 48 * 36e5;
  const items: any[] = (data?.items ?? []).map((c: any) => ({ ...c, bookkeeperId: c.assignments[0]?.userId ?? "", vatFreq: c.vatProfiles[0]?.filingFrequency ?? "" }));
  const reassign = async (clientId: string, userId: string) => { await api(`/clients/${clientId}/assignments`, { method: "POST", body: { userId } }); reload(); };
  const bulk = async (what: "archive" | "reassign" | "export", userId?: string) => {
    if (what === "export") { const csv = items.filter((i) => sel.includes(i.id)).map((i) => [i.name, i.legalForm, i.status].join(";")).join("\n"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv])); a.download = "mandanten.csv"; a.click(); return; }
    if (what === "archive" && !confirm(t("{n} Mandant(en) archivieren?", { n: sel.length }))) return;
    for (const id of sel) what === "archive" ? await api(`/clients/${id}`, { method: "PATCH", body: { archived: true } }) : await api(`/clients/${id}/assignments`, { method: "POST", body: { userId } });
    setSel([]); reload();
  };
  const bks = (users.data ?? []).filter((u) => u.role === "bookkeeper");
  const toggle = (id: string) => setSel((x) => x.includes(id) ? x.filter((y) => y !== id) : [...x, id]);
  const cols: ColumnDef<any>[] = [
    { id: "select", enableHiding: false, header: () => <Checkbox aria-label={t("Alle auswählen")} checked={items.length > 0 && sel.length === items.length} onCheckedChange={(v) => setSel(v ? items.map((i) => i.id) : [])} />, cell: ({ row }) => <Checkbox aria-label={t("Auswählen")} checked={sel.includes(row.original.id)} onCheckedChange={() => toggle(row.original.id)} /> },
    { accessorKey: "name", header: ({ column }) => <SortHeader column={column} title={t("Name")} />, meta: { label: t("Name") }, cell: ({ row }) => <Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/clients/${row.original.id}`}>{row.original.name}</Link> },
    { accessorKey: "legalForm", header: t("Rechtsform"), filterFn: multiFilter, meta: { label: t("Rechtsform") }, cell: ({ row }) => <Chip>{(L.legalForm as any)[row.original.legalForm]}</Chip> },
    { accessorKey: "industryTag", header: t("Branche"), filterFn: multiFilter, meta: { label: t("Branche") }, cell: ({ row }) => row.original.industryTag ? <Chip>{(L.industry as any)[row.original.industryTag] ?? row.original.industryTag}</Chip> : "–" },
    { accessorKey: "accountingMethod", header: t("Methode"), meta: { label: t("Methode") }, cell: ({ row }) => <Chip>{(L.accounting as any)[row.original.accountingMethod]}</Chip> },
    { accessorKey: "vatFreq", header: t("USt"), meta: { label: t("USt") }, cell: ({ row }) => { const vp = row.original.vatProfiles[0]; return vp ? <><Chip>{(L.vatFreq as any)[vp.filingFrequency]}</Chip>{vp.kleinunternehmer && <Chip t="amber">{t("Kleinunternehmer")}</Chip>}</> : null; } },
    { accessorKey: "bookkeeperId", header: t("Buchhalter"), filterFn: multiFilter, meta: { label: t("Buchhalter") }, cell: ({ row }) => <select className="bg-transparent text-sm" value={row.original.bookkeeperId} onChange={(e) => reassign(row.original.id, e.target.value)} disabled={me(users)}><option value="">–</option>{bks.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select> },
    { accessorKey: "status", header: ({ column }) => <SortHeader column={column} title={t("Status")} />, filterFn: multiFilter, meta: { label: t("Status") }, cell: ({ row }) => <Chip t={statusTone(row.original.status)}>{(L.clientStatus as any)[row.original.status]}</Chip> },
    { accessorKey: "lastSyncedAt", header: ({ column }) => <SortHeader column={column} title={t("Zuletzt synchronisiert")} />, meta: { label: t("Zuletzt synchronisiert") }, cell: ({ row }) => <span className={stale(row.original.lastSyncedAt) ? "text-destructive" : ""}>{fmtDateTime(row.original.lastSyncedAt)}</span> },
    { accessorKey: "completenessScore", header: ({ column }) => <SortHeader column={column} title={t("Vollständigkeit")} />, meta: { label: t("Vollständigkeit") }, cell: ({ row }) => <Link href={`/clients/${row.original.id}/exceptions`} className="flex items-center gap-2"><span className="h-2 w-20 rounded bg-muted"><span className="block h-2 rounded bg-success" style={{ width: `${row.original.completenessScore}%` }} /></span><span className="tabular-nums">{row.original.completenessScore} %</span></Link> },
    { id: "actions", enableHiding: false, header: "", cell: ({ row }) => <div className="flex gap-1"><Btn onClick={() => r.push(`/clients/${row.original.id}`)}>{t("Öffnen")}</Btn><Btn v="danger" onClick={async () => { if (confirm(t("Archivieren?"))) { await api(`/clients/${row.original.id}`, { method: "PATCH", body: { archived: true } }); reload(); } }}>{t("Archiv")}</Btn></div> },
  ];
  return <>
    <PageHeader title={t("Mandanten")}><Btn v="primary" onClick={() => r.push("/onboarding")}>{t("Mandant hinzufügen")}</Btn></PageHeader>
    {sel.length > 0 && <div className="mb-2 flex items-center gap-2 rounded-md bg-accent p-2 text-sm">{sel.length} {t("ausgewählt")}
      <Select value="" onChange={(u) => u && bulk("reassign", u)} placeholder={t("Buchhalter zuweisen")} options={bks.map((u) => [u.id, u.name])} />
      <Btn onClick={() => bulk("export")}>{t("Liste exportieren")}</Btn><Btn v="danger" onClick={() => bulk("archive")}>{t("Archivieren")}</Btn></div>}
    <ErrorBox e={error} />
    {loading ? <Loading /> : <DataTable columns={cols} data={items} getRowId={(c: any) => c.id} searchPlaceholder={t("Mandant suchen")} initialSort={[{ id: "name", desc: false }]} initialHidden={{ accountingMethod: false }}
      empty={t("Keine Mandanten gefunden – Filter zurücksetzen")}
      facets={[{ id: "status", title: t("Status"), options: Object.entries(L.clientStatus) as [string, string][] }, { id: "legalForm", title: t("Rechtsform"), options: Object.entries(L.legalForm) as [string, string][] },
        { id: "industryTag", title: t("Branche"), options: ["restaurant", "ecommerce", "saas", "services", "freelance"].map((x) => [x, (L.industry as any)[x]] as [string, string]) }, { id: "bookkeeperId", title: t("Buchhalter"), options: bks.map((u) => [u.id, u.name] as [string, string]) }]} />}
  </>;
}
const me = (u: { error: any }) => !!u.error; // /users is admin/reviewer only -> inline reassign disabled for others
export default function Page() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }
