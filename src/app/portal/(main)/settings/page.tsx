"use client";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { t } from "@/lib/i18n";
import { fmtDate, fmtEur } from "@/lib/format";
import { LangSwitch } from "@/components/LangProvider";
import { papi, usePApi } from "@/lib/portal/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Chip, PageHeader } from "@/components/app-ui";

export default function Settings() {
  const { data: s, loading, reload } = usePApi<any>("/settings"); if (loading || !s) return <Skeleton className="h-40" />;
  const set = async (k: "email" | "push", v: boolean) => { try { await papi("/settings", { method: "PATCH", body: { [k]: v } }); reload(); } catch (e: any) { toast.error(e.message); } };
  return <div className="grid gap-4"><PageHeader title={t("Einstellungen")} />
    <Card><CardHeader><CardTitle className="text-base">{t("Bankverbindung")}</CardTitle></CardHeader><CardContent className="grid gap-2 text-sm"><div className="flex items-center justify-between"><span>{s.bank.connected ? t("{n} Konto/Konten verbunden", { n: s.bank.count }) : t("Noch nicht verbunden")}</span><Chip t={s.bank.connected ? "green" : "slate"}>{s.bank.connected ? t("Verbunden") : t("Nicht verbunden")}</Chip></div>
      <p className="text-xs text-muted-foreground">{t("Das Verbinden oder Erneuern übernimmt Ihr Buchhalter – schreiben Sie ihm einfach unter „Nachrichten“.")}</p></CardContent></Card>
    <Card><CardHeader><CardTitle className="text-base">{t("Belege per E-Mail")}</CardTitle><CardDescription>{t("Leiten Sie Rechnungen an diese Adresse weiter, dann landen sie automatisch bei uns.")}</CardDescription></CardHeader><CardContent className="grid gap-2">
      <div className="flex gap-2"><Input readOnly value={s.forwardingEmail} onFocus={(e) => e.currentTarget.select()} aria-label={t("Belege per E-Mail")} /><Button variant="outline" onClick={() => { navigator.clipboard?.writeText(s.forwardingEmail); toast.success(t("Kopiert")); }}><Copy />{t("Kopieren")}</Button></div>
      {!s.forwardingActive && <Alert><AlertDescription>{t("Der E-Mail-Eingang ist noch nicht freigeschaltet – bitte laden Sie Belege vorerst unter „Belege“ hoch.")}</AlertDescription></Alert>}</CardContent></Card>
    {s.loans.length > 0 && <Card><CardHeader><CardTitle className="text-base">{t("Darlehen")}</CardTitle></CardHeader><CardContent className="grid gap-2 text-sm">{s.loans.map((l: any) => <div key={l.lender} className="flex justify-between"><span>{l.lender}</span><span className="text-muted-foreground">{t("Restschuld")} {fmtEur(l.balance)}{l.nextPaymentDate ? `, ${t("nächste Rate")} ${fmtDate(l.nextPaymentDate)}` : ""}</span></div>)}</CardContent></Card>}
    <Card><CardHeader><CardTitle className="text-base">{t("Benachrichtigungen")}</CardTitle></CardHeader><CardContent className="grid gap-3 text-sm">
      <label className="flex items-center justify-between">{t("E-Mail")}<Switch checked={s.notify.email} onCheckedChange={(v) => set("email", v)} /></label>
      <label className="flex items-center justify-between">{t("Push-Nachricht")}<Switch checked={s.notify.push} onCheckedChange={(v) => set("push", v)} /></label>
      <label className="flex items-center justify-between text-muted-foreground">WhatsApp<span className="flex items-center gap-2"><Chip>{t("Bald verfügbar")}</Chip><Switch disabled /></span></label></CardContent></Card>
    <Card><CardHeader><CardTitle className="text-base">{t("Zugang")}</CardTitle></CardHeader><CardContent className="grid gap-2 text-sm">{s.access.map((u: any) => <div key={u.email} className="flex justify-between"><span>{u.name} <span className="text-muted-foreground">{u.email}</span></span><Chip t={u.status === "active" ? "green" : "slate"}>{u.status === "active" ? t("Aktiv") : u.status === "invited" ? t("Eingeladen") : t("Deaktiviert")}</Chip></div>)}
      <p className="text-xs text-muted-foreground">{t("Weitere Personen freischalten? Schreiben Sie Ihrem Buchhalter unter „Nachrichten“ – nur die Kanzlei kann einladen.")}</p></CardContent></Card>
    <Card><CardContent className="flex items-center justify-between pt-6 text-sm">{t("Sprache")}<LangSwitch /></CardContent></Card></div>;
}
