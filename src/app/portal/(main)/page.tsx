"use client";
import Link from "next/link";
import { CircleAlert, CircleCheck, Clock } from "lucide-react";
import { t, trDesc } from "@/lib/i18n";
import { fmtDate, fmtDateTime, fmtEur } from "@/lib/format";
import { usePApi } from "@/lib/portal/client";
import { DIRECT, DL } from "@/lib/portal/constants";
import { ExpenseBars, IncomeStacked, LoanRadial, MoneyInOut, ProfitTrend, ShareDonut, colorOf } from "@/components/portal/charts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Metric } from "@/components/app-ui";

const BAND: Record<string, { Icon: any; cls: string }> = {
  green: { Icon: CircleCheck, cls: "border-success/40 bg-success/10 text-success" },
  amber: { Icon: Clock, cls: "border-warning/40 bg-warning/10 text-warning" },
  red: { Icon: CircleAlert, cls: "border-destructive/40 bg-destructive/10 text-destructive" },
};

function LiveBadge({ at }: { at: string }) {
  return <span className="inline-flex items-center gap-2 text-xs text-muted-foreground"><span className="relative flex size-2"><span className="absolute inline-flex size-full rounded-full bg-success opacity-60 motion-safe:animate-ping" /><span className="relative inline-flex size-2 rounded-full bg-success" /></span>{t("Live")} {fmtDateTime(at)}</span>;
}
const Note = ({ children }: { children: React.ReactNode }) => <div className="mt-1 text-sm font-normal text-muted-foreground">{children}</div>;

