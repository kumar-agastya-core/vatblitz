"use client";
// Firm side of the owner portal: invite (the only way a portal account exists), enable/disable, and the message thread with the owner.
import { useState } from "react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { can } from "@/lib/can";
import { fmtDateTime } from "@/lib/format";
import { Btn, Card, Chip, ErrorBox, Field, Loading, Table, Td, TableRow } from "@/components/app-ui";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";

const TONE: Record<string, string> = { active: "green", invited: "amber", disabled: "slate" };
const LBL: Record<string, string> = { active: "Aktiv", invited: "Eingeladen", disabled: "Deaktiviert" };

export function PortalAdmin({ id, role }: { id: string; role?: string }) {
  const { data, loading, error, reload } = useApi<any>(`/clients/${id}/portal`); const thread = useApi<any>(`/clients/${id}/portal/messages`);
  const [email, setEmail] = useState(""); const [name, setName] = useState(""); const [link, setLink] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const edit = can(role, "portal");
  const invite = async () => { setBusy(true); try { const r = await api(`/clients/${id}/portal`, { method: "POST", body: { email, name } }); setLink(r.setupUrl); setEmail(""); setName(""); toast.success(t("Einladung erstellt")); reload(); thread.reload(); } catch (e: any) { toast.error(e.message); } setBusy(false); };
  const reinvite = async (u: any) => { try { const r = await api(`/clients/${id}/portal`, { method: "POST", body: { email: u.email, name: u.name } }); setLink(r.setupUrl); toast.success(t("Neuer Link erstellt")); reload(); } catch (e: any) { toast.error(e.message); } };
  const setStatus = async (u: any, status: string) => { try { await api(`/clients/${id}/portal`, { method: "PATCH", body: { userId: u.id, status } }); reload(); } catch (e: any) { toast.error(e.message); } };
  const [file, setFile] = useState<File | null>(null);
  const send = async () => { try { if (file) { const fd = new FormData(); fd.append("body", msg); fd.append("file", file); const r = await fetch(`/api/v1/clients/${id}/portal/messages`, { method: "POST", body: fd }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? t("Fehler")); } else await api(`/clients/${id}/portal/messages`, { method: "POST", body: { body: msg } }); setMsg(""); setFile(null); thread.reload(); } catch (e: any) { toast.error(e.message); } };
  if (loading) return <Loading />;
  return <Card title={t("Mandantenportal")}>
    <p className="mb-3 text-sm text-muted-foreground">{t("Der Inhaber kann hier Rückfragen beantworten, Belege hochladen und mit Ihnen schreiben. Ein Zugang entsteht nur durch Ihre Einladung.")}</p>
    <ErrorBox e={error} />
    {(data?.users ?? []).length > 0 && <Table head={[t("Name"), t("E-Mail"), t("Status"), t("Letzte Anmeldung"), ""]}>{data.users.map((u: any) => <TableRow key={u.id}><Td>{u.name}</Td><Td>{u.email}</Td><Td><Chip t={TONE[u.status]}>{t(LBL[u.status])}</Chip></Td><Td>{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "–"}</Td>
      <Td><div className="flex gap-2">{edit && u.status === "invited" && <Btn onClick={() => reinvite(u)}>{t("Neuen Link erstellen")}</Btn>}{edit && u.status === "active" && <Btn onClick={() => reinvite(u)}>{t("Anmelde-Link zurücksetzen")}</Btn>}{edit && u.status === "active" && <Btn onClick={() => setStatus(u, "disabled")}>{t("Deaktivieren")}</Btn>}{edit && u.status === "disabled" && <Btn onClick={() => setStatus(u, "active")}>{t("Aktivieren")}</Btn>}</div></Td></TableRow>)}</Table>}
    {edit && (data?.users ?? []).length === 0 && <div className="grid gap-x-4 sm:grid-cols-3"><Field label={t("Name")}><Input value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label={t("E-Mail")}><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field><div className="flex items-end pb-3"><Btn v="primary" disabled={busy || !name.trim() || !email.trim()} onClick={invite}>{t("Inhaber einladen")}</Btn></div></div>}
    {link && <Alert className="mt-3"><AlertDescription className="grid gap-1"><span>{t("Die E-Mail liegt im Postausgang (noch kein Mailversand eingerichtet). Einmal-Link zum Weitergeben:")}</span><span className="flex gap-2"><Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} /><Btn onClick={() => { navigator.clipboard?.writeText(link); toast.success(t("Kopiert")); }}>{t("Kopieren")}</Btn></span></AlertDescription></Alert>}
    {(data?.users ?? []).length > 0 && <div className="mt-5"><div className="mb-2 text-sm font-medium">{t("Nachrichten")}{data.unreadFromClient > 0 && <Chip t="red">{t("{n} neu", { n: data.unreadFromClient })}</Chip>}</div>
      <div className="mb-3 grid max-h-72 gap-2 overflow-y-auto rounded-md border p-3">{(thread.data?.items ?? []).map((m: any) => <div key={m.id} className={`flex flex-col ${m.authorType === "firm" ? "items-end" : "items-start"}`}><div className={`max-w-[80%] whitespace-pre-wrap rounded-xl px-3 py-1.5 text-sm ${m.authorType === "firm" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{m.body}{m.attachmentName && <a href={`/api/v1/clients/${id}/portal/messages/${m.id}/file`} target="_blank" className="mt-1 block underline">📎 {m.attachmentName}</a>}</div><span className="text-xs text-muted-foreground">{m.authorName} · {fmtDateTime(m.createdAt)}{m.authorType === "firm" && m.readAt ? ` · ${t("gesehen")}` : ""}</span></div>)}</div>
      {edit && <div className="flex gap-2"><Input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={t("Nachricht an den Inhaber …")} onKeyDown={(e) => { if (e.key === "Enter" && msg.trim()) send(); }} /><label className="cursor-pointer rounded-md border px-3 py-1.5 text-sm">{file ? file.name : t("Anhang")}<input type="file" hidden accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label><Btn v="primary" disabled={!msg.trim() && !file} onClick={send}>{t("Senden")}</Btn></div>}</div>}
  </Card>;
}
