// Shared dedicated "app" page for the 3 restaurant delivery-marketplace plugins (Lieferando, Wolt, Uber Eats).
// Reuses the existing plugin-agnostic machinery end to end: the settlement-batches list endpoint (with the
// categoryBreakdown field added for this), the sum-vs-payout integrity check and mismatch flagging already in
// ingestBatches, and the existing Einnahmequellen page for full batch drill-down + bank reconciliation — this page
// only adds what's genuinely platform-specific: the upload box and the "wallet" framing the firm asked for
// (income − expenses = what got transferred to the bank, with tip called out separately since it's held in trust
// for staff, not the restaurant's own revenue — matching the "Trinkgelder (durchlaufender Posten)" Lexware category,
// and adjustments called out separately too, since they're neither ordinary income nor an ordinary fee).
"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { UploadCloud, Paperclip, Plus, Pencil } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { useLang } from "@/components/LangProvider";
import { useApi } from "@/lib/client";
import { can } from "@/lib/can";
import { fmtDate, fmtEur } from "@/lib/format";
import { Btn, Card, Chip, Empty, ErrorBox, Loading, Metric, Select, Table, Td, TableRow } from "@/components/app-ui";
import { Download } from "lucide-react";
import { cn } from "@/lib/utils";
import { periodKey, bucketDateRange, type Granularity } from "@/lib/period-rollup";
import { EditBatchModal } from "./edit-batch-modal";
import { WalletTrendChart, type WalletTrendPoint } from "./wallet-trend-chart";

const CAT_LABEL: Record<string, string> = { gross_sales: "Bruttoumsatz", shipping_income: "Versandeinnahmen", refund: "Erstattung", adjustment: "Anpassung", marketplace_fee: "Marktplatzgebühr", processor_fee: "Zahlungsgebühr", tip: "Trinkgeld" };
const CORE_ROWS = ["gross_sales", "shipping_income", "refund", "adjustment", "marketplace_fee", "processor_fee"] as const; // every category except tip — the restaurant's own economics; Σ these + tip = net payout
const NON_ADJUSTMENT_ROWS = CORE_ROWS.filter((k) => k !== "adjustment"); // "adjustment" gets its own KPI tile instead of being folded into income/expenses — it's neither ordinary revenue nor an ordinary fee
const BATCH_STATUS_TONE: Record<string, string> = { open: "amber", reconciled: "green", mismatch: "red" };
const PAGE_SIZES = [20, 50] as const; // default 20 per page; 50 is the most ever shown on one page

type FilterGranularity = "all" | Granularity;

/** Human label for a bucket key - a locale-aware "September 2026" for months (so no translated month-name table
 *  is needed), a compact "Q3 2026" for quarters, and the bare year for years. */
function bucketLabel(key: string, g: Granularity, lang: string): string {
  if (g === "year") return key;
  if (g === "quarter") { const [y, q] = key.split("-Q"); return `Q${q} ${y}`; }
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(lang === "de" ? "de-DE" : "en-US", { month: "long", year: "numeric" });
}

const UPLOAD_STAGES = ["Datei(en) werden hochgeladen…", "Wird mit KI ausgelesen…", "Summen werden geprüft…", "Wird gespeichert…"];

export interface DeliveryAppConfig {
  slug: string;
  label: string;
  multipleFiles?: boolean; // Wolt: up to 3 files (invoice + payout report + sales report) for one settlement period
  note: string; // short description of what gets read, shown above the upload box
}

