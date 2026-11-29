"use client";
import Link from "next/link";
import { t } from "@/lib/i18n";
import { fmtDateTime, fmtEur } from "@/lib/format";
import { usePApi } from "@/lib/portal/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, PageHeader } from "@/components/app-ui";

export default function Bank() {
  const { data, loading } = usePApi<any>("/bank"); if (loading || !data) return <Skeleton className="h-40" />;
  return <div className="grid gap-4"><PageHeader title={t("Bank")} sub={t("Ihre Kontobewegungen werden automatisch Ihren Belegen zugeordnet.")} />
    {data.items.length === 0 ? <Empty>{t("Noch kein Bankkonto verbunden")}<Link href="/portal/settings" className="underline">{t("Verbindung ansehen")}</Link></Empty>
      : data.items.map((a: any) => <Card key={a.id}><CardHeader><CardDescription>{a.name} {a.ibanMasked}</CardDescription><CardTitle className="text-2xl tabular-nums">{fmtEur(a.balance)}</CardTitle></CardHeader>
        <CardContent className="grid gap-1 text-sm"><div className="text-muted-foreground">{t("Zuletzt aktualisiert: {d}", { d: a.lastSyncedAt ? fmtDateTime(a.lastSyncedAt) : "–" })}</div>
          <div>{a.matched} {t("Buchung(en) diesen Monat automatisch zugeordnet")}</div><div>{a.unmatched} {t("Buchung(en) noch offen")}</div>
          <p className="text-xs text-muted-foreground">{t("„Offen“ heißt: Ihr Buchhalter ordnet sie noch zu – das ist normal und kein Problem.")}</p></CardContent></Card>)}</div>;
}
