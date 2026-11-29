"use client";
import { t } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { api, useApi } from "@/lib/client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Btn, Card, ErrorBox, Field, Loading, PageHeader, inputCls } from "@/components/app-ui";

const ALERTS: [string, string][] = [["deadlineReminders", "Fristerinnerungen"], ["syncFailures", "Sync-Fehler"], ["anomalyFlags", "Auffälligkeiten"], ["exceptionAge", "Alter offener Ausnahmen"]];
export default function Settings() {
  const { data, error, reload } = useApi<any>("/firm"); const reports = useApi<any[]>("/report-templates"); const [f, setF] = useState<any>(null); const [msg, setMsg] = useState<Record<string, string>>({});
  useEffect(() => { if (data) setF(data); }, [data]); if (error) return <ErrorBox e={error} />; if (!f) return <Loading />;
  const save = (sec: string, keys: string[]) => async () => { try { await api("/firm", { method: "PATCH", body: Object.fromEntries(keys.map((k) => [k, f[k]])) }); setMsg({ ...msg, [sec]: t("Gespeichert") }); reload(); } catch (e: any) { setMsg({ ...msg, [sec]: e.body?.fieldErrors ? Object.values(e.body.fieldErrors).flat().join(", ") : e.message }); } };
  const S = ({ id, title, keys, children }: any) => <Card title={title} className="mb-4">{children}<div className="flex items-center gap-3"><Btn v="primary" onClick={save(id, keys)}>{t("Speichern")}</Btn><span className="text-sm text-muted-foreground">{msg[id]}</span></div></Card>;
  const ns = f.notificationSettings ?? {}; const setN = (k: string, ch: string, v: boolean) => setF({ ...f, notificationSettings: { ...ns, [k]: { ...(ns[k] ?? {}), [ch]: v } } });
  return <div className="max-w-2xl"><PageHeader title={t("Kanzlei-Einstellungen")} />
    <Tabs defaultValue="g" className="gap-4"><TabsList className="flex-wrap h-auto"><TabsTrigger value="g">{t("Allgemein")}</TabsTrigger><TabsTrigger value="n">{t("Benachrichtigungen")}</TabsTrigger><TabsTrigger value="a">{t("Buchführungs-Standards")}</TabsTrigger><TabsTrigger value="d">{t("Aufbewahrung")}</TabsTrigger><TabsTrigger value="r">{t("Berichts-Standards")}</TabsTrigger><TabsTrigger value="s">{t("Sicherheit")}</TabsTrigger></TabsList>
    <TabsContent value="g">
    <S id="g" title={t("Allgemein")} keys={["name", "logoUrl", "address"]}>
      <Field label={t("Kanzleiname")}><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label={t("Adresse")}><input className={inputCls} value={f.address ?? ""} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
      <Field label={t("Logo (Bild)")}><input type="file" accept="image/*" onChange={(e) => { const fl = e.target.files?.[0]; if (!fl || fl.size > 2 * 1024 * 1024) return; const fr = new FileReader(); fr.onload = () => setF({ ...f, logoUrl: fr.result }); fr.readAsDataURL(fl); }} /></Field></S>
    </TabsContent>
    <TabsContent value="n">
    <S id="n" title={t("Benachrichtigungen")} keys={["notificationSettings"]}>{ALERTS.map(([k, l]) => <div key={k} className="mb-2 flex items-center justify-between text-sm"><span>{t(l)}</span><span className="flex gap-3"><label><input type="checkbox" checked={!!ns[k]?.email} onChange={(e) => setN(k, "email", e.target.checked)} /> {t("E-Mail")}</label><label><input type="checkbox" checked={!!ns[k]?.inApp} onChange={(e) => setN(k, "inApp", e.target.checked)} /> {t("In-App")}</label></span></div>)}</S>
    </TabsContent>
    <TabsContent value="a">
    <S id="a" title={t("Buchführungs-Standards")} keys={["defaultSkrVersion"]}><Field label={t("Standard-Kontenrahmen (nur für neue Mandanten)")}><select className={inputCls} value={f.defaultSkrVersion} onChange={(e) => setF({ ...f, defaultSkrVersion: e.target.value })}><option>{t("SKR03")}</option><option>{t("SKR04")}</option></select></Field></S>
    </TabsContent>
    <TabsContent value="d">
    <S id="d" title={t("Aufbewahrung")} keys={["dataRetentionYears"]}><Field label={t("Aufbewahrungsfrist (Jahre, GoBD-Minimum 10)")}><input type="number" min={10} className={inputCls} value={f.dataRetentionYears} onChange={(e) => setF({ ...f, dataRetentionYears: +e.target.value })} /></Field></S>
    </TabsContent>
    <TabsContent value="r">
    <S id="r" title={t("Berichts-Standards")} keys={[]}><p className="text-sm text-muted-foreground">{t("Standardvorlage:")} {reports.data?.find((x) => x.isDefault)?.name ?? "–"} {t("(Änderung unter „Berichtsvorlagen“)")}</p></S>
    </TabsContent>
    <TabsContent value="s">
    <S id="s" title={t("Sicherheit")} keys={["twoFactorRequired", "sessionTimeoutMinutes"]}><label className="mb-3 flex gap-2 text-sm"><input type="checkbox" checked={f.twoFactorRequired} onChange={(e) => setF({ ...f, twoFactorRequired: e.target.checked })} />{t("2FA für alle Benutzer verpflichtend")}</label>
      <Field label={t("Sitzungs-Timeout (Minuten)")}><input type="number" min={5} className={inputCls} value={f.sessionTimeoutMinutes} onChange={(e) => setF({ ...f, sessionTimeoutMinutes: +e.target.value })} /></Field></S>
    </TabsContent></Tabs></div>;
}