export function DeliveryApp({ id, role, config }: { id: string; role?: string; config: DeliveryAppConfig }) {
  const { lang } = useLang();
  const plugins = useApi<any[]>(`/clients/${id}/plugins`);
  const cp = plugins.data?.find((p) => p.plugin.slug === config.slug);
  const batches = useApi<any>(cp ? `/clients/${id}/plugins/${cp.id}/settlement-batches` : null);
  const [busy, setBusy] = useState(false);
  const [stageIdx, setStageIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [drag, setDrag] = useState(false);
  const [granularity, setGranularity] = useState<FilterGranularity>("all");
  const [bucket, setBucket] = useState(""); // selected bucket key; only meaningful while granularity !== "all"
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [attachTarget, setAttachTarget] = useState<string | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [editBatchId, setEditBatchId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const attachInput = useRef<HTMLInputElement>(null);
  const canUpload = can(role, "plugins");

  if (plugins.loading) return <Loading />;
  if (plugins.error) return <ErrorBox e={plugins.error} />;
  if (!cp) return <Empty>{t("Dieses Plugin ist nicht verbunden")}</Empty>;

  const doUpload = async (list: File[]) => {
    if (list.length === 0) return;
    setBusy(true); setStageIdx(0); setProgress(6);
    // No server-sent progress exists for this single request/response call, so this is a simulated staged
    // progress (timed, capped below 100% until the real response lands) rather than literal "page 3 of 15"
    // tracking - good enough to show the upload is actively working through a possibly-15-page PDF, not stuck.
    const timer = setInterval(() => {
      setStageIdx((i) => Math.min(i + 1, UPLOAD_STAGES.length - 1));
      setProgress((p) => Math.min(p + 16, 92));
    }, 900);
    try {
      const fd = new FormData();
      for (const f of list) fd.append("files", f);
      const r = await fetch(`/api/v1/clients/${id}/plugins/${cp.id}/delivery-upload`, { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.details?.fieldErrors?.files?.[0] ?? j.error ?? "Upload fehlgeschlagen");
      setProgress(100);
      // One PDF can contain several settlement periods (e.g. a monthly collective voucher bundling weekly
      // invoices) - the route returns one entry per period it found, each already deduped/ingested independently.
      const periods: { externalSettlementId: string; totalNetAmount: number; duplicate: boolean }[] = j.periods ?? [];
      if (periods.length <= 1 && j.created > 0) {
        toast.success(j.mismatched > 0 ? t("Hochgeladen – Summe weicht vom Auszahlungsbetrag ab, siehe Ausnahmen") : t("Abrechnung {id} eingelesen: {n}", { id: periods[0]?.externalSettlementId ?? "", n: fmtEur(periods[0]?.totalNetAmount ?? 0) }));
      } else if (j.created > 0) {
        toast.success(t("{n} Abrechnungszeiträume erkannt und eingelesen ({m} Zeitraum/Zeiträume bereits vorhanden)", { n: j.created, m: j.duplicateCount ?? 0 }));
      } else if (j.duplicateCount > 0) {
        toast.error(t("Alle erkannten Zeiträume ({n}) wurden bereits hochgeladen", { n: j.duplicateCount }));
      }
      if (j.mismatched > 0 && periods.length > 1) toast.warning(t("{n} Zeitraum/Zeiträume: Summe weicht vom Auszahlungsbetrag ab, siehe Ausnahmen", { n: j.mismatched }));
      batches.reload();
    } catch (e: any) { toast.error(e.message); }
    clearInterval(timer);
    setBusy(false); setProgress(0); setStageIdx(0);
  };

  const doAttach = async (file: File) => {
    if (!attachTarget) return;
    setAttaching(true);
    try {
      const fd = new FormData(); fd.append("file", file);
      const r = await fetch(`/api/v1/clients/${id}/plugins/${cp.id}/settlement-batches/${attachTarget}/attachments`, { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.details?.fieldErrors?.file?.[0] ?? j.error ?? "Anhängen fehlgeschlagen");
      toast.success(t("Beleg angehängt"));
      batches.reload();
    } catch (e: any) { toast.error(e.message); }
    setAttaching(false); setAttachTarget(null);
  };

  // CSV comes back as a JSON string field (croute always JSON-wraps responses - see delivery-export route) rather
  // than a raw text/csv download, so the browser download is triggered here via a Blob instead of a plain link.
  const exportCsv = async (all: boolean) => {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (all) params.set("all", "1");
      if (granularity !== "all" && effectiveBucket) { const { from, to } = bucketDateRange(effectiveBucket, granularity as Granularity); params.set("from", from); params.set("to", to); }
      const qs = params.toString();
      const r = await fetch(`/api/v1/clients/${id}/plugins/${cp.id}/delivery-export${qs ? `?${qs}` : ""}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Export fehlgeschlagen");
      const blob = new Blob([j.csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = j.filename; a.click(); URL.revokeObjectURL(url);
    } catch (e: any) { toast.error(e.message); }
    setExporting(false);
  };

  const items: any[] = batches.data?.items ?? [];

  // Monthly/quarterly/yearly period filter: buckets are derived from every batch's own period, classified by its
  // periodStart's month (a week that starts 27 July and ends 3 August belongs to July; the next week, starting
  // 4 August, is unambiguously August) - newest first. Selecting a bucket filters BOTH the wallet KPI tiles and
  // the table below to only that period, "rest won't be counted" - and the same bucket's date range is what CSV
  // export sends along (see exportCsv).
  const monthsPresent = Array.from(new Set(items.map((b: any) => String(b.periodStart).slice(0, 7))));
  const bucketOptions: [string, string][] = granularity === "all" ? [] :
    Array.from(new Set(monthsPresent.map((m) => periodKey(m, granularity as Granularity)))).sort().reverse().map((key) => [key, bucketLabel(key, granularity as Granularity, lang)]);
  const effectiveBucket = granularity === "all" ? "" : (bucketOptions.some(([k]) => k === bucket) ? bucket : (bucketOptions[0]?.[0] ?? ""));
  const filteredItems = granularity === "all" || !effectiveBucket ? items : items.filter((b: any) => periodKey(String(b.periodStart).slice(0, 7), granularity as Granularity) === effectiveBucket);

  // Column visibility: a category this business never actually uses (e.g. a restaurant with no shipping income)
  // stays hidden rather than cluttering the table with an all-dash column — based on the FULL history (`items`,
  // not the period-filtered view) so switching months doesn't make columns pop in and out. The AI extraction
  // itself is completely unaffected: it still names whichever categories a given document actually states: the
  // moment any batch (old or new) reports a nonzero amount for a hidden category, that column reappears on its own.
  const visibleCoreRows = CORE_ROWS.filter((k) => items.some((b: any) => Math.abs(Number(b.categoryBreakdown?.[k] ?? 0)) > 0.004));

  // Wallet math: ingestBatches already guarantees Σ(every category incl. tip) == totalNetAmount for every batch
  // (the sum-vs-payout integrity check), so splitting each non-adjustment category's positive part into "income"
  // and its negative part into "expenses" (rather than assuming e.g. "refund" is always a deduction) keeps
  // income − expenses + adjustments + tip == net always exactly true. Adjustments get their own tile rather than
  // being folded into income or expenses, since they're neither ordinary revenue nor an ordinary fee.
  const totals = filteredItems.reduce((acc: Record<string, number>, b: any) => {
    const cb = b.categoryBreakdown ?? {};
    for (const k of Object.keys(CAT_LABEL)) acc[k] = Math.round(((acc[k] ?? 0) + (cb[k] ?? 0)) * 100) / 100;
    acc.net = Math.round((acc.net + Number(b.totalNetAmount)) * 100) / 100;
    return acc;
  }, { net: 0 });
  const income = Math.round(NON_ADJUSTMENT_ROWS.reduce((s, k) => s + Math.max(totals[k] ?? 0, 0), 0) * 100) / 100;
  const expenses = Math.round(NON_ADJUSTMENT_ROWS.reduce((s, k) => s + Math.abs(Math.min(totals[k] ?? 0, 0)), 0) * 100) / 100;
  const adjustments = totals.adjustment ?? 0;

  // Pagination: default 20/page, 50 the most ever shown at once; clamp silently if the filter just shrank the list.
  const pageCount = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const effectivePage = Math.min(page, pageCount);
  const pagedItems = filteredItems.slice((effectivePage - 1) * pageSize, effectivePage * pageSize);

  // Trend chart data: one point per settlement period, oldest first (a time series reads left-to-right), built
  // from the same filteredItems the KPI tiles and table use - so switching the period filter also scopes the
  // chart. Income/expenses split the same way the KPI totals do (positive vs negative part of each non-adjustment
  // category); expenses are already negative in categoryBreakdown, so they plot below the zero line as-is.
  const trendPoints: WalletTrendPoint[] = [...filteredItems]
    .sort((a: any, b: any) => String(a.periodStart).localeCompare(String(b.periodStart)))
    .map((b: any) => {
      const cb = b.categoryBreakdown ?? {};
      const inc = Math.round(NON_ADJUSTMENT_ROWS.reduce((s, k) => s + Math.max(Number(cb[k] ?? 0), 0), 0) * 100) / 100;
      const exp = Math.round(NON_ADJUSTMENT_ROWS.reduce((s, k) => s + Math.min(Number(cb[k] ?? 0), 0), 0) * 100) / 100;
      return { date: String(b.periodStart), income: inc, expenses: exp, adjustments: Number(cb.adjustment ?? 0), tip: Number(cb.tip ?? 0) };
    });

  return <div className="space-y-4">
    <input ref={attachInput} type="file" hidden accept=".pdf,application/pdf,image/jpeg,image/png" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) doAttach(f); }} />

    {trendPoints.length >= 2 && <Card title={t("Verlauf über Zeit")}><WalletTrendChart points={trendPoints} /></Card>}

    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Metric label={t("Einnahmen gesamt")} value={fmtEur(income)} />
      <Metric label={t("Ausgaben gesamt (Gebühren)")} value={fmtEur(expenses)} />
      <Metric label={t("Anpassungen gesamt")} value={fmtEur(adjustments)} />
      <Metric label={t("Trinkgelder (durchlaufend)")} value={fmtEur(totals.tip ?? 0)} />
      <Metric label={t("An Bankkonto übertragen (netto)")} value={fmtEur(totals.net)} />
    </div>

    {canUpload && <Card title={t("Abrechnung hochladen")}>
      <p className="mb-3 text-sm text-muted-foreground">{t(config.note)}</p>
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const dropped = Array.from(e.dataTransfer.files); doUpload(config.multipleFiles ? dropped.slice(0, 3) : dropped.slice(0, 1)); }}
        className={cn("flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 text-center", drag && "border-primary bg-accent")}
      >
        {busy ? <div className="w-full max-w-xs space-y-2">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-all duration-500" style={{ width: `${progress}%` }} /></div>
          <div className="text-xs text-muted-foreground">{t(UPLOAD_STAGES[stageIdx])} · {progress}%</div>
        </div> : <>
          <UploadCloud className="size-8 text-muted-foreground" />
          <div className="text-sm">{t("PDF hierher ziehen oder auswählen")}</div>
          <div className="text-xs text-muted-foreground">{config.multipleFiles ? t("Bis zu 3 PDFs eines Zeitraums (z. B. Rechnung, Auszahlungsbericht, Verkaufsbericht)") : t("Eine PDF-Datei pro Abrechnungszeitraum")}</div>
        </>}
        <input ref={input} type="file" hidden accept=".pdf,application/pdf" multiple={config.multipleFiles} onChange={(e) => { const list = Array.from(e.target.files ?? []); doUpload(config.multipleFiles ? list.slice(0, 3) : list.slice(0, 1)); e.target.value = ""; }} />
        <Btn onClick={() => input.current?.click()} disabled={busy}>{t("Datei(en) auswählen")}</Btn>
      </div>
    </Card>}

    <Card title={t("Abrechnungen je Zeitraum")}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select value={granularity} onChange={(v) => { setGranularity((v || "all") as FilterGranularity); setBucket(""); setPage(1); }} placeholder={t("Zeitraum")}
          options={[["all", t("Alle")], ["month", t("Monatlich")], ["quarter", t("Quartalsweise")], ["year", t("Jährlich")]]} />
        {granularity !== "all" && <Select value={effectiveBucket} onChange={(v) => { setBucket(v); setPage(1); }} placeholder={t("Zeitraum")} options={bucketOptions} />}
      </div>
      {batches.loading ? <Loading /> : batches.error ? <ErrorBox e={batches.error} /> : items.length === 0 ? <Empty>{t("Noch keine Abrechnung hochgeladen")}</Empty> : filteredItems.length === 0 ? <Empty>{t("Keine Ergebnisse")}</Empty> : <>
        <Table head={[t("Zeitraum"), ...visibleCoreRows.map((k) => t(CAT_LABEL[k])), t("Trinkgeld"), t("Netto an Bank"), t("Status"), t("Beleg")]}>
          {pagedItems.map((b: any) => { const cb = b.categoryBreakdown ?? {}; const atts: { id: string; fileName: string }[] = b.attachments ?? []; return <TableRow key={b.id}>
            <Td className="font-mono text-xs">{b.periodEnd ? `${fmtDate(b.periodStart)} – ${fmtDate(b.periodEnd)}` : fmtDate(b.periodStart)}</Td>
            {visibleCoreRows.map((k) => <Td key={k} className="tabular-nums">{cb[k] != null ? fmtEur(cb[k]) : "–"}</Td>)}
            <Td className="tabular-nums">{cb.tip != null ? fmtEur(cb.tip) : "–"}</Td>
            <Td className="tabular-nums font-medium">{fmtEur(Number(b.totalNetAmount))}</Td>
            <Td><div className="flex items-center gap-1">
              <Chip t={(BATCH_STATUS_TONE as any)[b.status] ?? "slate"}>{b.status === "open" ? t("Offen") : b.status === "reconciled" ? t("An Bank abgeglichen") : t("Betragsabweichung")}</Chip>
              {canUpload && <button type="button" onClick={() => setEditBatchId(b.id)} title={t("Abrechnung bearbeiten")} className="text-muted-foreground hover:text-foreground"><Pencil className="size-3.5" /></button>}
            </div></Td>
            <Td>
              <div className="flex items-center gap-1">
                {atts.map((a, i) => (
                  <a key={a.id} href={`/api/v1/clients/${id}/plugins/${cp.id}/settlement-batches/${b.id}/attachments/${a.id}`} target="_blank" rel="noopener noreferrer" title={a.fileName}
                    className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
                    <Paperclip className="size-3" />{atts.length > 1 ? i + 1 : ""}
                  </a>
                ))}
                {atts.length === 0 && (canUpload ? (
                  <button type="button" onClick={() => { setAttachTarget(b.id); attachInput.current?.click(); }} disabled={attaching}
                    title={t("Beleg nachträglich anhängen")}
                    className="inline-flex items-center gap-0.5 rounded border border-dashed px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
                    <Plus className="size-3" />{t("Anhängen")}
                  </button>
                ) : <span className="text-xs text-muted-foreground">–</span>)}
              </div>
            </Td>
          </TableRow>; })}
        </Table>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{t("{n} Einträge", { n: filteredItems.length })}</p>
          <div className="flex items-center gap-2">
            <Select value={String(pageSize)} onChange={(v) => { setPageSize(Number(v) || PAGE_SIZES[0]); setPage(1); }} placeholder={t("Anzeigen")} options={PAGE_SIZES.map((n) => [String(n), String(n)])} />
            <Btn onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={effectivePage <= 1}>{t("Zurück")}</Btn>
            <span className="text-xs text-muted-foreground">{t("Seite {p} von {n}", { p: effectivePage, n: pageCount })}</span>
            <Btn onClick={() => setPage((p) => Math.min(pageCount, p + 1))} disabled={effectivePage >= pageCount}>{t("Weiter")}</Btn>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{t("Jede Zeile ist das {label}-Wallet dieses Zeitraums: Einnahmen minus Ausgaben = Betrag, der auf das Bankkonto übertragen wurde. Trinkgeld steht separat, da es treuhänderisch für das Personal vereinnahmt wird.", { label: config.label })}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Link href={`/clients/${id}/income?plugin=${cp.id}`} className="text-sm text-primary underline-offset-4 hover:underline">{t("Alle Abrechnungen prüfen & mit Bankkonto abgleichen →")}</Link>
          <Btn onClick={() => exportCsv(false)} disabled={exporting}><Download className="size-4" />{t("CSV exportieren (offen)")}</Btn>
          <Btn onClick={() => exportCsv(true)} disabled={exporting}>{t("CSV exportieren (alle)")}</Btn>
        </div>
      </>}
    </Card>
    {editBatchId && <EditBatchModal clientId={id} pluginId={cp.id} batchId={editBatchId} onClose={() => setEditBatchId(null)} onSaved={() => batches.reload()} />}
  </div>;
}
