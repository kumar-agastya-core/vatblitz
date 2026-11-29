"use client";
import { t } from "@/lib/i18n";
import Link from "next/link";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { Btn, Chip, Empty, ErrorBox, Field, Loading, Metric, PageHeader, Table, Td, Card, inputCls, statusTone, TableRow } from "@/components/app-ui";
import { fmtDate } from "@/lib/format";

export default function Compliance() {
  const { data, loading, error, reload } = useApi<any>("/compliance"); const me = useApi<any>("/me"); const log = useApi<any>("/activity-log?action=export.generated&pageSize=20"); const firm = useApi<any>("/firm");
  const [only, setOnly] = useState(false); const [thr, setThr] = useState<number | null>(null); const [msg, setMsg] = useState("");
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  const rows = data.items.filter((r: any) => !only || r.openPeriodStatus === "overdue"); const canExport = ["admin", "reviewer"].includes(me.data?.role);
  return <>
    <PageHeader title={t("Compliance")} />
    <div className="mb-4 grid gap-3 md:grid-cols-3"><Metric label={t("Mandanten mit aktueller Festschreibung")} value={data.summary.fullyLocked} />
      <button className="text-left" onClick={() => setOnly(!only)}><Metric label={t("Überfälliger Periodenabschluss")} value={data.summary.overdue} red={data.summary.overdue > 0} /></button><Metric label={t("Offene GoBD-Exporte")} value={data.summary.openExports} /></div>
    {msg && <div className="mb-2 rounded bg-success/10 p-2 text-sm">{msg}</div>}
    {rows.length === 0 ? <Empty>{t("Keine Mandanten im Filter")}</Empty> : <Table head={[t("Mandant"), t("Letzte Festschreibung"), t("Offene Periode"), t("USt-Meldungen aktuell"), t("Offene Ausnahmen"), t("GoBD-Export")]}>{rows.map((r: any) => <TableRow key={r.client.id}>
      <Td><Link className="text-primary underline-offset-4 hover:underline" href={`/clients/${r.client.id}/vat?tab=lock`}>{r.client.name}</Link></Td><Td>{r.lastLockedPeriod ? `${String(r.lastLockedPeriod.month).padStart(2, "0")}/${r.lastLockedPeriod.year}` : "–"}</Td>
      <Td><Chip t={statusTone(r.openPeriodStatus)}>{r.openPeriodStatus === "overdue" ? t("Überfällig") : t("Im Plan")}</Chip></Td><Td><Chip t={r.vatUpToDate ? "green" : "red"}>{r.vatUpToDate ? t("Ja") : t("Nein")}</Chip></Td>
      <Td><Link className="text-primary underline-offset-4 hover:underline" href={`/clients/${r.client.id}/exceptions`}>{r.exceptionCount}</Link></Td>
      <Td><Btn disabled={!canExport} title={canExport ? "" : t("Nur Admin/Prüfer")} onClick={async () => { const y = new Date().getFullYear(); await api(`/compliance/${r.client.id}/export`, { method: "POST", body: { dateRange: { from: `${y}-01-01`, to: `${y}-12-31` } } }); setMsg(t("Export für {name} gestartet", { name: r.client.name })); reload(); log.reload(); }}>{t("Export")}</Btn></Td></TableRow>)}</Table>}
    <h2 className="mb-2 mt-6 font-medium">{t("Export-Anfragen")}</h2>
    {log.data?.items?.length ? <Table head={[t("Angefordert von"), t("Mandant"), t("Zeitraum"), t("Zeit")]}>{log.data.items.map((e: any) => <TableRow key={e.id}><Td>{e.userName}</Td><Td>{e.targetName ?? "–"}</Td><Td>{e.afterValue ? `${fmtDate(e.afterValue.from)} – ${fmtDate(e.afterValue.to)}` : "–"}</Td><Td>{fmtDate(e.createdAt)}</Td></TableRow>)}</Table> : <Empty>{t("Keine Export-Anfragen")}</Empty>}
    {me.data?.role === "admin" && <div className="mt-6 max-w-sm"><Card title={t("Alarm-Schwelle")}><Field label={t("Tage nach Monatsende bis „überfällig“")}><input type="number" className={inputCls} value={thr ?? data.periodOverdueThresholdDays} onChange={(e) => setThr(+e.target.value)} /></Field><Btn v="primary" onClick={async () => { await api("/firm", { method: "PATCH", body: { periodOverdueThresholdDays: thr } }); reload(); }}>{t("Speichern")}</Btn></Card></div>}
  </>;
}
