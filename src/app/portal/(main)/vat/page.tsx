"use client";
import { Info } from "lucide-react";
import { t } from "@/lib/i18n";
import { fmtDate } from "@/lib/format";
import { usePApi } from "@/lib/portal/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Chip, PageHeader } from "@/components/app-ui";

const FREQ: Record<string, string> = { monthly: "Sie melden die Umsatzsteuer monatlich.", quarterly: "Sie melden die Umsatzsteuer vierteljährlich.", annual: "Sie melden die Umsatzsteuer einmal im Jahr." };
const TONE: Record<string, string> = { upcoming: "blue", filed: "green", overdue: "red" }; const LBL: Record<string, string> = { upcoming: "Anstehend", filed: "Gemeldet", overdue: "Überfällig" };
export default function Vat() {
  const { data: v, loading } = usePApi<any>("/vat"); if (loading || !v) return <Skeleton className="h-40" />;
  return <div className="grid gap-4"><PageHeader title={t("Umsatzsteuer")} />
    <Card><CardHeader><CardDescription>{t("Aktueller Zeitraum")}</CardDescription><CardTitle className="text-xl">{v.current ? t("Nächste Meldung am {d}", { d: fmtDate(v.current.dueDate) }) : t("Keine offene Meldung")}</CardTitle></CardHeader>
      <CardContent className="grid gap-2 text-sm text-muted-foreground">{v.current?.overdue && <div><Chip t="red">{t("Überfällig")}</Chip></div>}
        <p>{v.kleinunternehmer ? t("Sie sind Kleinunternehmer: Sie weisen keine Umsatzsteuer aus und führen auch keine ab.") : t(FREQ[v.frequency] ?? "Ihr Meldezeitraum ist noch nicht hinterlegt.")}</p>
        {!v.kleinunternehmer && v.standardRate != null && <p>{t("Steuersätze: {a} % (Standard) und {b} % (ermäßigt).", { a: v.standardRate, b: v.reducedRate })}</p>}</CardContent></Card>
    <Alert><Info /><AlertDescription>{t("Den genauen Betrag (Zahllast oder Erstattung) berechnet Ihr Buchhalter beim Erstellen der Meldung. Eine Schätzung zeigen wir bewusst nicht, damit Sie keine falsche Zahl sehen.")}</AlertDescription></Alert>
    <Card><CardHeader><CardTitle className="text-base">{t("Bisherige Meldungen")}</CardTitle></CardHeader><CardContent>{v.history.length === 0 ? <p className="text-sm text-muted-foreground">{t("Noch keine Meldungen")}</p> : <div className="divide-y">{v.history.map((h: any) => <div key={h.id} className="flex items-center gap-3 py-2 text-sm"><span className="flex-1">{t("Fällig am {d}", { d: fmtDate(h.dueDate) })}</span><span className="text-muted-foreground">{h.filedAt ? t("gemeldet am {d}", { d: fmtDate(h.filedAt) }) : ""}</span><Chip t={TONE[h.status]}>{t(LBL[h.status])}</Chip></div>)}</div>}</CardContent></Card></div>;
}
