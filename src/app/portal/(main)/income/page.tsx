"use client";
import Link from "next/link";
import { t } from "@/lib/i18n";
import { fmtDate } from "@/lib/format";
import { usePApi } from "@/lib/portal/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Chip, Empty, PageHeader } from "@/components/app-ui";

export default function Income() {
  const { data, loading } = usePApi<any>("/income"); if (loading || !data) return <Skeleton className="h-40" />;
  return <div className="grid gap-4"><PageHeader title={t("Einnahmequellen")} sub={t("Verbundene Verkaufskanäle, die automatisch in Ihre Buchhaltung einfließen.")} />
    {data.items.length === 0 ? <Empty>{t("Noch keine Einnahmequelle verbunden")}</Empty> : <div className="grid gap-4 md:grid-cols-2">{data.items.map((s: any) => <Card key={s.id}><CardHeader><div className="flex items-center justify-between gap-2"><CardTitle className="text-base">{s.name}</CardTitle><Chip t={s.connected ? "green" : "slate"}>{s.connected ? t("Verbunden") : t("Nicht verbunden")}</Chip></div><CardDescription>{s.description}</CardDescription></CardHeader>
      <CardContent className="grid gap-1 text-sm text-muted-foreground"><div>{t("Letzte Daten")}: {s.lastDataAt ? fmtDate(s.lastDataAt) : "–"}</div><div>{t("Abrechnungen erfasst")}: {s.batches}</div>
        {s.attention > 0 && <div className="text-warning">{t("{n} Punkt(e) werden von Ihrem Buchhalter geprüft", { n: s.attention })}</div>}
        <Link href="/portal/messages" className="mt-1 text-foreground underline">{t("Etwas sieht falsch aus?")}</Link></CardContent></Card>)}</div>}</div>;
}
