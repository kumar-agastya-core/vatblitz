"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Landmark, Plus, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { L } from "@/lib/labels";
import { can } from "@/lib/can";
import { fmtDate, fmtEur } from "@/lib/format";
import type { ColumnDef } from "@tanstack/react-table";
import { Btn, Card, Chip, Empty, ErrorBox, Loading, PageHeader, Table, Td, TableRow, statusTone } from "@/components/app-ui";
import { DataTable, SortHeader, multiFilter } from "@/components/data-table";
import { Donut, shade } from "@/components/charts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useClient } from "@/components/client/ctx";
import { cn } from "@/lib/utils";

const PUSH = { confirmed: "done", failed: "error", pending: "upcoming" } as const;
const BATCH = { open: "upcoming", reconciled: "done", mismatch: "error" } as const;
export const REV: Record<string, string> = { gross_sales: "Bruttoumsatz", refund: "Erstattung", marketplace_fee: "Marktplatzgebühr", processor_fee: "Zahlungsgebühr", shipping_income: "Versanderlöse", adjustment: "Anpassung", tip: "Trinkgeld" };
/** Mismatch reason codes (stored language-neutral) -> text. */
export function mismatchText(code: string | null) {
  if (!code) return ""; const [kind, a, b] = code.split(/[:|]/);
  if (kind === "sum") return t("Summe der Positionen {sum} € ≠ Gesamtbetrag {total} €", { sum: a, total: b });
  if (kind === "stripe_payout_sum") return t("Summe der Balance Transactions ≠ Auszahlungsbetrag ({d})", { d: code.split(":").slice(1).join(":") });
  return t("Fremdwährung {cur} wird nicht unterstützt", { cur: b ?? a });
}

function Inner() {
  const { id } = useClient(); const sp = useSearchParams(); const [tab, setTab] = useState(sp.get("plugin") ?? "unmatched"); const [batch, setBatch] = useState<{ pluginId: string; batchId: string } | null>(sp.get("plugin") && sp.get("batch") ? { pluginId: sp.get("plugin")!, batchId: sp.get("batch")! } : null);
  const plugins = useApi<any[]>(`/clients/${id}/plugins`);
  if (plugins.loading) return <Loading />; if (plugins.error) return <ErrorBox e={plugins.error} />;
  const list = plugins.data!;
  return <>
    <PageHeader title={t("Einnahmequellen")} sub={t("Was die verbundenen Plugins erfasst haben – aufgeschlüsselt nach Erlösart, bevor es im Hauptbuch verrechnet wird")} />
    {list.length === 0 ? <div className="rounded-lg border border-dashed p-10 text-center"><p className="mb-3 text-muted-foreground">{t("Keine Einnahmequelle verbunden")}</p><Button asChild><Link href={`/clients/${id}/integrations?tab=plugins`}><Plus />{t("Plugin hinzufügen")}</Link></Button></div> : <>
      <div className="mb-4 flex flex-wrap gap-3">{list.map((p) => <button key={p.id} onClick={() => setTab(p.id)} className="text-left"><Card className={cn("min-w-52 transition-colors hover:bg-muted/50", tab === p.id && "border-primary")}><div className="font-medium">{p.plugin.name}</div><div className="mt-1 flex flex-wrap gap-2"><Badge variant="outline" className="border-primary/40 text-primary">{t("Belegt: {scope}", { scope: p.channelScope || "–" })}</Badge><Chip t={statusTone(p.status)}>{(L.conn as any)[p.status] ?? p.status}</Chip></div></Card></button>)}</div>
      <Tabs value={tab} onValueChange={setTab}><TabsList className="mb-4 h-auto flex-wrap">{list.map((p) => <TabsTrigger key={p.id} value={p.id}>{p.plugin.name}</TabsTrigger>)}<TabsTrigger value="unmatched">{t("Nicht abgeglichen")}</TabsTrigger></TabsList>
        {list.map((p) => <TabsContent key={p.id} value={p.id}><Batches id={id} p={p} onOpen={(b) => setBatch({ pluginId: p.id, batchId: b })} /></TabsContent>)}
        <TabsContent value="unmatched"><Unreconciled id={id} onOpen={(pluginId, batchId) => setBatch({ pluginId, batchId })} /></TabsContent></Tabs></>}
    <BatchDetail id={id} sel={batch} onClose={() => setBatch(null)} />
  </>;
}

const BatchStatus = ({ s }: { s: string }) => <Chip t={statusTone((BATCH as any)[s])}>{s === "open" ? t("Offen") : s === "reconciled" ? t("Abgeglichen") : t("Betragsabweichung")}</Chip>;

