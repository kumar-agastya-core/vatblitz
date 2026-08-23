import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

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
import { formatEur, formatNumber, formatPercent } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";

export const Route = createFileRoute("/_authenticated/analytics")({
  head: () => ({
    meta: [
      { title: `Auswertung — ${APP_NAME}` },
      { name: "description", content: "Token-Nutzung, KI-Kosten und Cache-Effizienz je Mandant." },
      { property: "og:title", content: `Auswertung — ${APP_NAME}` },
      {
        property: "og:description",
        content: "Token-Nutzung, KI-Kosten und Cache-Effizienz je Mandant.",
      },
    ],
  }),
  component: AnalyticsPage,
});

const RANGE_VALUES = ["7", "30", "90"] as const;

function AnalyticsPage() {
  const { t } = useT();
  const fetchAnalytics = useServerFn(getAnalytics);
  const [range, setRange] = useState<string>("30");

  const { from, to } = useMemo(() => {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - Number(range));
    return { from: start.toISOString(), to: end.toISOString() };
  }, [range]);

  const { data, isLoading } = useQuery({
    queryKey: ["analytics", from, to],
    queryFn: () => fetchAnalytics({ data: { from, to } }),
  });

  const overallCacheRate = useMemo(() => {
    if (!data) return null;
    const total = data.byClient.reduce((s, c) => s + c.vouchers, 0);
    if (total === 0) return null;
    const cheap = data.byClient.reduce(
      (s, c) => s + (c.cacheRate != null ? c.cacheRate * c.vouchers : 0),
      0,
    );
    return cheap / total;
  }, [data]);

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
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label={t("analytics.stats.vouchers")}
              value={formatNumber(data.totalVouchers)}
            />
            <StatCard label={t("analytics.stats.totalCost")} value={formatEur(data.totalCost)} />
            <StatCard
              label={t("analytics.stats.avgCost")}
              value={formatEur(data.totalVouchers > 0 ? data.totalCost / data.totalVouchers : 0)}
            />
            <StatCard
              label={t("analytics.stats.cheapTiers")}
              value={formatPercent(overallCacheRate)}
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
                        t(`analytics.tierLabels.${name}`),
                      ]}
                      labelFormatter={(d) => t("analytics.dayLabel", { day: String(d) })}
                    />
                    <Bar dataKey="cache" stackId="a" fill="#16a34a" name="cache" />
                    <Bar dataKey="filtered" stackId="a" fill="#2563eb" name="filtered" />
                    <Bar dataKey="wide" stackId="a" fill="#d97706" name="wide" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-green-600" />{" "}
                  {t("analytics.tierLabels.cache")}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-blue-600" />{" "}
                  {t("analytics.tierLabels.filtered")}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-amber-600" />{" "}
                  {t("analytics.tierLabels.wide")}
                </span>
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
                    <TableHead className="text-right">{t("analytics.table.cacheRate")}</TableHead>
                    <TableHead className="text-right">{t("analytics.table.avgCost")}</TableHead>
                    <TableHead className="text-right">{t("analytics.table.totalCost")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.byClient
                    .slice()
                    .sort((a, b) => b.totalCost - a.totalCost)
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
                        <TableCell className="text-right">{formatNumber(row.vouchers)}</TableCell>
                        <TableCell className="text-right">{formatPercent(row.cacheRate)}</TableCell>
                        <TableCell className="text-right">{formatEur(row.avgCost)}</TableCell>
                        <TableCell className="text-right">{formatEur(row.totalCost)}</TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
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
