// OSS review tab for the "USt & Compliance" page — added as a sibling to Vat/Ustva/Locks/Gobd, same conventions.
// This is the "clearly see everything, then generate the document when I need it" review surface: VAT registrations
// on file (declared + Amazon-inventory-detected, shown distinctly), every classified line with its reason, and a
// generate action that's disabled until nothing is left unclassified.
import { useState } from "react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { can } from "@/lib/can";
import { fmtDate, fmtEur } from "@/lib/format";
import { Btn, Chip, Empty, ErrorBox, Field, Loading, Select, Table, Td, TableRow } from "@/components/app-ui";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { explainOssNote } from "@/lib/plugins";
import { TriangleAlert } from "lucide-react";
import { TrendArea } from "@/components/charts";

const VAT_COUNTRIES = ["DE", "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
const REG_TYPE: Record<string, string> = { domestic: "Inland (Sitzland)", oss_union: "OSS (Union-Verfahren)", oss_import: "IOSS (Import)", local_fba: "Lokal (FBA-Lager)" };
const OSS_CLASS: Record<string, string> = { domestic: "Inland", oss_reportable: "OSS-pflichtig", local_registration_required: "Lokale Meldung nötig", marketplace_collected: "Marktplatz hat USt. abgeführt", b2b_excluded: "B2B (ausgeschlossen)", unclassified: "Nicht klassifiziert" };
const CLASS_TONE: Record<string, string> = { domestic: "slate", oss_reportable: "green", local_registration_required: "blue", marketplace_collected: "slate", b2b_excluded: "slate", unclassified: "amber" };

function noteText(code: string | null) {
  const x = explainOssNote(code ?? undefined);
  return x ? t(x.template, x.params) : "";
}

export function Oss({ id, role }: { id: string; role?: string }) {
  const regs = useApi<any[]>(`/clients/${id}/vat-registrations`);
  const summary = useApi<any>(`/clients/${id}/oss/summary`);
  const reports = useApi<any[]>(`/clients/${id}/oss/reports`);
  const analytics = useApi<any>(`/clients/${id}/oss/analytics`);
  const [form, setForm] = useState({ country: "DE", type: "oss_union", vatNumber: "", effectiveFrom: "", effectiveTo: "" });
  const [genPeriod, setGenPeriod] = useState({ year: String(new Date().getFullYear()), quarter: String(Math.ceil((new Date().getMonth() + 1) / 3)) });
  const edit = can(role, "vat");

  const addReg = async () => {
    try { await api(`/clients/${id}/vat-registrations`, { method: "POST", body: { ...form, vatNumber: form.vatNumber || undefined, effectiveTo: form.effectiveTo || null } }); toast.success(t("Gespeichert")); setForm({ ...form, vatNumber: "", effectiveFrom: "", effectiveTo: "" }); regs.reload(); summary.reload(); }
    catch (e: any) { toast.error(e.message); }
  };
  const generate = async () => {
    try { await api(`/clients/${id}/oss/generate`, { method: "POST", body: { year: Number(genPeriod.year), quarter: Number(genPeriod.quarter) } }); toast.success(t("OSS-Bericht erstellt")); reports.reload(); }
    catch (e: any) { toast.error(e.message); }
  };

  if (regs.loading || summary.loading) return <Loading />;
  if (regs.error) return <ErrorBox e={regs.error} />;
  if (summary.error) return <ErrorBox e={summary.error} />;

  return <>
    <h3 className="mb-2 font-medium">{t("USt-Registrierungen")}</h3>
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

    <h3 className="mb-2 mt-8 font-medium">{t("Umsatz- & USt-Übersicht")}</h3>
    {analytics.loading ? <Loading /> : analytics.error ? <ErrorBox e={analytics.error} /> : <>
      {analytics.data!.monthly.length > 0 && <TrendArea className="mb-4 h-56 w-full" data={analytics.data!.monthly} xKey="month" yKey="net" label={t("Netto pro Monat")} />}
      {analytics.data!.monthly.length === 0 ? <Empty>{t("Noch keine Daten vorhanden")}</Empty> : <Table head={[t("Monat"), t("Umsatzerlöse"), t("Erstattungen"), t("Marktplatzgebühren"), t("Versandeinnahmen"), t("Sonstiges"), t("Netto gesamt")]}>
        {analytics.data!.monthly.map((m: any) => <TableRow key={m.month}>
          <Td className="font-mono">{m.month}</Td><Td className="tabular-nums">{fmtEur(m.grossSales)}</Td><Td className="tabular-nums">{fmtEur(m.refunds)}</Td>
          <Td className="tabular-nums">{fmtEur(m.marketplaceFees)}</Td><Td className="tabular-nums">{fmtEur(m.shippingIncome)}</Td><Td className="tabular-nums">{fmtEur(m.adjustments)}</Td>
          <Td className="tabular-nums font-medium">{fmtEur(m.net)}</Td>
        </TableRow>)}
      </Table>}

      <h4 className="mb-2 mt-6 text-sm font-medium">{t("Umsatz nach Land / Satz / Klassifizierung")}</h4>
      {(!analytics.data!.byCountry || analytics.data!.byCountry.length === 0) ? <Empty>{t("Noch keine Daten vorhanden")}</Empty> : <Table head={[t("Land"), t("USt.-Satz"), t("Klassifizierung"), t("Netto"), t("USt."), t("Zeilen")]}>
        {analytics.data!.byCountry.map((row: any, i: number) => <TableRow key={i}>
          <Td className="font-mono">{row.country}</Td><Td>{row.vatRate != null ? `${row.vatRate} %` : "–"}</Td>
          <Td><Chip t={CLASS_TONE[row.classification ?? "unclassified"] ?? "slate"}>{OSS_CLASS[row.classification ?? "unclassified"] ?? row.classification}</Chip></Td>
          <Td className="tabular-nums">{fmtEur(row.net)}</Td><Td className="tabular-nums">{fmtEur(row.vat)}</Td><Td className="tabular-nums">{row.count}</Td>
        </TableRow>)}
      </Table>}

      <h4 className="mb-2 mt-6 text-sm font-medium">{t("OSS-Matrix – Quartal × Land × Satz (laufende Vorschau)")}</h4>
      {(!analytics.data!.ossMatrix || analytics.data!.ossMatrix.length === 0) ? <Empty>{t("Noch keine OSS-pflichtigen Umsätze erkannt")}</Empty> : <Table head={[t("Quartal"), t("Land"), t("USt.-Satz"), t("Netto"), t("USt."), t("Zeilen")]}>
        {analytics.data!.ossMatrix.map((row: any, i: number) => <TableRow key={i}>
          <Td className="font-mono">{row.quarter}</Td><Td className="font-mono">{row.country}</Td><Td>{row.vatRate != null ? `${row.vatRate} %` : "–"}</Td>
          <Td className="tabular-nums">{fmtEur(row.net)}</Td><Td className="tabular-nums">{fmtEur(row.vat)}</Td><Td className="tabular-nums">{row.count}</Td>
        </TableRow>)}
      </Table>}
    </>}

    <h3 className="mb-2 mt-8 font-medium">{t("Klassifizierung")}</h3>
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

    <h3 className="mb-2 mt-8 font-medium">{t("OSS-Bericht erstellen")}</h3>
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <Field label={t("Jahr")}><Input className="w-24" type="number" value={genPeriod.year} onChange={(e) => setGenPeriod({ ...genPeriod, year: e.target.value })} /></Field>
      <Field label={t("Quartal")}><Select value={genPeriod.quarter} onChange={(v) => setGenPeriod({ ...genPeriod, quarter: v || "1" })} placeholder={t("Quartal")} options={[["1", "Q1"], ["2", "Q2"], ["3", "Q3"], ["4", "Q4"]]} /></Field>
      <div className="mb-4"><Btn v="primary" disabled={!edit || !summary.data!.readyToGenerate} title={!summary.data!.readyToGenerate ? t("Erst alle offenen Klassifizierungen lösen, bevor der OSS-Bericht erstellt wird") : ""} onClick={generate}>{t("Bericht erstellen")}</Btn></div>
    </div>

    {reports.data?.length ? <Table head={[t("Zeitraum"), t("Status"), t("Erstellt am"), t("Länder")]}>
      {reports.data.map((r: any) => <TableRow key={r.id}><Td>{fmtDate(r.periodStart)} – {fmtDate(r.periodEnd)}</Td><Td><Chip t={r.status === "final" ? "green" : "amber"}>{r.status === "final" ? t("Final") : t("Entwurf")}</Chip></Td><Td>{r.generatedAt ? fmtDate(r.generatedAt) : "–"}</Td>
        <Td className="max-w-md whitespace-normal text-xs">{r.lines.map((l: any) => `${l.countryOfConsumption} ${l.vatRate}% ${fmtEur(l.vatAmount)}`).join(" · ")}</Td></TableRow>)}
    </Table> : <Empty>{t("Noch kein OSS-Bericht erstellt")}</Empty>}
  </>;
}