function Batches({ id, p, onOpen }: { id: string; p: any; onOpen: (batchId: string) => void }) {
  const { data, loading, error } = useApi<any>(`/clients/${id}/plugins/${p.id}/settlement-batches`);
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  const cols: ColumnDef<any>[] = [
    { accessorKey: "externalSettlementId", header: t("Abrechnung"), meta: { label: t("Abrechnung"), className: "font-mono text-xs" } },
    { accessorKey: "periodStart", header: ({ column }) => <SortHeader column={column} title={t("Zeitraum")} />, meta: { label: t("Zeitraum") }, cell: ({ row: { original: b } }) => b.periodEnd ? `${fmtDate(b.periodStart)} – ${fmtDate(b.periodEnd)}` : fmtDate(b.periodStart) },
    { accessorFn: (b) => Number(b.totalNetAmount), id: "total", header: ({ column }) => <SortHeader column={column} title={t("Gesamt netto")} />, meta: { label: t("Gesamt netto"), className: "tabular-nums" }, cell: ({ row }) => fmtEur(Number(row.original.totalNetAmount)) },
    { accessorKey: "lineCount", header: t("Positionen"), meta: { label: t("Positionen") }, cell: ({ row: { original: b } }) => `${b.confirmedCount}/${b.lineCount}` },
    { accessorKey: "status", header: t("Status"), filterFn: multiFilter, meta: { label: t("Status") }, cell: ({ row }) => <BatchStatus s={row.original.status} /> },
    { id: "hint", enableHiding: false, header: "", cell: ({ row: { original: b } }) => b.status === "mismatch" ? <span className="inline-flex items-center gap-1 text-xs text-destructive" onClick={(e) => e.stopPropagation()}><AlertTriangle className="size-3.5" /><Link className="underline" href={`/clients/${id}/exceptions?category=completeness`}>{t("Zu den Ausnahmen")}</Link></span> : null },
  ];
  return <>
    <Alert className="mb-4"><TriangleAlert className="size-4" /><AlertDescription>{t("Diese Einnahmequelle ist automatisiert — bitte nicht manuell in Lexware erfassen.")}</AlertDescription></Alert>
    {data.items.length === 0 ? <Empty>{t("Noch keine Abrechnungen")}</Empty> : <DataTable columns={cols} data={data.items} getRowId={(b: any) => b.id} onRowClick={(b: any) => onOpen(b.id)} searchPlaceholder={t("Abrechnung suchen")} initialSort={[{ id: "periodStart", desc: true }]}
      facets={[{ id: "status", title: t("Status"), options: [["open", t("Offen")], ["reconciled", t("Abgeglichen")], ["mismatch", t("Betragsabweichung")]] }]} />}
  </>;
}

function Unreconciled({ id, onOpen }: { id: string; onOpen: (pluginId: string, batchId: string) => void }) {
  const { data, loading, error } = useApi<any>(`/clients/${id}/plugins/all/unmatched`);
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  if (!data.items.length) return <Empty>{t("Alle Abrechnungen sind abgeglichen")}</Empty>;
  return <Table head={[t("Plugin"), t("Abrechnung"), t("Gesamt netto"), t("Status"), t("Bankzuordnung"), t("Hinweis")]}>{data.items.map((b: any) => <TableRow key={b.batchId} className="cursor-pointer" onClick={() => onOpen(b.pluginId, b.batchId)}>
    <Td>{b.plugin}</Td><Td className="font-mono text-xs">{b.externalSettlementId}</Td><Td className="tabular-nums">{fmtEur(b.totalNetAmount)}</Td><Td><BatchStatus s={b.status} /></Td><Td>{b.bankMatched ? <Chip t="green">{t("Zugeordnet")}</Chip> : <Chip t="amber">{t("Nicht zugeordnet")}</Chip>}</Td>
    <Td className="max-w-xs whitespace-normal text-muted-foreground">{b.status === "mismatch" ? mismatchText(b.mismatchReason) : b.failedCount ? t("{n} Übertragung(en) fehlgeschlagen", { n: b.failedCount }) : b.pendingCount ? t("{n} Übertragung(en) ausstehend", { n: b.pendingCount }) : ""}</Td></TableRow>)}</Table>;
}

