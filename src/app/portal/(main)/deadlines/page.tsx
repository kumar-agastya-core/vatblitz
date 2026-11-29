"use client";
import { t } from "@/lib/i18n";
import { fmtDate } from "@/lib/format";
import { DL } from "@/lib/portal/constants";
import { usePApi } from "@/lib/portal/client";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Chip, Empty, PageHeader } from "@/components/app-ui";

const TONE: Record<string, string> = { upcoming: "blue", filed: "green", overdue: "red" }; const LBL: Record<string, string> = { upcoming: "Anstehend", filed: "Erledigt", overdue: "Überfällig" };
export default function Deadlines() {
  const { data, loading } = usePApi<any>("/deadlines"); if (loading || !data) return <Skeleton className="h-40" />;
  const days = (d: string) => Math.ceil((new Date(d).getTime() - Date.now()) / 864e5);
  return <div className="grid gap-4"><PageHeader title={t("Fristen")} sub={t("Ihr Buchhalter erledigt die Meldungen – hier sehen Sie, was wann ansteht.")} />
    {data.items.length === 0 ? <Empty>{t("Keine Fristen hinterlegt")}</Empty> : <Card><CardContent className="divide-y pt-2">{data.items.map((d: any) => <div key={d.id} className="grid gap-1 py-3"><div className="flex items-center gap-3"><div className="flex-1 font-medium">{t(DL[d.type]?.[0] ?? d.type)}</div>
      <span className="text-sm text-muted-foreground">{fmtDate(d.dueDate)}{d.status === "upcoming" && `, ${t("in {n} Tagen", { n: days(d.dueDate) })}`}{d.status === "overdue" && `, ${t("seit {n} Tagen überfällig", { n: -days(d.dueDate) })}`}</span><Chip t={TONE[d.status]}>{t(LBL[d.status])}</Chip></div>{DL[d.type] && <p className="text-xs text-muted-foreground">{t(DL[d.type][1])}</p>}</div>)}</CardContent></Card>}</div>;
}
