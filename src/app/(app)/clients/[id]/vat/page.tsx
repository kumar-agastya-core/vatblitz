"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, Lock, LockOpen } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { L } from "@/lib/labels";
import { can } from "@/lib/can";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { Btn, Chip, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Select, Table, Td, TableRow, statusTone } from "@/components/app-ui";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { useClient } from "@/components/client/ctx";
import { Oss } from "../oss-tab";

function Inner() {
  const { id, role } = useClient(); const sp = useSearchParams(); const [tab, setTab] = useState(sp.get("tab") ?? "vat");
  return <>
    <PageHeader title={t("USt & Compliance")} sub={t("USt-Setup, Fristen, Periodensperren und GoBD-Export dieses Mandanten")} />
    <Tabs value={tab} onValueChange={setTab}><TabsList className="mb-4 h-auto flex-wrap"><TabsTrigger value="vat">{t("USt-Profil")}</TabsTrigger><TabsTrigger value="oss">{t("OSS-Prüfung")}</TabsTrigger><TabsTrigger value="ustva">{t("UStVA-Fristen")}</TabsTrigger><TabsTrigger value="lock">{t("Periodensperre")}</TabsTrigger><TabsTrigger value="gobd">{t("GoBD-Export")}</TabsTrigger></TabsList>
      <TabsContent value="vat"><Vat id={id} role={role} /></TabsContent><TabsContent value="oss"><Oss id={id} role={role} /></TabsContent><TabsContent value="ustva"><Ustva id={id} role={role} /></TabsContent><TabsContent value="lock"><Locks id={id} role={role} /></TabsContent><TabsContent value="gobd"><Gobd id={id} role={role} /></TabsContent></Tabs>
  </>;
}

function Vat({ id, role }: { id: string; role?: string }) {
  const { data, loading, error, reload } = useApi<any>(`/clients/${id}/vat-profile`); const { reload: reloadClient } = useClient();
  const [f, setF] = useState({ filingFrequency: "monthly", kleinunternehmer: false, effectiveFrom: "", effectiveTo: "", standardRate: "19", reducedRate: "7" }); const [err, setErr] = useState<Record<string, string>>({});
  const save = async () => { try { await api(`/clients/${id}/vat-profile`, { method: "POST", body: { ...f, effectiveTo: f.effectiveTo || null, standardRate: Number(f.standardRate), reducedRate: Number(f.reducedRate) } }); setErr({}); toast.success(t("Gespeichert")); reload(); reloadClient(); } catch (e: any) { const fe = e.body?.details?.fieldErrors ?? e.body?.fieldErrors ?? {}; setErr(Object.fromEntries(Object.entries(fe).map(([k, v]: any) => [k, v[0]]))); if (!Object.keys(fe).length) toast.error(e.message); } };
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  const edit = can(role, "vat");
  return <>
    {data.lexwareDrift && <Alert variant="destructive" className="mb-4"><AlertDescription>{t("Lexware meldet Kleinunternehmer = {lexware}, unser VAT-Profil sagt {ours}. Bitte klären – keine Seite wird automatisch überschrieben.", { lexware: data.lexwareDrift.lexware ? t("ja") : t("nein"), ours: data.lexwareDrift.ours ? t("ja") : t("nein") })}</AlertDescription></Alert>}
    <Table head={[t("Gültig ab"), t("Gültig bis"), t("Voranmeldung"), t("Kleinunternehmer"), t("Regelsatz"), t("Ermäßigt")]}>{data.profiles.map((p: any) => <TableRow key={p.id}><Td>{fmtDate(p.effectiveFrom)}</Td><Td>{p.effectiveTo ? fmtDate(p.effectiveTo) : <Chip t="green">{t("aktuell")}</Chip>}</Td><Td>{(L.vatFreq as any)[p.filingFrequency]}</Td><Td>{p.kleinunternehmer ? t("Ja") : t("Nein")}</Td><Td>{Number(p.standardRate)} %</Td><Td>{Number(p.reducedRate)} %</Td></TableRow>)}</Table>
    <h3 className="mb-2 mt-6 font-medium">{t("Neuen USt-Eintrag hinzufügen")}</h3>{!edit && <p className="mb-2 text-sm text-muted-foreground">{t("Nur Admin kann das USt-Profil ändern")}</p>}
    <div className="grid max-w-2xl gap-x-4 sm:grid-cols-2">
      <Field label={t("Voranmeldungszeitraum")}><Select value={f.filingFrequency} onChange={(v) => setF({ ...f, filingFrequency: v || "monthly" })} placeholder={t("Voranmeldungszeitraum")} options={Object.entries(L.vatFreq)} /></Field>
      <label className="mb-4 flex items-end gap-2 pb-1 text-sm"><input type="checkbox" checked={f.kleinunternehmer} onChange={(e) => setF({ ...f, kleinunternehmer: e.target.checked })} />{t("Kleinunternehmer")}</label>
      <Field label={t("Gültig ab")} error={err.effectiveFrom}><Input type="date" disabled={!edit} value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></Field><Field label={t("Gültig bis (optional)")} error={err.effectiveTo}><Input type="date" disabled={!edit} value={f.effectiveTo} onChange={(e) => setF({ ...f, effectiveTo: e.target.value })} /></Field>
      <Field label={t("Regelsatz %")}><Input type="number" disabled={!edit} value={f.standardRate} onChange={(e) => setF({ ...f, standardRate: e.target.value })} /></Field><Field label={t("Ermäßigter Satz %")}><Input type="number" disabled={!edit} value={f.reducedRate} onChange={(e) => setF({ ...f, reducedRate: e.target.value })} /></Field></div>
    <Btn v="primary" disabled={!edit || !f.effectiveFrom} onClick={save}>{t("Eintrag speichern")}</Btn>
  </>;
}

