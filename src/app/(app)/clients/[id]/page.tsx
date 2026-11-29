"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Circle, Inbox, BarChart3, Banknote, FileText, Landmark, Lock, LockOpen, ListChecks, ShieldCheck, Plus, RefreshCw } from "lucide-react";
import { t } from "@/lib/i18n";
import { useApi } from "@/lib/client";
import { L } from "@/lib/labels";
import { fmtDate } from "@/lib/format";
import { useLang } from "@/components/LangProvider";
import { Btn, Card, Chip, Empty, ErrorBox, Loading, PageHeader, statusTone } from "@/components/app-ui";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useClient } from "@/components/client/ctx";
import { actionLabel, relTime, targetLabel } from "@/lib/activity-labels";
import { cn } from "@/lib/utils";

const SETUP_LABEL: Record<string, string> = { lexware: "Lexware verbinden", vat: "USt-IdNr. hinterlegen", iban: "IBANs hinterlegen", categories: "Kategorien synchronisieren", run: "Ersten Lauf starten" };
export default function Overview() {
  const { id, client } = useClient(); const r = useRouter(); const { lang } = useLang(); const base = `/clients/${id}`;
  const { data: d, error, loading } = useApi<any>(`/clients/${id}/overview`);
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  const month = new Intl.DateTimeFormat(lang === "de" ? "de-DE" : "en-GB", { month: "long", year: "numeric" }).format(new Date(d.period.year, d.period.month - 1, 1));
  const card = (href: string, title: string, body: React.ReactNode, red?: boolean) => <Link href={href}><Card className={cn("h-full transition-colors hover:bg-muted/50", red && "border-destructive/50")}><div className="text-sm text-muted-foreground">{t(title)}</div><div className="mt-1">{body}</div></Card></Link>;
  return <>
    {d.syncInProgress && d.sync && <Alert className="mb-4"><RefreshCw className="size-4 animate-spin" /><AlertDescription className="w-full"><div className="mb-2">{t("Erstsynchronisierung läuft — {done} / {total} Belege verarbeitet, ca. {min} Min. verbleibend", { done: d.sync.done, total: d.sync.total, min: d.sync.etaMinutes })}</div><Progress value={d.sync.total ? (d.sync.done / d.sync.total) * 100 : 5} /></AlertDescription></Alert>}
    {d.sync?.sourceSystem === "lexware_desktop" && <Alert className="mb-4"><AlertDescription>{t("Lexware Desktop (exportbasiert): keine automatische API-Synchronisierung für diesen Mandanten.")}</AlertDescription></Alert>}
    {d.approvals?.total > 0 && <Link href={`${base}/documents?tab=review`}><Alert className="mb-4 border-warning/40 bg-warning/10 hover:bg-warning/15"><Inbox className="size-4" /><AlertDescription className="flex w-full items-center justify-between gap-2"><span>{t("{n} Freigabe(n) warten auf Sie", { n: d.approvals.total })} <span className="text-muted-foreground">({[d.approvals.vendors > 0 && t("{n} neue Lieferanten", { n: d.approvals.vendors }), d.approvals.enrichments > 0 && t("{n} Kontakt-Anreicherungen", { n: d.approvals.enrichments }), d.approvals.review > 0 && t("{n} manuell zu prüfen", { n: d.approvals.review })].filter(Boolean).join(" · ")})</span></span><span className="text-primary">{t("Öffnen")} →</span></AlertDescription></Alert></Link>}
    {d.setup?.length > 0 && <Card title={t("Einrichtung abschließen")} className="mb-4"><div className="grid gap-2 sm:grid-cols-5">{d.setup.map((st: any) => <Link key={st.key} href={st.href} className={cn("flex items-center gap-2 rounded-md border p-2 text-sm hover:bg-muted/50", st.done && "text-muted-foreground")}>{st.done ? <CheckCircle2 className="size-4 text-success" /> : <Circle className="size-4" />}{t(SETUP_LABEL[st.key])}</Link>)}</div></Card>}
    <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {card(`${base}/vat`, "Periode", <div className="flex items-center gap-2 text-lg font-semibold">{d.period.locked ? <Lock className="size-4" /> : <LockOpen className="size-4 text-muted-foreground" />}{month}</div>)}
      {card(`${base}/exceptions`, "Offene Ausnahmen", <div className="flex items-center gap-2 text-3xl font-semibold tabular-nums">{d.exceptions.open}{d.exceptions.hasHigh && <span className="size-2.5 rounded-full bg-destructive" aria-label={t("high severity")} />}</div>, d.exceptions.hasHigh)}
      {card(`${base}/deadlines`, "Nächste Frist", d.nextDeadline ? <div><div className="font-medium">{(L.deadline as any)[d.nextDeadline.type]}</div><div className="text-sm text-muted-foreground">{fmtDate(d.nextDeadline.dueDate)}</div></div> : <div className="text-sm text-muted-foreground">{t("Keine anstehenden Fristen")}</div>)}
      {card(`${base}/integrations`, "Synchronisierung", d.sync ? <div className="space-y-1"><div className={cn("text-sm", d.sync.stale && "text-destructive")}>{t("Zuletzt synchronisiert: {d}", { d: relTime(d.sync.lastSyncedAt, lang) })}</div><Chip t={statusTone(d.sync.status)}>{(L.conn as any)[d.sync.status]}</Chip></div> : <Chip t="slate">{(L.conn as any).not_connected}</Chip>, d.sync?.stale || d.sync?.status === "error" || d.sync?.status === "needs_reauth")}
    </div>
    <h2 className="mb-2 font-medium">{t("Einnahmequellen")}</h2>
    <div className="mb-6 flex flex-wrap gap-3">
      {d.plugins.length === 0 ? <div className="flex w-full items-center justify-between rounded-lg border border-dashed p-4"><span className="text-sm text-muted-foreground">{t("Keine Einnahmequelle verbunden")}</span><Btn onClick={() => r.push(`${base}/income`)}><Plus className="size-4" />{t("Plugin hinzufügen")}</Btn></div>
        : d.plugins.map((p: any) => <Link key={p.id} href={`${base}/income?plugin=${p.id}`}><Card className="min-w-48 hover:bg-muted/50"><div className="font-medium">{p.name}</div><div className="mt-1 flex flex-wrap gap-2"><Chip>{(L.pluginCat as any)[p.category]}</Chip><Chip t="blue">{t("Belegt: {scope}", { scope: p.channelScope || "–" })}</Chip><Chip t={statusTone(p.status)}>{(L.conn as any)[p.status] ?? p.status}</Chip></div></Card></Link>)}
    </div>
    <h2 className="mb-2 font-medium">{t("Schnellzugriff")}</h2>
    <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
      {([["/reports", "Berichte", BarChart3], ["/ledger", "Buchungen", ListChecks], ["/documents", "Belege & Rechnungen", FileText], ["/bank", "Bank & Abgleich", Landmark], ["/vat", "USt & Compliance", ShieldCheck]] as const).map(([p, l, I]) => <Link key={p} href={base + p} className="flex flex-col items-center gap-2 rounded-lg border bg-card p-4 text-center text-sm hover:bg-muted/50"><I className="size-5 text-muted-foreground" />{t(l)}</Link>)}
    </div>
    <Card title={t("Letzte Aktivitäten")}>
      {d.activity.length === 0 ? <Empty>{t("Noch keine Aktivität")}</Empty> : d.activity.map((a: any) => <div key={a.id} className="flex justify-between gap-4 border-b py-1.5 text-sm last:border-0"><span>{actionLabel(a.action)} · <span className="text-muted-foreground">{targetLabel(a.targetRef, a.targetName)}</span></span><span className="shrink-0 text-muted-foreground">{relTime(a.createdAt, lang)}</span></div>)}
      <Link className="mt-2 inline-block text-sm text-primary underline-offset-4 hover:underline" href={`${base}/notes?tab=activity`}>{t("Alle anzeigen")}</Link>
    </Card>
  </>;
}