function BatchDetail({ id, sel, onClose }: { id: string; sel: { pluginId: string; batchId: string } | null; onClose: () => void }) {
  const { role } = useClient(); const { data, reload } = useApi<any>(sel ? `/clients/${id}/plugins/${sel.pluginId}/settlement-batches/${sel.batchId}` : null); const [raw, setRaw] = useState(false);
  const unmatch = async () => { try { await api(`/clients/${id}/plugins/${sel!.pluginId}/settlement-batches/${sel!.batchId}/match`, { method: "PATCH", body: { bankTransactionId: null } }); toast.success(t("Zuordnung gelöst")); reload(); } catch (e: any) { toast.error(e.message); } };
  const row = (k: string, v: React.ReactNode) => <div className="flex justify-between gap-4 border-b py-2 text-sm"><span className="text-muted-foreground">{k}</span><span className="text-right">{v}</span></div>;
  return <Sheet open={!!sel} onOpenChange={(o) => !o && onClose()}><SheetContent className="w-full overflow-y-auto sm:max-w-xl"><SheetHeader><SheetTitle>{data?.plugin ?? t("Abrechnung")}</SheetTitle><SheetDescription className="font-mono text-xs">{data?.externalSettlementId}</SheetDescription></SheetHeader>
    {data && <div className="px-4 pb-6">
      {data.status === "mismatch" && <Alert variant="destructive" className="mb-3"><AlertTriangle className="size-4" /><AlertDescription><div>{mismatchText(data.mismatchReason)}</div><Link className="underline" href={`/clients/${id}/exceptions?category=completeness`}>{t("Zu den Ausnahmen")}</Link></AlertDescription></Alert>}
      {row(t("Kanal"), <Badge variant="outline">{data.channelScope}</Badge>)}{row(t("Zeitraum"), data.periodEnd ? `${fmtDate(data.periodStart)} – ${fmtDate(data.periodEnd)}` : fmtDate(data.periodStart))}{row(t("Auszahlung am"), fmtDate(data.depositDate))}
      {row(t("Gesamt netto"), <b>{fmtEur(Number(data.totalNetAmount))}</b>)}{row(t("Summe der Positionen"), fmtEur(data.linesSum))}{row(t("Status"), <BatchStatus s={data.status} />)}
      {row(t("Bankzahlung"), data.bankTransaction ? <span className="inline-flex items-center gap-2"><Landmark className="size-4" />{fmtDate(data.bankTransaction.bookingDate)} · {fmtEur(data.bankTransaction.amount)}{can(role, "bankMatch") && <Btn onClick={unmatch}>{t("Zuordnung lösen")}</Btn>}</span> : <span className="text-muted-foreground">{t("Noch nicht zugeordnet")} <Link className="underline" href={`/clients/${id}/bank?tab=unmatched`}>{t("Zum Bankabgleich")}</Link></span>)}
      {data.items.length > 0 && (() => { const abs = data.items.map((i: any) => ({ name: t(REV[i.revenueCategory]), value: Math.abs(Number(i.amount)), amount: Number(i.amount) })); const tot = abs.reduce((a: number, x: any) => a + x.value, 0) || 1;
        return <div className="mt-4 grid items-center gap-4 sm:grid-cols-[13rem_1fr]"><Donut data={abs} centerLabel={t("Gesamt netto")} centerValue={fmtEur(Number(data.totalNetAmount))} className="mx-auto aspect-square h-48" />
          <ul className="space-y-1.5 text-sm">{abs.map((x: any, i: number) => <li key={x.name} className="flex items-center gap-2"><span className="size-2.5 shrink-0 rounded-sm bg-foreground" style={{ opacity: shade(i, abs.length) }} /><span className="flex-1">{x.name}</span><span className="tabular-nums text-muted-foreground">{Math.round((x.value / tot) * 100)} %</span><span className="w-24 text-right tabular-nums">{fmtEur(x.amount)}</span></li>)}</ul></div>; })()}
      <h3 className="mb-2 mt-5 font-medium">{t("Positionen je Erlösart")}</h3>
      <Table head={[t("Erlösart"), t("Konto"), t("Betrag"), t("Übertragung")]}>{data.items.map((i: any) => <TableRow key={i.revenueCategory}><Td>{t(REV[i.revenueCategory])}<div className="text-xs text-muted-foreground">{t("{n} Zeilen", { n: i.lineCount })}</div></Td><Td>{i.accountNumber ? `${i.accountNumber} ${i.accountName ?? ""}` : <Chip t="amber">{t("nicht zugeordnet")}</Chip>}</Td><Td className="tabular-nums">{fmtEur(i.amount)}</Td>
        <Td><Chip t={statusTone((PUSH as any)[i.status])}>{i.status}</Chip>{i.failureReason && <div className="max-w-40 whitespace-normal text-xs text-destructive">{i.failureReason}</div>}</Td></TableRow>)}</Table>
      <button className="mt-4 text-sm text-primary underline-offset-4 hover:underline" onClick={() => setRaw(!raw)}>{raw ? t("Rohzeilen ausblenden") : t("Rohzeilen anzeigen ({n})", { n: data.rawLines.length })}</button>
      {raw && <div className="mt-2 max-h-72 overflow-y-auto"><Table head={[t("Erlösart"), t("Beschreibung"), t("Betrag")]}>{data.rawLines.map((l: any) => <TableRow key={l.id}><Td>{t(REV[l.revenueCategory])}</Td><Td className="text-xs">{l.description}</Td><Td className="tabular-nums">{fmtEur(l.amount)}</Td></TableRow>)}</Table></div>}
    </div>}</SheetContent></Sheet>;
}
export default function Page() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }
