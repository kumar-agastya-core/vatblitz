"use client";
import { useState } from "react";
import { Printer } from "lucide-react";
import { t } from "@/lib/i18n";
import { fmtDate, fmtEur } from "@/lib/format";
import { usePApi } from "@/lib/portal/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/app-ui";

// Plain-language explanations next to the accounting terms (German source keys, translated through t()).
const NOTE: Record<string, string> = {
  Umsatzerlöse: "Was Ihre Kunden Ihnen gezahlt haben bzw. noch zahlen – ohne Umsatzsteuer.", Materialaufwand: "Was Sie für Waren und Material eingekauft haben.", Personalaufwand: "Löhne, Gehälter und Nebenkosten für Mitarbeiter.",
  Raumkosten: "Miete und Nebenkosten für Büro, Laden oder Lager.", "Werbe- und Reisekosten": "Werbung, Marketing und Geschäftsreisen.", "Sonstige Kosten": "Alles Übrige, z. B. Bürobedarf, Versicherungen, Gebühren.", Privat: "Privatentnahmen – zählen nicht als Geschäftskosten.", Umsatzsteuer: "Durchlaufender Posten: Sie führen ihn an das Finanzamt ab bzw. holen ihn zurück.",
};
const delta = (cur: number, prev: number) => { const d = cur - prev; return d === 0 ? t("unverändert") : `${d > 0 ? "▲" : "▼"} ${fmtEur(Math.abs(d))}`; };

