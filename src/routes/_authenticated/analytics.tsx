import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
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
import { formatEur, formatNumber, formatPercent } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/analytics")({
  head: () => ({
    meta: [
      { title: `Auswertung — ${APP_NAME}` },
      { name: "description", content: "Token-Nutzung, KI-Kosten und Cache-Effizienz je Mandant." },
      { property: "og:title", content: `Auswertung — ${APP_NAME}` },
      { property: "og:description", content: "Token-Nutzung, KI-Kosten und Cache-Effizienz je Mandant." },
    ],
  }),
  component: AnalyticsPage,
});

const RANGES = [
  { value: "7", label: "Letzte 7 Tage" },
  { value: "30", label: "Letzte 30 Tage" },
  { value: "90", label: "Letzte 90 Tage" },
] as const;

function AnalyticsPage() {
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
        title="Auswertung"
        description="KI-Kosten und Klassifizierungs-Stufen über alle Mandanten"
        actions={
          <Select value={range} onValueChange={setRange}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGES.map((r) => (
                <SelectItem key={r.value} value={r.value}>
                  {r.label}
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
          title="Noch keine Daten"
          description="Sobald Läufe Belege verarbeiten, erscheinen hier Kosten und Stufen-Statistiken."
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Belege (Zeitraum)" value={formatNumber(data.totalVouchers)} />
            <StatCard label="KI-Kosten gesamt" value={formatEur(data.totalCost)} />
            <StatCard
              label="Ø Kosten pro Beleg"
              value={formatEur(data.totalVouchers > 0 ? data.totalCost / data.totalVouchers : 0)}
            />
            <StatCard
              label="Günstige Stufen (Cache+Gefiltert)"
              value={formatPercent(overallCacheRate)}
            />
          </div>


          <Card className="mt-6">
            <CardHeader>
              <CardTitle className="text-base">Belege pro Tag nach Stufe</CardTitle>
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
                        name === "cache" ? "Cache" : name === "filtered" ? "Gefiltert" : "Erweitert",
                      ]}
                      labelFormatter={(d) => `Tag: ${String(d)}`}
                    />
                    <Bar dataKey="cache" stackId="a" fill="#16a34a" name="cache" />
                    <Bar dataKey="filtered" stackId="a" fill="#2563eb" name="filtered" />
                    <Bar dataKey="wide" stackId="a" fill="#d97706" name="wide" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-green-600" /> Cache
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-blue-600" /> Gefiltert
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm bg-amber-600" /> Erweitert
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="mt-6">
            <CardHeader>
              <CardTitle className="text-base">Kosten je Mandant</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mandant</TableHead>
                    <TableHead className="text-right">Belege</TableHead>
                    <TableHead className="text-right">Cache-Quote</TableHead>
                    <TableHead className="text-right">Ø Kosten/Beleg</TableHead>
                    <TableHead className="text-right">Kosten gesamt</TableHead>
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
