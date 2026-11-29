// Amazon US — the dedicated "app" page for the amazon-finances-us plugin. Deliberately simpler than the DE app:
// there is no OSS-style classification workflow here, because Amazon is the "marketplace facilitator" for US sales
// tax and already collects + remits it directly to every state the seller sells into (confirmed against the Selora
// reference's amazon-dash.js, which returns an empty classification/rates table for the US account). So this page
// is revenue/expense visibility plus a clearly-labeled informational tax-collected figure — not a filing tool.
"use client";
import { useMemo, useState } from "react";
import { t } from "@/lib/i18n";
import { useApi } from "@/lib/client";
import { fmtUsd } from "@/lib/format";
import { Card, Empty, ErrorBox, Loading, Metric, Select, Table, Td, TableRow } from "@/components/app-ui";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { TrendMultiLine } from "@/components/charts";
import { rollupMonthly, type Granularity } from "@/lib/period-rollup";

export function AmazonUsApp({ id }: { id: string; role?: string }) {
  const analytics = useApi<any>(`/clients/${id}/us-tax/analytics`);
  const [granularity, setGranularity] = useState<Granularity>("month");
  const GRANULARITY_OPTIONS: [Granularity, string][] = [["month", t("Monatlich")], ["quarter", t("Quartalsweise")], ["year", t("Jährlich")]];
  const rolled = useMemo(() => analytics.data ? rollupMonthly(analytics.data.monthly, granularity) : [], [analytics.data, granularity]);
  // Same revenue + every-expense-category overlay as the DE app, so the two app pages read as one consistent
  // product rather than two different chart conventions.
  const REVENUE_TREND_SERIES = [
    { key: "grossSales", label: t("Umsatzerlöse"), opacity: 1, width: 2.5 },
    { key: "net", label: t("Netto"), opacity: 0.9, width: 2, dash: "10 4" },
    { key: "refunds", label: t("Erstattungen"), opacity: 0.7, width: 1.5, dash: "6 3" },
    { key: "marketplaceFees", label: t("Marktplatzgebühren"), opacity: 0.55, width: 1.5, dash: "2 2" },
    { key: "shippingIncome", label: t("Versandeinnahmen"), opacity: 0.4, width: 1.5, dash: "8 3 2 3" },
    { key: "adjustments", label: t("Sonstiges"), opacity: 0.3, width: 1.5, dash: "1 3" },
  ];

  if (analytics.loading) return <Loading />;
  if (analytics.error) return <ErrorBox e={analytics.error} />;
  const kpis = analytics.data!.kpis;

  return <div className="space-y-4">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Metric label={t("Umsatz gesamt (bis heute)")} value={fmtUsd(kpis.totalRevenue)} />
      <Metric label={t("Gebühren gesamt")} value={fmtUsd(kpis.totalExpenses)} />
      <Metric label={t("Erstattungen gesamt")} value={fmtUsd(kpis.totalRefunds)} />
      <Metric label={t("Netto gesamt")} value={fmtUsd(kpis.net)} />
    </div>

    <Card title={t("Von Amazon abgeführte Sales Tax (gesamt)")}>
      <Alert className="mb-4"><AlertDescription>{t("Amazon führt die US-Sales-Tax als „Marketplace Facilitator“ direkt an die einzelnen Bundesstaaten ab – hierfür ist keine eigene Meldung durch den Mandanten nötig. Der folgende Betrag dient nur der Information.")}</AlertDescription></Alert>
      <div className="text-3xl font-semibold tabular-nums">{fmtUsd(analytics.data!.taxCollected)}</div>
    </Card>

    <Card title={t("Umsatzentwicklung")} className="relative">
      <div className="absolute right-4 top-4"><Select value={granularity} onChange={(v) => setGranularity((v as Granularity) || "month")} placeholder={t("Zeitraum")} options={GRANULARITY_OPTIONS} /></div>
      {rolled.length === 0 ? <Empty>{t("Noch keine Daten vorhanden")}</Empty> : <>
        <TrendMultiLine className="mb-4 h-64 w-full" data={rolled} xKey="period" series={REVENUE_TREND_SERIES} xTickFormatter={(v) => v} />
        <Table head={[t("Zeitraum"), t("Umsatzerlöse"), t("Erstattungen"), t("Marktplatzgebühren"), t("Versandeinnahmen"), t("Sonstiges"), t("Netto")]}>
          {rolled.map((m: any) => <TableRow key={m.period}>
            <Td className="font-mono">{m.period}</Td><Td className="tabular-nums">{fmtUsd(m.grossSales)}</Td><Td className="tabular-nums">{fmtUsd(m.refunds)}</Td>
            <Td className="tabular-nums">{fmtUsd(m.marketplaceFees)}</Td><Td className="tabular-nums">{fmtUsd(m.shippingIncome)}</Td><Td className="tabular-nums">{fmtUsd(m.adjustments)}</Td>
            <Td className="tabular-nums font-medium">{fmtUsd(m.net)}</Td>
          </TableRow>)}
        </Table>
      </>}
    </Card>
  </div>;
}
