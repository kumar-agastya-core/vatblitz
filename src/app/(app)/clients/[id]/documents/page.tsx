"use client";
import { Suspense, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Lock, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { L } from "@/lib/labels";
import { can } from "@/lib/can";
import { fmtDate, fmtDateTime, fmtEur } from "@/lib/format";
import { Btn, Chip, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Select, Table, Td, TableRow } from "@/components/app-ui";
import { FileText } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useClient } from "@/components/client/ctx";
import { Approvals } from "@/components/client/approvals";
import { cn } from "@/lib/utils";

const OK = ["application/pdf", "image/jpeg", "image/png"]; const MAX = 5 * 1024 * 1024;
function Documents() {
  const sp = useSearchParams(); const { id, client, role } = useClient(); const { data, loading, error, reload } = useApi<any>(`/clients/${id}/documents`); const accounts = useApi<any[]>(`/account-templates?skrVersion=${client.skrVersion}`);
  const review = useApi<any>(`/clients/${id}/automation/review`); const ap = useApi<any>(`/clients/${id}/automation/approvals`); const unified = useApi<any>(`/clients/${id}/documents/unified`); const [busy, setBusy] = useState(false); const [drag, setDrag] = useState(false); const [rev, setRev] = useState<any>(null); const [q, setQ] = useState(""); const [q2, setQ2] = useState(""); const input = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({ vendor: "", amount: "", date: "", account: "", tag: "" });
  const upload = async (file: File) => {
    if (!OK.includes(file.type)) return toast.error(t("Nur PDF, JPG oder PNG erlaubt")); if (file.size > MAX) return toast.error(t("Maximal 5 MB"));
    setBusy(true); try { const fd = new FormData(); fd.append("file", file); const r = await fetch(`/api/v1/clients/${id}/documents`, { method: "POST", body: fd }); const j = await r.json(); if (!r.ok) throw new Error(j.details?.fieldErrors?.file?.[0] ?? j.error); toast.success(t("Dokument zur Prüfung bereitgestellt")); reload(); } catch (e: any) { toast.error(e.message); } setBusy(false);
  };
  const open = (d: any) => { setRev(d); setF({ vendor: d.extractedVendorName ?? "", amount: String(d.extractedAmount ?? ""), date: d.extractedDate ? d.extractedDate.slice(0, 10) : "", account: d.suggestedAccountNumber ?? "", tag: d.suggestedBehavioralTag ?? "" }); };
  const decide = async (what: "approve" | "reject") => { try { await api(`/clients/${id}/documents/${rev.id}/${what}`, { method: "PATCH", body: what === "approve" ? { vendor: f.vendor, amount: Number(f.amount), date: f.date, accountNumber: f.account, behavioralTag: f.tag } : {} }); toast.success(what === "approve" ? t("Freigegeben – Beleg ist jetzt gebucht") : t("Abgelehnt")); setRev(null); reload(); } catch (e: any) { toast.error(e.message); } };
  const pending = (data?.items ?? []).filter((d: any) => d.reviewStatus !== "approved"); const archive = (data?.items ?? []).filter((d: any) => d.reviewStatus === "approved" && (!q || (d.extractedVendorName ?? "").toLowerCase().includes(q.toLowerCase()) || (d.extractedDate ?? "").includes(q)));
  const waitingFiles = new Set<string>((ap.data?.vendors ?? []).flatMap((v: any) => v.files)); const waitingN = (ap.data?.counts.vendors ?? 0) + (ap.data?.counts.enrichments ?? 0) + (review.data?.items ?? []).filter((x: any) => !waitingFiles.has(x.file)).length;
  const st = (d: any) => d.reviewStatus === "rejected" ? <Chip t="red">{t("Abgelehnt")}</Chip> : d.reviewStatus === "approved" ? <Chip t="green">{t("Freigegeben")}</Chip> : <Chip t="blue">{t("In Prüfung")}</Chip>;
  return <>
    <PageHeader title={t("Belege & Rechnungen")} sub={t("Eingang für Belege, die noch nicht in Lexware gebucht sind – erst nach Prüfung zählen sie")} />
    {can(role, "upload") && <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); const file = e.dataTransfer.files[0]; if (file) upload(file); }} className={cn("mb-6 flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 text-center", drag && "border-primary bg-accent")}>
      {busy ? <Spinner /> : <UploadCloud className="size-8 text-muted-foreground" />}<div className="text-sm">{t("Datei hierher ziehen oder auswählen")}</div><div className="text-xs text-muted-foreground">{t("PDF, JPG, PNG · max. 5 MB")}</div>
      <input ref={input} type="file" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => { const file = e.target.files?.[0]; if (file) upload(file); e.target.value = ""; }} /><Btn onClick={() => input.current?.click()} disabled={busy}>{t("Datei auswählen")}</Btn></div>}
    <ErrorBox e={error} />
    <Tabs defaultValue={sp.get("tab") ?? "queue"}><TabsList className="mb-4"><TabsTrigger value="all">{t("Alle Dokumente")}</TabsTrigger><TabsTrigger value="queue">{t("Prüfwarteschlange")}</TabsTrigger><TabsTrigger value="status">{t("Verarbeitungsstatus")}</TabsTrigger><TabsTrigger value="archive">{t("Archiv")}</TabsTrigger><TabsTrigger value="review">{t("Freigaben")}{waitingN > 0 && <Badge variant="destructive" className="ml-2 rounded-full px-1.5">{waitingN}</Badge>}</TabsTrigger></TabsList>
      <TabsContent value="all"><UnifiedDocuments q={q2} setQ={setQ2} data={unified.data} loading={unified.loading} error={unified.error} /></TabsContent>
      <TabsContent value="queue">{loading ? <Loading /> : pending.length === 0 ? <Empty>{t("Keine Dokumente in Prüfung")}</Empty> : <Table head={[t("Datei"), t("Lieferant"), t("Betrag"), t("Datum"), t("Status"), ""]}>{pending.map((d: any) => <TableRow key={d.id}><Td>{d.fileName}</Td><Td>{d.extractedVendorName ?? "–"}</Td><Td>{d.extractedAmount ? fmtEur(Number(d.extractedAmount)) : "–"}</Td><Td>{fmtDate(d.extractedDate)}</Td><Td>{st(d)}</Td><Td>{d.reviewStatus === "pending_review" && <Btn onClick={() => open(d)}>{t("Prüfen")}</Btn>}</Td></TableRow>)}</Table>}</TabsContent>
      <TabsContent value="status"><p className="mb-3 text-sm text-muted-foreground">{t("Ein Upload erzeugt in Lexware sofort einen Beleg im Status „unchecked“. Er bleibt aus Hauptbuch und Berichten ausgeschlossen, bis er hier freigegeben wird und auf „open“ wechselt.")}</p>
        {(data?.items ?? []).length === 0 ? <Empty>{t("Noch keine Dokumente hochgeladen")}</Empty> : <Table head={[t("Datei"), t("Hochgeladen von"), t("Lexware-Status"), t("Unsere Prüfung")]}>{data.items.map((d: any) => <TableRow key={d.id}><Td>{d.fileName}</Td><Td>{d.uploadedBy} {d.fromClient && <Chip t="blue">{t("Neu vom Mandanten")}</Chip>}</Td><Td><Chip>{t("blank")}</Chip> → <Chip t={d.voucherStatus === "open" ? "slate" : "blue"}>{t("unchecked")}</Chip>{d.voucherStatus === "open" && <> → <Chip t="green">{t("open")}</Chip></>}</Td><Td>{st(d)}</Td></TableRow>)}</Table>}</TabsContent>
      <TabsContent value="review"><Approvals id={id} role={role} ap={ap} review={review} /></TabsContent>
      <TabsContent value="archive"><div className="mb-3 max-w-xs"><Input placeholder={t("Suche nach Lieferant oder Datum")} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {archive.length === 0 ? <Empty>{t("Keine archivierten Dokumente")}</Empty> : <Table head={[t("Datei"), t("Lieferant"), t("Betrag"), t("Datum"), ""]}>{archive.map((d: any) => <TableRow key={d.id}><Td>{d.fileName}</Td><Td>{d.extractedVendorName ?? "–"}</Td><Td>{fmtEur(Number(d.extractedAmount))}</Td><Td>{fmtDate(d.extractedDate)}</Td><Td>{d.locked && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Lock className="size-3" />{t("Periode gesperrt – schreibgeschützt")}</span>}</Td></TableRow>)}</Table>}<p className="mt-3 text-xs text-muted-foreground">{t("Aufbewahrung: 10 Jahre (GoBD).")}</p></TabsContent></Tabs>
    {rev && <Modal title={t("Dokument prüfen")} onClose={() => setRev(null)}>
      <Field label={t("Lieferant")}><Input value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label={t("Betrag (EUR)")}><Input type="number" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field><Field label={t("Datum")}><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field></div>
      <Field label={t("Konto")}><Select value={f.account} onChange={(v) => setF({ ...f, account: v })} placeholder={t("Wählen…")} options={(accounts.data ?? []).map((a) => [a.accountNumber, `${a.accountNumber} ${a.accountNameDe}`])} /></Field>
      <Field label={t("Verhaltens-Tag")}><Select value={f.tag} onChange={(v) => setF({ ...f, tag: v })} placeholder={t("Wählen…")} options={Object.entries(L.tag)} /></Field>
      <div className="flex gap-2"><Btn v="primary" disabled={!f.account || !f.tag || !can(role, "approveDoc")} onClick={() => decide("approve")}>{t("Freigeben")}</Btn><Btn v="danger" disabled={!can(role, "approveDoc")} onClick={() => decide("reject")}>{t("Ablehnen")}</Btn></div></Modal>}
  </>;
}
// A single, searchable view across every document the firm holds for this client - vendor invoices processed
// through Lexware (queue/status/archive tabs above) AND the source PDFs attached to delivery-plugin settlements
// (Lieferando/Wolt/Uber Eats). Grouped by month, newest first (so "where's last month's invoice" is a quick
// scroll, not a search), then by source within each month (so everything from one vendor or one plugin sits
// together) - the sorting a bookkeeper would actually use to relocate a specific document later.
function UnifiedDocuments({ q, setQ, data, loading, error }: { q: string; setQ: (v: string) => void; data: any; loading: boolean; error: any }) {
  const all: any[] = data?.items ?? [];
  const filtered = !q ? all : all.filter((d) => d.source.toLowerCase().includes(q.toLowerCase()) || d.fileName.toLowerCase().includes(q.toLowerCase()));
  const byMonth = new Map<string, any[]>();
  for (const d of filtered) { const k = d.date.slice(0, 7); if (!byMonth.has(k)) byMonth.set(k, []); byMonth.get(k)!.push(d); }
  const monthKeys = Array.from(byMonth.keys()).sort().reverse();
  const monthLabel = (k: string) => { const [y, m] = k.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" }); };
  return <div className="space-y-6">
    <div className="max-w-xs"><Input placeholder={t("Suche nach Lieferant, Plugin oder Dateiname")} value={q} onChange={(e) => setQ(e.target.value)} /></div>
    {loading ? <Loading /> : error ? <ErrorBox e={error} /> : all.length === 0 ? <Empty>{t("Noch keine Dokumente vorhanden")}</Empty> : filtered.length === 0 ? <Empty>{t("Keine Ergebnisse")}</Empty> : monthKeys.map((mk) => {
      const docs = byMonth.get(mk)!;
      const bySource = new Map<string, any[]>();
      for (const d of docs) { if (!bySource.has(d.source)) bySource.set(d.source, []); bySource.get(d.source)!.push(d); }
      const sources = Array.from(bySource.keys()).sort((a, b) => a.localeCompare(b));
      return <div key={mk}>
        <h3 className="mb-2 text-sm font-semibold capitalize">{monthLabel(mk)} <span className="font-normal text-muted-foreground">({docs.length})</span></h3>
        <div className="space-y-4">
          {sources.map((src) => <div key={src}>
            <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{src}</div>
            <div className="divide-y rounded-lg border">
              {bySource.get(src)!.sort((a, b) => b.date.localeCompare(a.date)).map((d) => <a key={d.id} href={d.viewHref} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-accent">
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <span className="flex-1 truncate">{d.fileName}</span>
                {d.amount != null && <span className="shrink-0 tabular-nums text-muted-foreground">{fmtEur(d.amount)}</span>}
                <span className="shrink-0 text-xs text-muted-foreground">{fmtDate(d.date)}</span>
                <Chip t={d.kind === "vendor_invoice" ? "blue" : "slate"}>{d.kind === "vendor_invoice" ? t("Rechnung") : t("Abrechnung")}</Chip>
              </a>)}
            </div>
          </div>)}
        </div>
      </div>;
    })}
  </div>;
}

export default function Page() { return <Suspense fallback={<Loading />}><Documents /></Suspense>; }