function Ustva({ id, role }: { id: string; role?: string }) {
  const up = useApi<any>(`/clients/${id}/deadlines?status=upcoming`), od = useApi<any>(`/clients/${id}/deadlines?status=overdue`), dn = useApi<any>(`/clients/${id}/deadlines?status=done`);
  const rows = [...(od.data?.items ?? []), ...(up.data?.items ?? []), ...(dn.data?.items ?? [])].filter((d) => d.type === "ust_voranmeldung").sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const done = async (d: any) => { try { await api(`/clients/${id}/deadlines/${d.id}`, { method: "PATCH", body: { status: "done" } }); up.reload(); od.reload(); dn.reload(); } catch (e: any) { toast.error(e.message); } };
  if (up.loading) return <Loading />;
  return rows.length === 0 ? <Empty>{t("Keine UStVA-Fristen")}</Empty> : <Table head={[t("Fällig"), t("Status"), t("Erledigt von"), ""]}>{rows.map((d) => <TableRow key={d.id}><Td>{fmtDate(d.dueDate)}</Td><Td><Chip t={statusTone(d.status)}>{(L.deadlineStatus as any)[d.status]}</Chip></Td><Td>{d.completedBy ?? "–"}</Td><Td>{d.status !== "done" && <Btn disabled={!can(role, "deadlines")} onClick={() => done(d)}>{t("Erledigt")}</Btn>}</Td></TableRow>)}</Table>;
}

