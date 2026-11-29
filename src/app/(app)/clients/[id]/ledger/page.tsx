"use client";
import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, qs, useApi } from "@/lib/client";
import { L } from "@/lib/labels";
import { can } from "@/lib/can";
import { fmtDate, fmtEur } from "@/lib/format";
import type { ColumnDef } from "@tanstack/react-table";
import { Btn, Chip, ErrorBox, Loading, PageHeader, Pager, Select, statusTone } from "@/components/app-ui";
import { DataTable, SortHeader, multiFilter } from "@/components/data-table";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useClient } from "@/components/client/ctx";

const VT = { salesinvoice: "Ausgangsrechnung", salescreditnote: "Ausgangsgutschrift", purchaseinvoice: "Eingangsrechnung", purchasecreditnote: "Eingangsgutschrift" } as const;
const VS = { open: "Offen", paid: "Bezahlt", paidoff: "Ausgeglichen", transferred: "Übertragen", sepadebit: "SEPA-Lastschrift" } as const;
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

const accountOpts = (items: any[]) => [...new Map(items.filter((v) => v.accountNumber).map((v) => [v.accountNumber, `${v.accountNumber} ${v.accountName ?? ""}`] as [string, string])).entries()].sort() as [string, string][];
const cols = (_: any[]): ColumnDef<any>[] => [
  { accessorKey: "voucherNumber", header: t("Nr."), meta: { label: t("Nr.") }, cell: ({ row }) => row.original.voucherNumber ?? "–" },
  { accessorKey: "voucherDate", header: ({ column }) => <SortHeader column={column} title={t("Datum")} />, meta: { label: t("Datum") }, cell: ({ row }) => fmtDate(row.original.voucherDate) },
  { accessorKey: "contactName", header: t("Kontakt"), meta: { label: t("Kontakt") }, cell: ({ row }) => row.original.contactName ?? "–" },
  { accessorKey: "acct", header: t("Konto"), filterFn: multiFilter, meta: { label: t("Konto") }, cell: ({ row }) => row.original.accountNumber ? `${row.original.accountNumber} ${row.original.accountName ?? ""}` : <Chip t="amber">{t("nicht zugeordnet")}</Chip> },
  { accessorKey: "tagKey", header: t("Verhaltens-Tag"), filterFn: multiFilter, meta: { label: t("Verhaltens-Tag") }, cell: ({ row }) => row.original.untagged ? <Chip t="red">{t("unbewertet")}</Chip> : <Chip>{(L.tag as any)[row.original.behavioralTag]}</Chip> },
  { accessorKey: "voucherType", header: t("Belegart"), filterFn: multiFilter, meta: { label: t("Belegart") }, cell: ({ row }) => t((VT as any)[row.original.voucherType] ?? row.original.voucherType) },
  { accessorKey: "signed", header: ({ column }) => <SortHeader column={column} title={t("Betrag")} />, meta: { label: t("Betrag"), className: "text-right tabular-nums" }, cell: ({ row }) => fmtEur(row.original.signed) },
  { accessorKey: "open", header: ({ column }) => <SortHeader column={column} title={t("Offen")} />, meta: { label: t("Offen"), className: "text-right tabular-nums" }, cell: ({ row }) => fmtEur(row.original.open) },
  { accessorKey: "voucherStatus", header: t("Status"), filterFn: multiFilter, meta: { label: t("Status") }, cell: ({ row }) => <Chip t={statusTone(row.original.voucherStatus)}>{t((VS as any)[row.original.voucherStatus])}</Chip> },
];

