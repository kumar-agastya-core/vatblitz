"use client";
import { t } from "@/lib/i18n";
import Link from "next/link";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { Btn, Card, Chip, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Table, Td, inputCls, statusTone, TableRow } from "@/components/app-ui";
import { fmtDateTime } from "@/lib/format";
import { L } from "@/lib/labels";

export default function Integrations() {
  const { data, loading, error, reload } = useApi<any>("/integrations"); const me = useApi<any>("/me"); const firm = useApi<any>("/firm");
  const [log, setLog] = useState<any>(null); const [re, setRe] = useState<any>(null); const [cred, setCred] = useState(""); const [msg, setMsg] = useState(""); const [thr, setThr] = useState<number | null>(null);
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  const items = data.items; const bad = items.filter((i: any) => i.status !== "connected" || i.stale).length; const canAct = ["admin", "bookkeeper"].includes(me.data?.role);
  return <>
    <PageHeader title={t("Integrationen")} />
    <div className={`mb-4 rounded-md p-3 text-sm ${bad ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success"}`}>{items.length - bad} {t("von")} {items.length} {t("Verbindungen in Ordnung,")} {bad} {t("benötigen Aufmerksamkeit")}</div>
    {items.length === 0 ? <Empty>{t("Keine Verbindungen")}</Empty> : <Table head={[t("Mandant"), t("Quellsystem"), t("Status"), t("Letzte erfolgreiche Sync"), t("Letzter Fehler"), t("Aktionen")]}>{items.map((i: any) => <TableRow key={i.id}>
      <Td><Link className="text-primary underline-offset-4 hover:underline" href={`/clients/${i.client.id}/integrations`}>{i.client.name}</Link></Td><Td><Chip>{(L.source as any)[i.sourceSystem]}</Chip></Td><Td><Chip t={statusTone(i.status)}>{(L.conn as any)[i.status]}</Chip></Td>
      <Td className={i.stale ? "text-destructive" : ""}>{fmtDateTime(i.lastSyncedAt)}</Td><Td><button className="text-left" onClick={() => setLog(i)}>{i.lastError ?? "–"}</button></Td>
      <Td><div className="flex gap-1">{canAct && <Btn onClick={() => { setRe(i); setMsg(""); setCred(""); }}>{t("Neu anmelden")}</Btn>}{canAct && <Btn onClick={async () => { try { await api(`/integrations/${i.id}/sync`, { method: "POST" }); } catch (e: any) { alert(e.message); } reload(); }}>{t("Sync wiederholen")}</Btn>}<Btn onClick={() => setLog(i)}>{t("Protokoll")}</Btn></div></Td></TableRow>)}</Table>}
    <div className="mt-6 max-w-sm"><Card title={t("Einstellungen")}><Field label={t("Schwelle für veraltete Sync (Stunden)")}><input type="number" min={1} className={inputCls} value={thr ?? firm.data?.staleSyncThresholdHours ?? 48} onChange={(e) => setThr(+e.target.value)} disabled={me.data?.role !== "admin"} /></Field>
      {me.data?.role === "admin" && <Btn v="primary" onClick={async () => { await api("/firm", { method: "PATCH", body: { staleSyncThresholdHours: thr } }); reload(); }}>{t("Speichern")}</Btn>}</Card></div>
    {log && <Modal title={t("Sync-Protokoll – {name}", { name: log.client.name })} onClose={() => setLog(null)}>{log.lastError && <p className="mb-2 text-sm text-destructive">{log.lastError}</p>}
      {(log.syncLog as any[]).length ? <Table head={[t("Zeit"), t("Gelesen"), t("Geschrieben"), t("Fehler")]}>{(log.syncLog as any[]).map((l, k) => <TableRow key={k}><Td>{fmtDateTime(l.at)}</Td><Td>{l.pulled}</Td><Td>{l.pushed}</Td><Td>{l.errors.join(", ") || "–"}</Td></TableRow>)}</Table> : <p className="text-sm text-muted-foreground">{t("Noch keine Syncs")}</p>}</Modal>}
    {re && <Modal title={t("Neu anmelden – {name}", { name: re.client.name })} onClose={() => setRe(null)}><Field label={re.sourceSystem === "lexoffice" ? t("API-Schlüssel") : t("Exportdatei / Pfad")} error={msg}><input className={inputCls} value={cred} onChange={(e) => setCred(e.target.value)} /></Field>
      <Btn v="primary" onClick={async () => { try { await api(`/integrations/${re.id}/reauth`, { method: "POST", body: { credentials: { [re.sourceSystem === "lexoffice" ? "apiKey" : "exportPath"]: cred } } }); setRe(null); } catch (e: any) { setMsg(e.message); } reload(); }}>{t("Anmelden")}</Btn></Modal>}
  </>;
}
