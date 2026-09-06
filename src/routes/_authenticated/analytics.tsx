import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { EmptyState, PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getAnalytics } from "@/lib/analytics.functions";
import { APP_NAME } from "@/lib/constants";
import { formatEur, formatNumber, formatUsd } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";

export const Route = createFileRoute("/_authenticated/analytics")({
  head: () => ({
    meta: [
      { title: `Auswertung — ${APP_NAME}` },
      { name: "description", content: "Token-Nutzung und KI-Kosten je Mandant." },
      { property: "og:title", content: `Auswertung — ${APP_NAME}` },
      { property: "og:description", content: "Token-Nutzung und KI-Kosten je Mandant." },
    ],
  }),
  component: AnalyticsPage,
});

const RANGE_VALUES = ["7", "30", "90"] as const;

function AnalyticsPage() {
  const { t } = useT();
  const fetchAnalytics = useServerFn(getAnalytics);
  const [range, setRange] = useState<string>("30");

  const from = (() => {
    const start = new Date();
    start.setDate(start.getDate() - Number(range));
    return start.toISOString();
  })();
  const to = new Date().toISOString();

  const { data, isLoading } = useQuery({
    queryKey: ["analytics", from, to],
    queryFn: () => fetchAnalytics({ data: { from, to } }),
  });

  return (
    <div>
      <PageHeader
        title={t("analytics.title")}
        description={t("analytics.description")}
        actions={
          <Select value={range} onValueChange={setRange}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGE_VALUES.map((value) => (
                <SelectItem key={value} value={value}>
                  {t(`analytics.ranges.${value}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      {isLoading || !data ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : data.totalVouchers === 0 ? (
        <EmptyState
          title={t("analytics.emptyTitle")}
          description={t("analytics.emptyDescription")}
        />
      ) : (
        <>
          {!data.fullyPriced && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-orange/30 bg-orange/10 px-4 py-3 text-sm text-orange">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {t("analytics.unpricedWarning")}{" "}
                <Link to="/settings" className="font-medium underline">
                  {t("analytics.unpricedWarningLink")}
                </Link>
              </span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label={t("analytics.stats.vouchers")}
              value={formatNumber(data.totalVouchers)}
            />
            <StatCard label={t("analytics.stats.totalCost")} value={formatUsd(data.totalCostUsd)} />
            <StatCard
              label={t("analytics.stats.avgCost")}
              value={formatUsd(data.totalVouchers > 0 ? data.totalCostUsd / data.totalVouchers : 0)}
            />
          </div>

          <Card className="mt-6">
            <CardHeader>
              <CardTitle className="text-base">{t("analytics.dailyChartTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.daily}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(d: string) => d.slice(8, 10) + "." + d.slice(5, 7)}
                      className="text-xs"
                    />
                    <YAxis allowDecimals={false} className="text-xs" />
                    <Tooltip
                      formatter={(value: number | string, name: string) => [
                        formatNumber(Number(value)),
                        t(`analytics.outcomeLabels.${name}`),
                      ]}
                      labelFormatter={(d) => t("analytics.dayLabel", { day: String(d) })}
                    />
                    <Bar dataKey="booked" stackId="a" fill="var(--color-success)" name="booked" />
                    <Bar dataKey="skipped" stackId="a" fill="var(--color-orange)" name="skipped" />
                    <Bar
                      dataKey="failed"
                      stackId="a"
                      fill="var(--color-destructive)"
                      name="failed"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-success" />{" "}
                  {t("analytics.outcomeLabels.booked")}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-orange" />{" "}
                  {t("analytics.outcomeLabels.skipped")}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-destructive" />{" "}
                  {t("analytics.outcomeLabels.failed")}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="mt-6">
            <CardHeader>
              <CardTitle className="text-base">{t("analytics.claudeShareChartTitle")}</CardTitle>
              <p className="text-sm text-muted-foreground">
                {t("analytics.claudeShareChartDescription")}
              </p>
            </CardHeader>
            <CardContent>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.daily}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(d: string) => d.slice(8, 10) + "." + d.slice(5, 7)}
                      className="text-xs"
                    />
                    <YAxis domain={[0, 100]} allowDecimals={false} className="text-xs" />
                    <Tooltip
                      formatter={(value) =>
                        value == null
                          ? [t("common.none"), ""]
                          : [`${String(value)}%`, t("analytics.claudeShareChartTitle")]
                      }
                      labelFormatter={(d) => t("analytics.dayLabel", { day: String(d) })}
                    />
                    <Line
                      type="monotone"
                      dataKey="claudeCallsPer100"
                      stroke="var(--color-primary)"
                      strokeWidth={2}
                      dot={false}
                      connectNulls
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card className="mt-6">
            <CardHeader>
              <CardTitle className="text-base">{t("analytics.costByClientTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("analytics.table.client")}</TableHead>
                    <TableHead className="text-right">{t("analytics.table.vouchers")}</TableHead>
                    <TableHead className="text-right">{t("analytics.table.avgCost")}</TableHead>
                    <TableHead className="text-right">{t("analytics.table.totalCost")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.byClient
                    .slice()
                    .sort((a, b) => b.totalCostUsd - a.totalCostUsd)
                    .map((row) => (
                      <TableRow key={row.clientId}>
                        <TableCell>
                          <Link
                            to="/clients/$id"
                            params={{ id: row.clientId }}
                            className="font-medium text-primary hover:underline"
                          >
                            {row.clientName}
                          </Link>
                          {row.unpricedTokens > 0 && (
                            <span className="ml-2 text-xs text-orange">
                              {t("analytics.table.unpriced", {
                                count: formatNumber(row.unpricedTokens),
                              })}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">{formatNumber(row.vouchers)}</TableCell>
                        <TableCell className="text-right">
                          {row.avgCostUsd != null ? formatUsd(row.avgCostUsd) : "–"}
                        </TableCell>
                        <TableCell className="text-right">{formatUsd(row.totalCostUsd)}</TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card className="mt-6">
            <CardHeader>
              <CardTitle className="text-base">{t("analytics.marginTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {data.byClient.every((c) => c.monthlyFee == null) ? (
                <EmptyState
                  title={t("analytics.marginEmptyTitle")}
                  description={t("analytics.marginEmptyDescription")}
                />
              ) : (
                <>
                  <p className="px-6 pt-4 text-xs text-muted-foreground">
                    {t("analytics.marginCurrencyNote")}
                  </p>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t("analytics.table.client")}</TableHead>
                        <TableHead className="text-right">
                          {t("analytics.marginTable.cost")}
                        </TableHead>
                        <TableHead className="text-right">
                          {t("analytics.marginTable.fee")}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.byClient
                        .slice()
                        .sort((a, b) => b.totalCostUsd - a.totalCostUsd)
                        .map((row) => (
                          <TableRow key={row.clientId}>
                            <TableCell>
                              <Link
                                to="/clients/$id"
                                params={{ id: row.clientId }}
                                className="font-medium text-primary hover:underline"
                              >
                                {row.clientName}
                              </Link>
                            </TableCell>
                            <TableCell className="text-right">
                              {formatUsd(row.totalCostUsd)}
                            </TableCell>
                            <TableCell className="text-right">
                              {row.monthlyFee != null
                                ? formatEur(row.monthlyFee)
                                : t("analytics.marginTable.noFee")}
                            </TableCell>
                          </TableRow>
                        ))}
                    </TableBody>
                  </Table>
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="pt-6">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      </CardContent>
    </Card>
  );
}
