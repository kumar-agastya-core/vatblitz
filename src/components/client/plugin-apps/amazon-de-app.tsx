// Amazon Deutschland — the dedicated "app" page for the amazon-finances-de plugin. Everything an Amazon DE seller's
// bookkeeper needs lives here in one place: lifetime revenue/expense KPIs, a monthly/quarterly/annual revenue trend,
// sales-by-country-and-rate, a precomputed per-year OSS quarterly summary, the live OSS matrix preview, VAT
// registrations on file, the per-line classification table, and OSS report generation — instead of being split
// across the VAT & compliance tab's sub-tabs. Every section is wrapped in the same Card component the rest of the
// app uses (Dashboard, etc.) rather than bare headings, so this reads as one consistent app, not a stack of
// one-off blocks.
"use client";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { can } from "@/lib/can";
import { fmtDate, fmtEur } from "@/lib/format";
import { Btn, Card, Chip, Empty, ErrorBox, Field, Loading, Metric, Select, Table, Td, TableRow } from "@/components/app-ui";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { TrendMultiLine } from "@/components/charts";
import { explainOssNote } from "@/lib/plugins";
import { rollupMonthly, type Granularity } from "@/lib/period-rollup";
import { TriangleAlert } from "lucide-react";

const VAT_COUNTRIES = ["DE", "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
const REG_TYPE: Record<string, string> = { domestic: "Inland (Sitzland)", oss_union: "OSS (Union-Verfahren)", oss_import: "IOSS (Import)", local_fba: "Lokal (FBA-Lager)" };
const OSS_CLASS: Record<string, string> = { domestic: "Inland", oss_reportable: "OSS-pflichtig", local_registration_required: "Lokale Meldung nötig", marketplace_collected: "Marktplatz hat USt. abgeführt", b2b_excluded: "B2B (ausgeschlossen)", unclassified: "Nicht klassifiziert" };
const CLASS_TONE: Record<string, string> = { domestic: "slate", oss_reportable: "green", local_registration_required: "blue", marketplace_collected: "slate", b2b_excluded: "slate", unclassified: "amber" };

function noteText(code: string | null) {
  const x = explainOssNote(code ?? undefined);
  return x ? t(x.template, x.params) : "";
}

/** Precomputed Q1-Q4 totals per year from the live ossMatrix (quarter×country×rate rows) — a straight sum, not an
 *  estimate, grouped purely by the quarter already on each row. Distinct from the matrix itself: this answers "what
 *  was total OSS net/VAT in Q2 2026" in one glance instead of reading it off a country-by-country breakdown. */
function quarterlyOssSummary(ossMatrix: { quarter: string; net: number; vat: number; count: number }[]) {
  const byYear = new Map<string, Record<string, { net: number; vat: number; count: number }>>();
  for (const row of ossMatrix) {
    const [year, q] = row.quarter.split("-");
    const quarters = byYear.get(year) ?? {};
    const cur = quarters[q] ?? { net: 0, vat: 0, count: 0 };
    cur.net = Math.round((cur.net + row.net) * 100) / 100;
    cur.vat = Math.round((cur.vat + row.vat) * 100) / 100;
    cur.count += row.count;
    quarters[q] = cur;
    byYear.set(year, quarters);
  }
  return byYear;
}

export function AmazonDeApp({ id, role }: { id: string; role?: string }) {
  const regs = useApi<any[]>(`/clients/${id}/vat-registrations`);
  const summary = useApi<any>(`/clients/${id}/oss/summary`);
  const reports = useApi<any[]>(`/clients/${id}/oss/reports`);
  const analytics = useApi<any>(`/clients/${id}/oss/analytics`);
  const [granularity, setGranularity] = useState<Granularity>("month");
  const [ossYear, setOssYear] = useState<string | null>(null);
  const [form, setForm] = useState({ country: "DE", type: "oss_union", vatNumber: "", effectiveFrom: "", effectiveTo: "" });
  const [genPeriod, setGenPeriod] = useState({ year: String(new Date().getFullYear()), quarter: String(Math.ceil((new Date().getMonth() + 1) / 3)) });
  const edit = can(role, "vat");

  const GRANULARITY_OPTIONS: [Granularity, string][] = [["month", t("Monatlich")], ["quarter", t("Quartalsweise")], ["year", t("Jährlich")]];
  // Revenue plus every expense/deduction category, overlaid on one chart so their shapes are comparable over time
  // (not just readable one row at a time in the table below). Net is drawn too, as the bottom line that nets them
  // all out. Monochrome by design (see charts.tsx) — opacity, width and dash pattern together carry identity.
  const REVENUE_TREND_SERIES = [
    { key: "grossSales", label: t("Umsatzerlöse"), opacity: 1, width: 2.5 },
    { key: "net", label: t("Netto"), opacity: 0.9, width: 2, dash: "10 4" },
    { key: "refunds", label: t("Erstattungen"), opacity: 0.7, width: 1.5, dash: "6 3" },
    { key: "marketplaceFees", label: t("Marktplatzgebühren"), opacity: 0.55, width: 1.5, dash: "2 2" },
    { key: "shippingIncome", label: t("Versandeinnahmen"), opacity: 0.4, width: 1.5, dash: "8 3 2 3" },
    { key: "adjustments", label: t("Sonstiges"), opacity: 0.3, width: 1.5, dash: "1 3" },
  ];
  const rolled = useMemo(() => analytics.data ? rollupMonthly(analytics.data.monthly, granularity) : [], [analytics.data, granularity]);
  const ossByYear = useMemo(() => analytics.data ? quarterlyOssSummary(analytics.data.ossMatrix ?? []) : new Map(), [analytics.data]);
  const ossYears = useMemo(() => Array.from(ossByYear.keys()).sort().reverse(), [ossByYear]);
  const activeOssYear = ossYear ?? ossYears[0] ?? String(new Date().getFullYear());
  const activeOssQuarters = ossByYear.get(activeOssYear) ?? {};

  const addReg = async () => {
    try { await api(`/clients/${id}/vat-registrations`, { method: "POST", body: { ...form, vatNumber: form.vatNumber || undefined, effectiveTo: form.effectiveTo || null } }); toast.success(t("Gespeichert")); setForm({ ...form, vatNumber: "", effectiveFrom: "", effectiveTo: "" }); regs.reload(); summary.reload(); }
    catch (e: any) { toast.error(e.message); }
  };
  const generate = async () => {
    try { await api(`/clients/${id}/oss/generate`, { method: "POST", body: { year: Number(genPeriod.year), quarter: Number(genPeriod.quarter) } }); toast.success(t("OSS-Bericht erstellt")); reports.reload(); }
    catch (e: any) { toast.error(e.message); }
  };

  if (regs.loading || summary.loading || analytics.loading) return <Loading />;
  if (regs.error) return <ErrorBox e={regs.error} />;
  if (summary.error) return <ErrorBox e={summary.error} />;
  if (analytics.error) return <ErrorBox e={analytics.error} />;
  const kpis = analytics.data!.kpis;

  return <div className="space-y-4">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Metric label={t("Umsatz gesamt (bis heute)")} value={fmtEur(kpis.totalRevenue)} />
      <Metric label={t("Gebühren gesamt")} value={fmtEur(kpis.totalExpenses)} />
      <Metric label={t("Erstattungen gesamt")} value={fmtEur(kpis.totalRefunds)} />
      <Metric label={t("Netto gesamt")} value={fmtEur(kpis.net)} />
    </div>

    <Card title={t("Umsatzentwicklung")} className="relative">
      <div className="absolute right-4 top-4"><Select value={granularity} onChange={(v) => setGranularity((v as Granularity) || "month")} placeholder={t("Zeitraum")} options={GRANULARITY_OPTIONS} /></div>
      {rolled.length === 0 ? <Empty>{t("Noch keine Daten vorhanden")}</Empty> : <>
        <TrendMultiLine className="mb-4 h-64 w-full" data={rolled} xKey="period" series={REVENUE_TREND_SERIES} xTickFormatter={(v) => v} />
        <Table head={[t("Zeitraum"), t("Umsatzerlöse"), t("Erstattungen"), t("Marktplatzgebühren"), t("Versandeinnahmen"), t("Sonstiges"), t("Netto")]}>
          {rolled.map((m: any) => <TableRow key={m.period}>
            <Td className="font-mono">{m.period}</Td><Td className="tabular-nums">{fmtEur(m.grossSales)}</Td><Td className="tabular-nums">{fmtEur(m.refunds)}</Td>
            <Td className="tabular-nums">{fmtEur(m.marketplaceFees)}</Td><Td className="tabular-nums">{fmtEur(m.shippingIncome)}</Td><Td className="tabular-nums">{fmtEur(m.adjustments)}</Td>
            <Td className="tabular-nums font-medium">{fmtEur(m.net)}</Td>
          </TableRow>)}
        </Table>
      </>}
    </Card>

    <Card title={t("Umsatz nach Land / Satz / Klassifizierung")}>
      {(!analytics.data!.byCountry || analytics.data!.byCountry.length === 0) ? <Empty>{t("Noch keine Daten vorhanden")}</Empty> : <Table head={[t("Land"), t("USt.-Satz"), t("Klassifizierung"), t("Netto"), t("USt."), t("Zeilen")]}>
        {analytics.data!.byCountry.map((row: any, i: number) => <TableRow key={i}>
          <Td className="font-mono">{row.country}</Td><Td>{row.vatRate != null ? `${row.vatRate} %` : "–"}</Td>
          <Td><Chip t={CLASS_TONE[row.classification ?? "unclassified"] ?? "slate"}>{OSS_CLASS[row.classification ?? "unclassified"] ?? row.classification}</Chip></Td>
          <Td className="tabular-nums">{fmtEur(row.net)}</Td><Td className="tabular-nums">{fmtEur(row.vat)}</Td><Td className="tabular-nums">{row.count}</Td>
        </TableRow>)}
      </Table>}
    </Card>

    <Card title={t("OSS-Quartalsübersicht")} className="relative">
      {ossYears.length > 1 && <div className="absolute right-4 top-4"><Select value={activeOssYear} onChange={(v) => setOssYear(v || null)} placeholder={t("Jahr")} options={ossYears.map((y) => [y, y])} /></div>}
      {ossYears.length === 0 ? <Empty>{t("Noch keine OSS-pflichtigen Umsätze erkannt")}</Empty> : <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {["Q1", "Q2", "Q3", "Q4"].map((q) => {
          const v = activeOssQuarters[q];
          return <div key={q} className="rounded-lg border p-4">
            <div className="text-sm text-muted-foreground">{t("Quartal {q}", { q: `${q} ${activeOssYear}` })}</div>
            {v ? <><div className="mt-1 text-2xl font-semibold tabular-nums">{fmtEur(v.net)}</div><div className="text-xs text-muted-foreground">{t("USt.")}: {fmtEur(v.vat)} · {v.count} {t("Zeilen")}</div></>
              : <div className="mt-1 text-2xl font-semibold tabular-nums text-muted-foreground">–</div>}
          </div>;
        })}
      </div>}
    </Card>

    <Card title={t("OSS-Matrix – Quartal × Land × Satz (laufende Vorschau)")}>
      {(!analytics.data!.ossMatrix || analytics.data!.ossMatrix.length === 0) ? <Empty>{t("Noch keine OSS-pflichtigen Umsätze erkannt")}</Empty> : <Table head={[t("Quartal"), t("Land"), t("USt.-Satz"), t("Netto"), t("USt."), t("Zeilen")]}>
        {analytics.data!.ossMatrix.map((row: any, i: number) => <TableRow key={i}>
          <Td className="font-mono">{row.quarter}</Td><Td className="font-mono">{row.country}</Td><Td>{row.vatRate != null ? `${row.vatRate} %` : "–"}</Td>
          <Td className="tabular-nums">{fmtEur(row.net)}</Td><Td className="tabular-nums">{fmtEur(row.vat)}</Td><Td className="tabular-nums">{row.count}</Td>
        </TableRow>)}
      </Table>}
    </Card>

    <Card title={t("USt-Registrierungen")}>
      {regs.data!.length === 0 ? <Empty>{t("Noch keine Registrierung hinterlegt")}</Empty> : <Table head={[t("Land"), t("Typ"), t("USt-IdNr."), t("Gültig ab"), t("Gültig bis"), t("Quelle")]}>
        {regs.data!.map((r: any) => <TableRow key={r.id}><Td className="font-mono">{r.country}</Td><Td>{REG_TYPE[r.type] ?? r.type}</Td><Td className="font-mono text-xs">{r.vatNumber ?? "–"}</Td><Td>{fmtDate(r.effectiveFrom)}</Td><Td>{r.effectiveTo ? fmtDate(r.effectiveTo) : <Chip t="green">{t("aktuell")}</Chip>}</Td>
          <Td>{r.source === "amazon_inventory_detected" ? <Chip t="amber">{t("von Amazon erkannt")}</Chip> : <Chip t="slate">{t("hinterlegt")}</Chip>}</Td></TableRow>)}
      </Table>}
      <h4 className="mb-2 mt-5 text-sm font-medium">{t("Neue Registrierung hinzufügen")}</h4>{!edit && <p className="mb-2 text-sm text-muted-foreground">{t("Nur Admin kann VAT-Registrierungen ändern")}</p>}
      <div className="grid max-w-3xl gap-x-4 sm:grid-cols-3">
        <Field label={t("Land")}><Select value={form.country} onChange={(v) => setForm({ ...form, country: v || "DE" })} placeholder={t("Land")} options={VAT_COUNTRIES.map((c) => [c, c])} /></Field>
        <Field label={t("Typ")}><Select value={form.type} onChange={(v) => setForm({ ...form, type: v || "oss_union" })} placeholder={t("Typ")} options={Object.entries(REG_TYPE)} /></Field>
        <Field label={t("USt-IdNr. (optional)")}><Input disabled={!edit} value={form.vatNumber} onChange={(e) => setForm({ ...form, vatNumber: e.target.value })} /></Field>
        <Field label={t("Gültig ab")}><Input type="date" disabled={!edit} value={form.effectiveFrom} onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })} /></Field>
        <Field label={t("Gültig bis (optional)")}><Input type="date" disabled={!edit} value={form.effectiveTo} onChange={(e) => setForm({ ...form, effectiveTo: e.target.value })} /></Field>
      </div>
      <Btn v="primary" disabled={!edit || !form.effectiveFrom} onClick={addReg}>{t("Registrierung speichern")}</Btn>
    </Card>

    <Card title={t("Klassifizierung")}>
      <div className="mb-4 flex flex-wrap gap-2">{Object.entries(summary.data!.byClassification ?? {}).map(([k, v]: any) => <Chip key={k} t={CLASS_TONE[k] ?? "slate"}>{OSS_CLASS[k] ?? k}: {v.count} ({fmtEur(v.netAmount)})</Chip>)}</div>
      {summary.data!.unresolvedCount > 0 ? <Alert className="mb-4"><TriangleAlert className="size-4" /><AlertDescription>{t("{n} Zeile(n) noch nicht klassifiziert", { n: summary.data!.unresolvedCount })}</AlertDescription></Alert>
        : summary.data!.totalLines > 0 ? <Alert className="mb-4"><AlertDescription>{t("Alle Zeilen sind klassifiziert – Bericht kann erstellt werden")}</AlertDescription></Alert> : null}
      <Table head={[t("Zeitraum"), t("Beschreibung"), t("Betrag"), t("Land des Verbrauchs"), t("USt.-Satz"), t("Klassifizierung"), t("Hinweis")]}>
        {(summary.data!.lines ?? []).slice(0, 100).map((l: any) => <TableRow key={l.id}>
          <Td>{fmtDate(l.periodStart)}</Td><Td className="max-w-xs whitespace-normal text-xs">{l.description}</Td><Td className="tabular-nums">{fmtEur(l.amount)}</Td>
          <Td className="font-mono">{l.countryOfConsumption ?? "–"}</Td><Td>{l.vatRate != null ? `${l.vatRate} %` : "–"}</Td>
          <Td><Chip t={CLASS_TONE[l.ossClassification] ?? "slate"}>{OSS_CLASS[l.ossClassification] ?? t("Nicht klassifiziert")}</Chip>{l.classificationConfidence === "manual" && <div className="text-[10px] text-muted-foreground">{t("manuell/Tabelle")}</div>}</Td>
          <Td className="max-w-xs whitespace-normal text-xs text-muted-foreground">{noteText(l.classificationNote)}</Td>
        </TableRow>)}
      </Table>
    </Card>

    <Card title={t("OSS-Bericht erstellen")}>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label={t("Jahr")}><Input className="w-24" type="number" value={genPeriod.year} onChange={(e) => setGenPeriod({ ...genPeriod, year: e.target.value })} /></Field>
        <Field label={t("Quartal")}><Select value={genPeriod.quarter} onChange={(v) => setGenPeriod({ ...genPeriod, quarter: v || "1" })} placeholder={t("Quartal")} options={[["1", "Q1"], ["2", "Q2"], ["3", "Q3"], ["4", "Q4"]]} /></Field>
        <Btn v="primary" disabled={!edit || !summary.data!.readyToGenerate} title={!summary.data!.readyToGenerate ? t("Erst alle offenen Klassifizierungen lösen, bevor der OSS-Bericht erstellt wird") : ""} onClick={generate}>{t("Bericht erstellen")}</Btn>
      </div>
      {reports.data?.length ? <Table head={[t("Zeitraum"), t("Status"), t("Erstellt am"), t("Länder")]}>
        {reports.data.map((r: any) => <TableRow key={r.id}><Td>{fmtDate(r.periodStart)} – {fmtDate(r.periodEnd)}</Td><Td><Chip t={r.status === "final" ? "green" : "amber"}>{r.status === "final" ? t("Final") : t("Entwurf")}</Chip></Td><Td>{r.generatedAt ? fmtDate(r.generatedAt) : "–"}</Td>
          <Td className="max-w-md whitespace-normal text-xs">{r.lines.map((l: any) => `${l.countryOfConsumption} ${l.vatRate}% ${fmtEur(l.vatAmount)}`).join(" · ")}</Td></TableRow>)}
      </Table> : <Empty>{t("Noch kein OSS-Bericht erstellt")}</Empty>}
    </Card>
  </div>;
}
