"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { t, trDesc } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { L } from "@/lib/labels";
import { can } from "@/lib/can";
import { ageDays, fmtDate, fmtDateTime } from "@/lib/format";
import type { ColumnDef } from "@tanstack/react-table";
import { Btn, Chip, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Select, sevTone } from "@/components/app-ui";
import { DataTable, SortHeader, multiFilter } from "@/components/data-table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { useClient } from "@/components/client/ctx";

export default function Exceptions() {
  const { id, client, role } = useClient(); const [cat, setCat] = useState("unclassified"); useEffect(() => { const q = new URLSearchParams(location.search).get("category"); if (q) setCat(q); }, []); const [sel, setSel] = useState<any>(null);
  const { data, loading, error, reload } = useApi<any>(`/clients/${id}/exceptions?category=${cat}`);
  const accounts = useApi<any[]>(`/account-templates?skrVersion=${client.skrVersion}`);
  const [acc, setAcc] = useState(""); const [tag, setTag] = useState(""); const [note, setNote] = useState(""); const [busy, setBusy] = useState(false);
  const act = async (action: string) => { setBusy(true); try { await api(`/clients/${id}/exceptions/${sel.id}/resolve`, { method: "PATCH", body: { action, accountNumber: acc || undefined, behavioralTag: tag || undefined, note: note || undefined } }); toast.success(t("Ausnahme gelöst")); setSel(null); setAcc(""); setTag(""); setNote(""); reload(); } catch (e: any) { toast.error(e.message); } setBusy(false); };
  const open = (e: any) => { setSel(e); setAcc(""); setTag(""); setNote(""); };
  const tabs: [string, string][] = [["unclassified", "Nicht klassifiziert / unsicher"], ["sync", "Lexware-Synchronisierungsfehler"], ["completeness", "Datenlücken"]];
  const canR = can(role, "resolve");
  const cols: ColumnDef<any>[] = [
    { accessorKey: "type", header: t("Typ"), filterFn: multiFilter, meta: { label: t("Typ") }, cell: ({ row }) => <Chip>{(L.exception as any)[row.original.type] ?? t("Synchronisierungsfehler")}</Chip> },
    { accessorKey: "description", header: t("Beschreibung"), meta: { label: t("Beschreibung"), className: "max-w-md whitespace-normal" }, cell: ({ row }) => trDesc(row.original.description) },
    { accessorKey: "sourceName", header: t("Quelle"), meta: { label: t("Quelle") }, cell: ({ row }) => row.original.sourceName ?? "–" },
    { accessorKey: "age", header: ({ column }) => <SortHeader column={column} title={t("Alter")} />, meta: { label: t("Alter") }, cell: ({ row }) => `${row.original.age} ${t("Tage")}` },
    { accessorKey: "severity", header: ({ column }) => <SortHeader column={column} title={t("Schwere")} />, filterFn: multiFilter, meta: { label: t("Schwere") }, sortingFn: (a, b) => ["low", "medium", "high"].indexOf(a.original.severity) - ["low", "medium", "high"].indexOf(b.original.severity), cell: ({ row }) => <Chip t={sevTone(row.original.severity)}>{(L.severity as any)[row.original.severity]}</Chip> },
    { accessorKey: "assignee", header: t("Zugewiesen"), meta: { label: t("Zugewiesen") }, cell: ({ row }) => row.original.assignee || "–" },
    { id: "actions", enableHiding: false, header: "", cell: ({ row }) => <Btn onClick={() => open(row.original)}>{t("Lösen")}</Btn> },
  ];
  return <>
    <PageHeader title={t("Ausnahmen")} sub={t("Alles, was eine menschliche Entscheidung braucht, bevor es in den Berichten zählt")} />
    {data?.lockBlocked && <Alert variant="destructive" className="mb-4"><AlertTriangle className="size-4" /><AlertDescription>{t("Die Periodensperre ist blockiert, solange eine Ausnahme mit hoher Schwere offen ist.")} <Link className="underline" href={`/clients/${id}/vat?tab=lock`}>{t("Zur Periodensperre")}</Link></AlertDescription></Alert>}
    <Tabs value={cat} onValueChange={setCat}><TabsList className="mb-4 h-auto flex-wrap">{tabs.map(([k, l]) => <TabsTrigger key={k} value={k}>{t(l)}{data && <Badge variant="secondary" className="ml-2 rounded-full px-1.5">{data.counts[k]}</Badge>}</TabsTrigger>)}</TabsList></Tabs>
    <ErrorBox e={error} />
    {loading || !data ? <Loading /> : data.items.length === 0 ? <Empty>{cat === "unclassified" ? t("Keine offenen Klassifizierungen") : cat === "sync" ? t("Keine Synchronisierungsfehler") : t("Keine Datenlücken")}</Empty> :
      <DataTable key={cat} columns={cols} data={data.items.map((e: any) => ({ ...e, age: ageDays(e.openedAt), assignee: e.assignedUserName ?? "" }))} getRowId={(e: any) => e.id} searchPlaceholder={t("Ausnahme suchen")} initialSort={[{ id: "age", desc: true }]}
        facets={[{ id: "type", title: t("Typ"), options: Object.entries(L.exception) as [string, string][] }, { id: "severity", title: t("Schwere"), options: Object.entries(L.severity) as [string, string][] }]} />}
    {sel && <Modal title={t("Ausnahme lösen")} onClose={() => setSel(null)}>
      <p className="mb-4 text-sm text-muted-foreground">{trDesc(sel.description)}</p>
      {sel.clientAnswer && <div className="mb-4 rounded-md border border-blue-200 bg-blue-50 p-3 text-sm dark:border-blue-900 dark:bg-blue-950/40"><div className="text-xs font-medium text-muted-foreground">{t("Antwort des Mandanten")} · {fmtDateTime(sel.clientAnswer.answeredAt)}</div><div className="mt-1">{sel.clientAnswer.text}</div></div>}
      {sel.sourceType === "voucher" && <>
        <Field label={t("Konto zuordnen")}><Select value={acc} onChange={setAcc} placeholder={t("Wählen…")} options={(accounts.data ?? []).map((a) => [a.accountNumber, `${a.accountNumber} ${a.accountNameDe}`])} /></Field>
        <Field label={t("Verhaltens-Tag (optional)")}><Select value={tag} onChange={setTag} placeholder={t("Wählen…")} options={Object.entries(L.tag)} /></Field>
        <p className="mb-3 text-xs text-muted-foreground">{t("Die Zuordnung gilt für die gesamte Lexware-Kategorie und betrifft alle Belege mit dieser Kategorie.")}</p>
        <Btn v="primary" disabled={!acc || busy || !canR} onClick={() => act("assign")}>{t("Zuordnen und lösen")}</Btn></>}
      {sel.sourceType === "profile" && sel.sourceRecordRef.endsWith("smallBusiness") && <div className="mb-3"><Btn v="primary" disabled={role !== "admin" || busy} title={role !== "admin" ? t("Nur Admin") : ""} onClick={() => act("update_vat_profile")}>{t("VAT-Profil aktualisieren")}</Btn></div>}
      {sel.sourceType === "connection" && <p className="mb-3 text-sm"><Link className="text-primary underline-offset-4 hover:underline" href={`/clients/${id}/integrations`}>{t("Zu den Integrationen")}</Link></p>}
      {sel.sourceType === "plugin-batch" && <div className="mb-3 space-y-2"><p className="text-sm"><Link className="text-primary underline-offset-4 hover:underline" href={`/clients/${id}/income?plugin=${sel.pluginId}&batch=${sel.batchId}`}>{t("Abrechnung ansehen")}</Link></p><p className="text-xs text-muted-foreground">{t("Die Abrechnung wird erst übertragen, wenn die Abweichung bewusst übernommen wird (Gesamtbetrag = Summe der Positionen).")}</p><Field label={t("Begründung")}><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field><Btn v="primary" disabled={!canR || busy || !note.trim()} onClick={() => act("accept_batch")}>{t("Abweichung übernehmen und übertragen")}</Btn></div>}
      {sel.sourceType === "bank-txn" && <p className="mb-3 text-sm"><Link className="text-primary underline-offset-4 hover:underline" href={`/clients/${id}/bank?tab=unmatched`}>{t("Zum Bankabgleich")}</Link></p>}
      {sel.sourceType !== "voucher" && <><Field label={t("Notiz")}><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field><Btn disabled={!canR || busy} onClick={() => act("acknowledge")}>{t("Bestätigen")}</Btn></>}
    </Modal>}
  </>;
}