function Bwa() {
  const [kind, setKind] = useState("month"); const [back, setBack] = useState(0); const { data, loading } = usePApi<any>(`/reports/bwa?period=${kind}&back=${back}`);
  const pick = <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
    <NativeSelect aria-label={t("Zeitraum")} value={kind} onChange={(e) => { setKind(e.target.value); setBack(0); }}><NativeSelectOption value="month">{t("Monat")}</NativeSelectOption><NativeSelectOption value="quarter">{t("Quartal")}</NativeSelectOption><NativeSelectOption value="year">{t("Jahr")}</NativeSelectOption></NativeSelect>
    <NativeSelect aria-label={t("Wie weit zurück")} value={back} onChange={(e) => setBack(Number(e.target.value))}>{Array.from({ length: 12 }, (_, b) => <NativeSelectOption key={b} value={b}>{b === 0 ? t("Aktuell") : t("{n} zurück", { n: b })}</NativeSelectOption>)}</NativeSelect>
    {data && <span className="text-sm text-muted-foreground">{fmtDate(data.current.period.from)} – {fmtDate(data.current.period.to)}</span>}</div>;
  if (loading || !data) return <div>{pick}<Skeleton className="h-48" /></div>;
  const c = data.current, p = data.previous; const groups = (c.groups as any[]).filter((g) => g.total !== 0);
  return <div className="grid gap-4">{pick}
    <Card><CardHeader><CardTitle className="text-base">{t("Was sich gegenüber der Vorperiode geändert hat")}</CardTitle></CardHeader><CardContent className="grid gap-1 text-sm">
      <div className="flex justify-between"><span>{t("Einnahmen")}</span><span className="tabular-nums">{fmtEur(c.revenue)} <span className="text-muted-foreground">({delta(c.revenue, p.revenue)})</span></span></div>
      <div className="flex justify-between"><span>{t("Ausgaben")}</span><span className="tabular-nums">{fmtEur(c.expenses)} <span className="text-muted-foreground">({delta(c.expenses, p.expenses)})</span></span></div>
      <div className="flex justify-between font-medium"><span>{t("Ergebnis")}</span><span className="tabular-nums">{fmtEur(c.result)} <span className="font-normal text-muted-foreground">({delta(c.result, p.result)})</span></span></div></CardContent></Card>
    {groups.length === 0 ? <p className="text-sm text-muted-foreground">{t("In diesem Zeitraum sind noch keine Buchungen vorhanden.")}</p> : ["revenue", "expense"].map((k) => <Card key={k}><CardHeader><CardTitle className="text-base">{k === "revenue" ? t("Einnahmen") : t("Ausgaben")}</CardTitle></CardHeader><CardContent className="grid gap-3">
      {groups.filter((g) => g.kind === k).map((g) => <div key={g.bwaCategory}><div className="flex justify-between font-medium"><span>{t(g.bwaCategory)}</span><span className="tabular-nums">{fmtEur(g.total)}</span></div>{NOTE[g.bwaCategory] && <p className="text-xs text-muted-foreground">{t(NOTE[g.bwaCategory])}</p>}
        <div className="mt-1 grid gap-0.5 pl-3 text-sm text-muted-foreground">{g.lines.map((l: any) => <div key={l.accountName} className="flex justify-between"><span>{l.accountName}</span><span className="tabular-nums">{fmtEur(l.amount)}</span></div>)}</div></div>)}</CardContent></Card>)}
    {(c.unmappedAmount !== 0 || c.unratedAmount !== 0) && <p className="text-xs text-muted-foreground">{t("Noch nicht eingeordnet (wird von Ihrem Buchhalter bearbeitet): {a}", { a: fmtEur(Math.abs(c.unmappedAmount) + Math.abs(c.unratedAmount)) })}</p>}</div>;
}
function Balance() {
  const { data: b, loading } = usePApi<any>("/reports/balance-sheet"); if (loading || !b) return <Skeleton className="h-48" />;
  const Row = ({ l, n, v, bold }: { l: string; n?: string; v: number; bold?: boolean }) => <div className={bold ? "font-medium" : ""}><div className="flex justify-between"><span>{l}</span><span className="tabular-nums">{fmtEur(v)}</span></div>{n && <p className="text-xs font-normal text-muted-foreground">{n}</p>}</div>;
  return <div className="grid gap-4"><Card><CardHeader><CardTitle className="text-base">{t("Was Ihrem Unternehmen gehört")}</CardTitle></CardHeader><CardContent className="grid gap-3 text-sm">
    <Row l={t("Bankguthaben")} n={t("Aktueller Stand Ihrer verbundenen Konten.")} v={b.cash} /><Row l={t("Offene Forderungen")} n={t("Was Kunden Ihnen noch schulden.")} v={b.receivables.total} /><Row l={t("Summe")} v={b.assets} bold /></CardContent></Card>
    <Card><CardHeader><CardTitle className="text-base">{t("Was Ihr Unternehmen schuldet")}</CardTitle></CardHeader><CardContent className="grid gap-3 text-sm">
    <Row l={t("Offene Lieferantenrechnungen")} n={t("Was Sie Lieferanten noch zahlen müssen.")} v={b.payables.total} /><Row l={t("Darlehen")} n={t("Restschuld Ihrer laufenden Darlehen.")} v={b.loans} /><Row l={t("Summe")} v={b.liabilities} bold />
    <div className="border-t pt-3"><Row l={t("Eigenkapital (Unterschied)")} n={t("Was nach Abzug aller Schulden übrig bleibt. Anlagevermögen ist hier noch nicht enthalten.")} v={b.equity} bold /></div></CardContent></Card></div>;
}
export default function Reports() {
  const [tab, setTab] = useState("bwa");
  return <div className="grid gap-4"><PageHeader title={t("Berichte")}><Button variant="outline" size="sm" className="print:hidden" onClick={() => window.print()}><Printer />{t("Als PDF speichern")}</Button></PageHeader>
    <Tabs value={tab} onValueChange={setTab} className="print:hidden"><TabsList><TabsTrigger value="bwa">{t("Gewinn & Verlust (BWA)")}</TabsTrigger><TabsTrigger value="bs">{t("Bilanz")}</TabsTrigger></TabsList></Tabs>
    {tab === "bwa" ? <Bwa /> : <Balance />}</div>;
}