function Locks({ id, role }: { id: string; role?: string }) {
  const { data, loading, error, reload } = useApi<any>(`/clients/${id}/period-locks`); const n = new Date(); const [y, setY] = useState(String(n.getFullYear())); const [m, setM] = useState(String(n.getMonth() === 0 ? 12 : n.getMonth())); const [unlock, setUnlock] = useState<any>(null); const [reason, setReason] = useState(""); const [rErr, setRErr] = useState("");
  const lock = async () => { try { await api(`/clients/${id}/period-locks`, { method: "POST", body: { year: Number(y), month: Number(m) } }); toast.success(t("Periode gesperrt")); reload(); } catch (e: any) { toast.error(e.message); } };
  const doUnlock = async () => { if (!reason.trim()) return setRErr(t("Begründung erforderlich")); try { await api(`/clients/${id}/period-locks/${unlock.id}/unlock`, { method: "POST", body: { reason } }); setUnlock(null); setReason(""); setRErr(""); reload(); } catch (e: any) { setRErr(e.message); } };
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  const blocked = data.blockedBy.length > 0;
  return <>
    {blocked && <Alert variant="destructive" className="mb-4"><AlertDescription>{t("Sperren ist blockiert, solange Ausnahmen mit hoher Schwere offen sind.")} <Link className="underline" href={`/clients/${id}/exceptions`}>{t("Zu den Ausnahmen")}</Link></AlertDescription></Alert>}
    <div className="mb-4 flex flex-wrap items-end gap-3"><Field label={t("Jahr")}><Input className="w-24" type="number" value={y} onChange={(e) => setY(e.target.value)} /></Field><Field label={t("Monat")}><Input className="w-20" type="number" min={1} max={12} value={m} onChange={(e) => setM(e.target.value)} /></Field>
      <div className="mb-4"><Btn v="primary" disabled={blocked || !can(role, "lock")} title={blocked ? data.blockedBy.map((b: any) => trim(b.description)).join("\n") : ""} onClick={lock}><Lock className="size-4" />{t("Periode sperren")}</Btn></div></div>
    {data.items.length === 0 ? <Empty>{t("Noch keine Periode gesperrt")}</Empty> : <Table head={[t("Periode"), t("Gesperrt am"), t("Gesperrt von"), t("Status"), t("Entsperr-Begründung"), ""]}>{data.items.map((l: any) => <TableRow key={l.id}><Td>{String(l.periodMonth).padStart(2, "0")}/{l.periodYear}</Td><Td>{fmtDateTime(l.lockedAt)}</Td><Td>{l.lockedBy ?? "–"}</Td><Td>{l.lockedAt ? <Chip t="green"><Lock className="mr-1 inline size-3" />{t("Gesperrt")}</Chip> : <Chip t="amber"><LockOpen className="mr-1 inline size-3" />{t("Entsperrt")}</Chip>}</Td><Td className="max-w-xs whitespace-normal">{l.unlockReason ?? "–"}</Td>
      <Td>{l.lockedAt && can(role, "unlock") && <Btn onClick={() => setUnlock(l)}>{t("Entsperren")}</Btn>}</Td></TableRow>)}</Table>}
    {unlock && <Modal title={t("Periode entsperren")} onClose={() => setUnlock(null)}><Field label={t("Begründung (wird protokolliert)")} error={rErr}><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field><Btn v="primary" onClick={doUnlock}>{t("Entsperren")}</Btn></Modal>}
  </>;
}
const trim = (s: string) => (s.startsWith("i18n:") ? (() => { try { const j = JSON.parse(s.slice(5)); return t(j.k, j.p); } catch { return s; } })() : s);

function Gobd({ id, role }: { id: string; role?: string }) {
  const { data, loading, error, reload } = useApi<any[]>(`/clients/${id}/compliance/exports`); const y = new Date().getFullYear(); const [open, setOpen] = useState(false); const [r, setR] = useState({ from: `${y}-01-01`, to: `${y}-12-31` });
  const gen = async () => { try { await api(`/clients/${id}/compliance/export`, { method: "POST", body: { dateRange: r } }); setOpen(false); toast.success(t("Export erzeugt")); reload(); } catch (e: any) { toast.error(e.message); } };
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  return <>
    <div className="mb-3 flex justify-end"><Btn v="primary" disabled={!can(role, "export")} onClick={() => setOpen(true)}>{t("Neuen Export erzeugen")}</Btn></div>
    {!data?.length ? <Empty>{t("Noch keine Exporte")}</Empty> : <Table head={[t("Datum"), t("Zeitraum"), t("Angefordert von"), t("Mandant"), t("Status"), ""]}>{data.map((j) => <TableRow key={j.id}><Td>{fmtDateTime(j.createdAt)}</Td><Td>{fmtDate(j.dateFrom)} – {fmtDate(j.dateTo)}</Td><Td>{j.requestedBy}</Td><Td>{j.clientName}</Td><Td><Chip t={j.status === "generating" ? "amber" : "green"}>{j.status}</Chip></Td><Td>{j.status !== "generating" && <a className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline" href={`/api/v1/clients/${id}/compliance/exports/${j.id}/download`}><Download className="size-4" />{t("Download")}</a>}</Td></TableRow>)}</Table>}
    {open && <Modal title={t("GoBD-Export erzeugen")} onClose={() => setOpen(false)}><div className="grid grid-cols-2 gap-3"><Field label={t("Von")}><Input type="date" value={r.from} onChange={(e) => setR({ ...r, from: e.target.value })} /></Field><Field label={t("Bis")}><Input type="date" value={r.to} onChange={(e) => setR({ ...r, to: e.target.value })} /></Field></div><Btn v="primary" onClick={gen}>{t("Erzeugen")}</Btn></Modal>}
  </>;
}
export default function Page() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }
