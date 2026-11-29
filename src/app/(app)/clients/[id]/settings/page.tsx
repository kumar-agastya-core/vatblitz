"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { L } from "@/lib/labels";
import { can } from "@/lib/can";
import { Btn, Card, ErrorBox, Field, Loading, PageHeader, Select } from "@/components/app-ui";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useClient } from "@/components/client/ctx";
import { PortalAdmin } from "@/components/client/portal-admin";

const SUGGEST: Record<string, string> = { gmbh: "bilanzierung", ug: "bilanzierung", ohg: "bilanzierung", kg: "bilanzierung", einzelunternehmen: "eur", freiberufler: "eur", gbr: "eur" };
export default function Settings() {
  const { id, role, reload } = useClient(); const { data, loading, error, reload: rl } = useApi<any>(`/clients/${id}/settings`); const users = useApi<any[]>("/users"); const [f, setF] = useState<any>(null); const [handoff, setHandoff] = useState(false);
  useEffect(() => { if (data) setF({ name: data.client.name, legalForm: data.client.legalForm, industryTag: data.client.industryTag, accountingMethod: data.client.accountingMethod, fiscalYearStartMonth: data.client.fiscalYearStartMonth, skrVersion: data.client.skrVersion, reportTemplateId: data.client.reportTemplateId ?? "", status: data.client.status, assigneeIds: data.assignments.map((u: any) => u.id), vatId: data.client.vatId ?? "", ibans: (data.client.ibans ?? []).join("\n") }); }, [data]);
  if (loading || !f) return <Loading />; if (error) return <ErrorBox e={error} />;
  const edit = can(role, "settings"); const set = (k: string) => (v: any) => setF({ ...f, [k]: v }); const orig = data.client;
  const save = async () => {
    if (f.legalForm !== orig.legalForm && SUGGEST[f.legalForm] !== f.accountingMethod && !confirm(t("Die neue Rechtsform legt üblicherweise eine andere Buchführungsart nahe. Trotzdem speichern?"))) return;
    if ((f.accountingMethod !== orig.accountingMethod || f.skrVersion !== orig.skrVersion) && !confirm(t("Eine Änderung der Buchführungsart oder des Kontenrahmens im laufenden Jahr beeinträchtigt die Berichtskontinuität. Fortfahren?"))) return;
    try { const r = await api(`/clients/${id}/settings`, { method: "PATCH", body: { ...f, reportTemplateId: f.reportTemplateId || null, fiscalYearStartMonth: Number(f.fiscalYearStartMonth), vatId: f.vatId.trim() || null, ibans: f.ibans } }); toast.success(t("Gespeichert")); if (JSON.stringify([...f.assigneeIds].sort()) !== JSON.stringify(data.assignments.map((u: any) => u.id).sort())) setHandoff(true); void r; rl(); reload(); } catch (e: any) { toast.error(e.message); }
  };
  const tpl = data.templates.find((x: any) => x.id === (f.reportTemplateId || data.firmDefaultTemplateId));
  return <div className="max-w-3xl space-y-4">
    <PageHeader title={t("Einstellungen")} sub={t("Konfiguration für diesen einen Mandanten")} />{!edit && <p className="text-sm text-muted-foreground">{t("Nur Admin kann Mandanteneinstellungen ändern")}</p>}
    {handoff && <Alert><AlertDescription>{t("Das Team hat sich geändert.")} <Link className="underline" href={`/clients/${id}/notes`}>{t("Übergabenotiz hinzufügen")}</Link></AlertDescription></Alert>}
    <Card title={t("Stammdaten")}><div className="grid gap-x-4 sm:grid-cols-2"><Field label={t("Name")}><Input disabled={!edit} value={f.name} onChange={(e) => set("name")(e.target.value)} /></Field><Field label={t("Rechtsform")}><Select value={f.legalForm} onChange={(v) => set("legalForm")(v || f.legalForm)} placeholder={t("Rechtsform")} options={Object.entries(L.legalForm)} /></Field><Field label={t("Branche")}><Input disabled={!edit} value={f.industryTag} onChange={(e) => set("industryTag")(e.target.value)} /></Field>
      <Field label={t("USt-IdNr. (für die Rechnungs-Automatisierung)")}><Input disabled={!edit} placeholder="DE123456789" value={f.vatId} onChange={(e) => set("vatId")(e.target.value)} /></Field>
      <Field label={t("IBANs des Mandanten (eine pro Zeile)")}><textarea className="min-h-16 w-full rounded-md border bg-transparent px-3 py-2 text-sm font-mono" disabled={!edit} value={f.ibans} onChange={(e) => set("ibans")(e.target.value)} /></Field></div></Card>
    <Card title={t("Buchführung")}><div className="grid gap-x-4 sm:grid-cols-3"><Field label={t("Kontenrahmen")}><Select value={f.skrVersion} onChange={(v) => set("skrVersion")(v || f.skrVersion)} placeholder={t("Kontenrahmen")} options={[["SKR03", t("SKR03")], ["SKR04", t("SKR04")]]} /></Field><Field label={t("Buchführungsart")}><Select value={f.accountingMethod} onChange={(v) => set("accountingMethod")(v || f.accountingMethod)} placeholder={t("Buchführungsart")} options={Object.entries(L.accounting)} /></Field><Field label={t("Geschäftsjahr beginnt im Monat")}><Input type="number" min={1} max={12} disabled={!edit} value={f.fiscalYearStartMonth} onChange={(e) => set("fiscalYearStartMonth")(e.target.value)} /></Field></div></Card>
    <Card title={t("Berichtsvorlage")}><Field label={t("Vorlage")}><Select value={f.reportTemplateId} onChange={set("reportTemplateId")} placeholder={t("Standard der Kanzlei")} options={data.templates.map((x: any) => [x.id, x.name + (x.isDefault ? ` (${t("Standard")})` : "")])} /></Field>{tpl && <Link className="text-sm text-primary underline-offset-4 hover:underline" href="/report-templates">{t("Vorschau: {name}", { name: tpl.name })}</Link>}</Card>
    <Card title={t("Team")}><div className="grid gap-1 sm:grid-cols-2">{(users.data ?? []).filter((u) => u.status === "active" && u.role !== "read_only").map((u) => <label key={u.id} className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={!edit} checked={f.assigneeIds.includes(u.id)} onChange={() => set("assigneeIds")(f.assigneeIds.includes(u.id) ? f.assigneeIds.filter((x: string) => x !== u.id) : [...f.assigneeIds, u.id])} />{u.name} <span className="text-muted-foreground">({(L.role as any)[u.role]})</span></label>)}{users.error && <span className="text-sm text-muted-foreground">{(data.assignments as any[]).map((u) => u.name).join(", ")}</span>}</div></Card>
    <Card title={t("Status")}><Field label={t("Status")}><Select value={f.status} onChange={(v) => set("status")(v || f.status)} placeholder={t("Status")} options={Object.entries(L.clientStatus)} /></Field><p className="text-xs text-muted-foreground">{t("„Prüfung nötig“ kann auch automatisch gesetzt werden (z. B. bei veralteter Synchronisierung).")}</p></Card>
    <Btn v="primary" disabled={!edit} onClick={save}>{t("Speichern")}</Btn>
    <PortalAdmin id={id} role={role} />
  </div>;
}