export default function Ledger() {
  const { id, client, role } = useClient();
  const locks = useApi<any>(`/clients/${id}/period-locks`); const accounts = useApi<any[]>(`/account-templates?skrVersion=${client.skrVersion}`);
  const [f, setF] = useState<{ from: string; to: string; page: number } | null>(null); const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { // default range: the current open period = the month after the latest locked one
    if (!locks.data || f) return; const l = locks.data.items.filter((x: any) => x.lockedAt).sort((a: any, b: any) => b.periodYear - a.periodYear || b.periodMonth - a.periodMonth)[0];
    const d = l ? new Date(l.periodYear, l.periodMonth, 1) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    setF({ from: iso(d), to: iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)), page: 1 });
  }, [locks.data, f]);
  const q = f ? qs({ ...f, pageSize: 100 }) : null; const { data, loading, error, reload } = useApi<any>(q ? `/clients/${id}/vouchers${q}` : null);
  if (!f) return <Loading />; const set = (k: string) => (v: string) => setF({ ...f, [k]: v, page: 1 });
  return <>
    <PageHeader title={t("Buchungen")} sub={t("Aus Lexware synchronisierte Belege – die Datenquelle für alle Berichte")} />
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <input type="date" className="h-8 rounded-md border bg-card px-2 text-sm" value={f.from} onChange={(e) => set("from")(e.target.value)} /><input type="date" className="h-8 rounded-md border bg-card px-2 text-sm" value={f.to} onChange={(e) => set("to")(e.target.value)} />
      <Btn onClick={() => setF({ ...f, from: "", to: "", page: 1 })}>{t("Alle Zeiträume")}</Btn>
    </div>
    <ErrorBox e={error} />
    {loading || !data ? <Loading /> : <>
      <DataTable columns={cols(data.items)} data={data.items.map((v: any) => ({ ...v, tagKey: v.untagged ? "untagged" : v.behavioralTag ?? "untagged", signed: (v.voucherType.endsWith("creditnote") ? -1 : 1) * Number(v.totalAmount), open: Number(v.openAmount), acct: v.accountNumber ?? "" }))} getRowId={(v: any) => v.id} onRowClick={(v: any) => setOpen(v.id)} pageSize={25}
        searchPlaceholder={t("Beleg suchen")} initialSort={[{ id: "voucherDate", desc: true }]} empty={data.backfillDone ? t("Keine Belege im Filter") : t("Noch keine Belege synchronisiert")}
        facets={[{ id: "acct", title: t("Konto"), options: accountOpts(data.items) }, { id: "tagKey", title: t("Verhaltens-Tag"), options: [["untagged", t("unbewertet")], ...Object.entries(L.tag)] as [string, string][] },
          { id: "voucherType", title: t("Belegart"), options: Object.entries(VT).map(([k, v]) => [k, t(v)] as [string, string]) }, { id: "voucherStatus", title: t("Status"), options: Object.entries(VS).map(([k, v]) => [k, t(v)] as [string, string]) }]} />
      {data.total > 100 && <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground"><span>{t("Zeige {n} von {total} Belegen – Zeitraum eingrenzen oder blättern", { n: data.items.length, total: data.total })}</span><Pager page={f.page} pageSize={100} total={data.total} set={(p) => setF({ ...f, page: p })} /></div>}</>}
    <Detail id={id} voucherId={open} role={role} onClose={() => setOpen(null)} onSaved={reload} />
  </>;
}

function Detail({ id, voucherId, role, onClose, onSaved }: { id: string; voucherId: string | null; role?: string; onClose: () => void; onSaved: () => void }) {
  const { data, reload } = useApi<any>(voucherId ? `/clients/${id}/vouchers/${voucherId}` : null);
  const save = async (tag: string | null) => { try { await api(`/clients/${id}/vouchers/${voucherId}/tag`, { method: "PATCH", body: { behavioralTag: tag } }); toast.success(t("Gespeichert")); reload(); onSaved(); } catch (e: any) { toast.error(e.message); } };
  const row = (k: string, v: React.ReactNode) => <div className="flex justify-between gap-4 border-b py-2 text-sm"><span className="text-muted-foreground">{k}</span><span className="text-right">{v}</span></div>;
  return <Sheet open={!!voucherId} onOpenChange={(o) => !o && onClose()}><SheetContent className="w-full overflow-y-auto sm:max-w-md"><SheetHeader><SheetTitle>{data?.voucherNumber ?? t("Beleg")}</SheetTitle><SheetDescription>{data?.contactName ?? ""}</SheetDescription></SheetHeader>
    {data && <div className="px-4 pb-4">
      {row(t("Datum"), fmtDate(data.voucherDate))}{row(t("Fällig"), fmtDate(data.dueDate))}{row(t("Betrag"), fmtEur(Number(data.totalAmount)))}{row(t("Offen"), fmtEur(Number(data.openAmount)))}{row(t("Konto"), data.accountNumber ? `${data.accountNumber} ${data.accountName ?? ""}` : "–")}{row(t("Status"), <Chip t={statusTone(data.voucherStatus)}>{t((VS as any)[data.voucherStatus])}</Chip>)}
      {row(t("Herkunft"), data.origin === "plugin" ? <Chip t="blue">{t("Plugin: {name}", { name: data.pluginMapping?.plugin ?? "" })}</Chip> : data.origin === "manual_upload" ? <Chip>{t("Manueller Upload")}</Chip> : <Chip>{t("Lexware-Synchronisation")}</Chip>)}
      {data.pluginMapping && row(t("Übertragungsstatus"), <Chip t={statusTone(data.pluginMapping.status === "confirmed" ? "done" : data.pluginMapping.status === "failed" ? "error" : "upcoming")}>{data.pluginMapping.status}</Chip>)}
      <div className="mt-4 space-y-2"><label className="block text-sm font-medium">{t("Verhaltens-Tag (Überschreibung)")}</label>
        <Select value={data.behavioralTagOverride ?? ""} onChange={(v) => can(role, "tagOverride") && save(v || null)} placeholder={data.templateTag ? t("Standard: {tag}", { tag: (L.tag as any)[data.templateTag] }) : t("Kein Tag (unbewertet)")} options={Object.entries(L.tag)} />
        <p className="text-xs text-muted-foreground">{t("Wird nur bei uns gespeichert und nicht nach Lexware zurückgeschrieben.")}</p>{!can(role, "tagOverride") && <p className="text-xs text-muted-foreground">{t("Keine Berechtigung")}</p>}</div>
      <a href={data.lexwareUrl} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"><ExternalLink className="size-4" />{t("In Lexware öffnen")}</a>
    </div>}</SheetContent></Sheet>;
}