export default function Overview() {
  const { data: c, loading } = usePApi<any>("/context", 20_000); // live: refreshed every 20 s while the tab is open, and on focus
  if (loading || !c) return <div className="grid gap-4"><Skeleton className="h-16" /><Skeleton className="h-32" /><Skeleton className="h-64" /></div>;
  const { Icon, cls } = BAND[c.status]; const open = c.openExceptions.length;
  const days = c.nextDeadline ? Math.ceil((new Date(c.nextDeadline.dueAt).getTime() - Date.now()) / 864e5) : null;
  const cash = c.bankAccounts.reduce((s: number, a: any) => s + a.balance, 0); const hasIncome = c.charts?.incomeByMonth.some((m: any) => m.total > 0);
  return <div className="grid gap-6">
    <Alert className={cls}><Icon /><AlertTitle className="line-clamp-none whitespace-normal text-base text-foreground">{trDesc(c.statusLine)}</AlertTitle>
      {open > 0 && <AlertDescription><Button asChild size="sm" className="mt-2"><Link href="/portal/needs-input">{open === 1 ? t("Eine Frage beantworten") : t("{n} Fragen beantworten", { n: open })}</Link></Button></AlertDescription>}</Alert>

    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Metric label={t("Auf Ihrem Konto")} value={<>{c.bankAccounts.length ? fmtEur(cash) : "–"}<Note>{c.bankAccounts.length ? (c.bankSync.lastSyncedAt ? t("Stand: {d}", { d: fmtDateTime(c.bankSync.lastSyncedAt) }) : "") : t("Verbinden Sie Ihre Bank, um hier Ihren Kontostand zu sehen.")}</Note></>} />
      <Metric label={t("Nächste Frist")} red={days !== null && days < 0} value={<>{c.nextDeadline ? (days! < 0 ? t("überfällig") : days === 0 ? t("heute") : t("in {n} Tagen", { n: days! })) : "–"}<Note>{c.nextDeadline ? `${t(DL[c.nextDeadline.type]?.[0] ?? c.nextDeadline.type)}, ${fmtDate(c.nextDeadline.dueAt)}` : t("Keine anstehende Frist")}</Note></>} />
      <Metric label={t("Kunden schulden Ihnen")} value={<>{fmtEur(c.receivables.total)}<Note>{c.receivables.overdueCount > 0 ? t("{n} Kundenrechnung(en) überfällig", { n: c.receivables.overdueCount }) : t("Keine überfälligen Kundenrechnungen")}</Note></>} />
      <Metric label={t("Sie schulden Lieferanten")} value={fmtEur(c.payables.total)} />
    </div>

    {c.charts && <>
      <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><div><CardTitle>{t("Geld rein, Geld raus")}</CardTitle><CardDescription>{t("Tatsächlich gebuchte Zahlen pro Monat")}</CardDescription></div><LiveBadge at={c.computedAt} /></div></CardHeader><CardContent>
        {hasIncome || c.charts.expensesByCategory.length ? <MoneyInOut monthly={c.charts.monthly} /> : <p className="text-sm text-muted-foreground">{t("Sobald Einnahmen gebucht sind, erscheinen sie hier.")}</p>}</CardContent></Card>
      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        {c.charts.sources.length > 1 && <Card><CardHeader><CardTitle>{t("Einnahmen nach Quelle")}</CardTitle><CardDescription>{t("Tatsächlich gebuchte Zahlen der letzten 12 Monate")}</CardDescription></CardHeader><CardContent><IncomeStacked months={c.charts.incomeByMonth} sources={c.charts.sources} /></CardContent></Card>}
        <Card className={c.charts.sources.length > 1 ? "" : "lg:col-span-2"}><CardHeader><CardTitle>{t("Ausgaben nach Kategorie")}</CardTitle><CardDescription>{t("Gleicher Zeitraum – Geld rein und Geld raus nebeneinander")}</CardDescription></CardHeader><CardContent>
          {c.charts.expensesByCategory.length ? <ExpenseBars rows={c.charts.expensesByCategory} /> : <p className="text-sm text-muted-foreground">{t("Sobald Ausgaben gebucht sind, erscheinen sie hier.")}</p>}</CardContent></Card>
      </div>
      <div className="grid gap-4 md:grid-cols-2 [&>*]:min-w-0">
        <Card><CardHeader><CardDescription>{t("Gewinn in diesem Jahr (bisher gebucht)")}</CardDescription><CardTitle className="text-3xl tabular-nums">{fmtEur(c.charts.profit.ytd)}</CardTitle></CardHeader><CardContent><ProfitTrend data={c.charts.profit.trend} /></CardContent></Card>
        <Card><CardHeader><CardTitle>{t("Woher die Einnahmen kommen")}</CardTitle><CardDescription>{c.charts.concentrationMonth ? t("Anteil im Monat {m}", { m: c.charts.concentrationMonth }) : ""}</CardDescription></CardHeader><CardContent className="grid gap-3">
          {c.charts.concentration.length === 0 ? <p className="text-sm text-muted-foreground">{t("Noch keine Einnahmen gebucht")}</p>
            : c.charts.concentration.length > 1 ? <><ShareDonut rows={c.charts.concentration} sources={c.charts.sources} total={c.charts.concentration.reduce((s: number, x: any) => s + x.value, 0)} />
              <ul className="grid gap-1 text-sm">{c.charts.concentration.map((x: any) => <li key={x.name} className="flex items-center justify-between"><span className="flex items-center gap-2"><span className="size-2.5 rounded-sm" style={{ background: colorOf(c.charts.sources, x.name) }} />{x.name === DIRECT ? t(DIRECT) : x.name}</span><span className="tabular-nums text-muted-foreground">{x.pct} %</span></li>)}</ul></>
            : <div className="grid gap-1"><div className="flex justify-between text-sm"><span>{c.charts.concentration[0].name === DIRECT ? t(DIRECT) : c.charts.concentration[0].name}</span><span className="tabular-nums text-muted-foreground">100 %</span></div><Progress value={100} /></div>}
          {c.incomeSources.length > 0 && <div className="flex flex-wrap gap-2 pt-1">{c.incomeSources.map((s: any) => <Badge key={s.name} variant={s.connected ? "secondary" : "outline"}>{s.name}: {s.connected ? t("verbunden") : t("nicht verbunden")}</Badge>)}</div>}</CardContent></Card>
      </div></>}

    <div className="grid gap-4 md:grid-cols-2">
      {c.bankAccounts.length > 0 && <Card><CardHeader><CardTitle>{t("Bankkonten")}</CardTitle></CardHeader><CardContent className="grid gap-2">
        {c.bankAccounts.map((a: any) => <div key={a.ibanMasked} className="flex items-center justify-between text-sm"><span>{a.name} <span className="text-muted-foreground">{a.ibanMasked}</span></span><span className="font-medium tabular-nums">{fmtEur(a.balance)}</span></div>)}
        <p className="text-xs text-muted-foreground">{c.bankSync.unmatchedCount > 0 ? t("{n} Buchung(en) werden noch zugeordnet – das ist normal und kein Problem.", { n: c.bankSync.unmatchedCount }) : t("Alle Bankbuchungen sind zugeordnet.")}</p></CardContent></Card>}
      {c.loans.length > 0 && <Card><CardHeader><CardTitle>{t("Darlehen")}</CardTitle></CardHeader><CardContent className="grid gap-4">{c.loans.map((l: any) => <div key={l.lender} className="flex items-center gap-4"><LoanRadial pct={l.paidPct} name={l.lender} />
        <div className="grid gap-1 text-sm"><span className="font-medium">{l.lender}</span><span className="text-muted-foreground">{t("Restschuld")}: {fmtEur(l.balance)}</span><span className="text-muted-foreground">{t("Ursprünglich")}: {fmtEur(l.original)}</span></div></div>)}</CardContent></Card>}
    </div>
    <p className="text-xs text-muted-foreground">{t("Stand: {d}", { d: fmtDateTime(c.computedAt) })}</p>
  </div>;
}
