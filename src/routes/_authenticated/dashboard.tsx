import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Building2, Coins, FileCheck2, PlayCircle } from "lucide-react";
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

import { ClientStatusBadge } from "@/components/status-badges";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getDashboardData } from "@/lib/dashboard.functions";
import { listClients } from "@/lib/clients.functions";
import { APP_NAME } from "@/lib/constants";
import { formatDate, formatDateTime, formatNumber, formatUsd } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";

// How many clients the dashboard's overview table shows before pointing to
// the full /clients list — this is a glance surface, not a replacement for it.
const OVERVIEW_ROW_LIMIT = 8;

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: `Dashboard — ${APP_NAME}` },
      { name: "description", content: "Überblick über Mandanten, Buchungsläufe und Ausnahmen." },
      { property: "og:title", content: `Dashboard — ${APP_NAME}` },
      {
        property: "og:description",
        content: "Überblick über Mandanten, Buchungsläufe und Ausnahmen.",
      },
    ],
  }),
  component: DashboardPage,
});

// Matches PlainAdmin's own "icon-card" composition (assets/scss/cards/_cards.scss):
// a 46px rounded colored icon badge (bg at 10% opacity, solid icon color) to
// the left of a stacked label/value/trend column — not the generic
// icon-in-header-corner card this replaced.
const KPI_TONES = {
  primary: "bg-primary/10 text-primary",
  success: "bg-success/10 text-success",
  orange: "bg-orange/10 text-orange",
  purple: "bg-purple/10 text-purple",
} as const;

function KpiCard({
  title,
  value,
  sub,
  icon: Icon,
  tone,
}: {
  title: string;
  value: string;
  sub?: string;
  icon: typeof Building2;
  tone: keyof typeof KPI_TONES;
}) {
  return (
    <Card className="card-interactive">
      <CardContent className="flex items-center gap-5 p-6">
        <div
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${KPI_TONES[tone]}`}
        >
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{title}</p>
          <p className="mt-1 text-2xl font-bold tracking-tight">{value}</p>
          {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}

function DashboardPage() {
  const { t } = useT();
  const fetchDashboard = useServerFn(getDashboardData);
  const { data, isLoading } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => fetchDashboard(),
  });

  const fetchClients = useServerFn(listClients);
  // Reuses the same per-client stats already computed for the /clients
  // list (booked-today, open exceptions, last run) — no live Lexware
  // calls here, so this is safe to show for every client at once.
  const { data: clients } = useQuery({
    queryKey: ["clients"],
    queryFn: () => fetchClients(),
  });

  if (isLoading || !data) {
    return (
      <div>
        <PageHeader title={t("dashboard.title")} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={t("dashboard.title")} description={t("dashboard.description")} />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-gradient-to-br from-primary/10 via-accent/40 to-transparent p-6">
        <div>
          <p className="text-lg font-bold tracking-tight">{t("dashboard.heroGreeting")}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {APP_NAME} · {data.activeClients}/{data.totalClients} {t("dashboard.kpi.activeClientsSub")}
          </p>
        </div>
        <Link
          to="/clients"
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-transform duration-150 hover:scale-[1.03] hover:shadow-md"
        >
          <Building2 className="h-4 w-4" />
          {t("dashboard.heroCta")}
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title={t("dashboard.kpi.activeClients")}
          value={`${data.activeClients} / ${data.totalClients}`}
          sub={t("dashboard.kpi.activeClientsSub")}
          icon={Building2}
          tone="primary"
        />
        <KpiCard
          title={t("dashboard.kpi.bookedToday")}
          value={formatNumber(data.bookedToday)}
          sub={t("dashboard.kpi.bookedTodaySub")}
          icon={FileCheck2}
          tone="success"
        />
        <KpiCard
          title={t("dashboard.kpi.openExceptions")}
          value={formatNumber(data.openExceptions)}
          sub={t("dashboard.kpi.openExceptionsSub")}
          icon={AlertTriangle}
          tone="orange"
        />
        <KpiCard
          title={t("dashboard.kpi.tokensToday")}
          value={formatNumber(data.tokensToday)}
          sub={
            data.tokensTodayCostUsd > 0 || data.tokensTodayFullyPriced
              ? `${data.tokensTodayFullyPriced ? "" : "≥ "}${formatUsd(data.tokensTodayCostUsd)}`
              : t("dashboard.kpi.tokensTodayNoPricing")
          }
          icon={Coins}
          tone="purple"
        />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card className="card-interactive">
          <CardHeader>
            <CardTitle className="text-base">{t("dashboard.trendChartTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.dailyBooked}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`}
                    className="text-xs"
                  />
                  <YAxis allowDecimals={false} className="text-xs" />
                  <Tooltip
                    formatter={(value: number | string) => [
                      formatNumber(Number(value)),
                      t("dashboard.trendChartSeries"),
                    ]}
                    labelFormatter={(d) => formatDate(String(d))}
                  />
                  <Line
                    type="monotone"
                    dataKey="booked"
                    stroke="var(--color-primary)"
                    strokeWidth={2.5}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card className="card-interactive">
          <CardHeader>
            <CardTitle className="text-base">{t("dashboard.byClientChartTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            {!clients || clients.every((c) => c.bookedToday === 0) ? (
              <EmptyState
                title={t("dashboard.byClientChartEmptyTitle")}
                description={t("dashboard.byClientChartEmptyDescription")}
              />
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={clients
                      .slice()
                      .sort((a, b) => b.bookedToday - a.bookedToday)
                      .slice(0, OVERVIEW_ROW_LIMIT)}
                  >
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis
                      dataKey="name"
                      tickFormatter={(name: string) =>
                        name.length > 10 ? `${name.slice(0, 9)}…` : name
                      }
                      className="text-xs"
                    />
                    <YAxis allowDecimals={false} className="text-xs" />
                    <Tooltip
                      formatter={(value: number | string) => [
                        formatNumber(Number(value)),
                        t("dashboard.byClientChartSeries"),
                      ]}
                    />
                    <Bar dataKey="bookedToday" fill="var(--color-primary)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">{t("dashboard.overviewHeading")}</h2>
          <Link to="/clients" className="text-xs font-medium text-primary hover:underline">
            {t("dashboard.overviewViewAll")}
          </Link>
        </div>
        {!clients || clients.length === 0 ? (
          <EmptyState
            title={t("dashboard.overviewEmptyTitle")}
            description={t("dashboard.overviewEmptyDescription")}
          />
        ) : (
          <Card className="card-interactive">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("clients.table.name")}</TableHead>
                  <TableHead>{t("clients.table.status")}</TableHead>
                  <TableHead className="text-right">{t("clients.table.bookedToday")}</TableHead>
                  <TableHead className="text-right">{t("clients.table.openExceptions")}</TableHead>
                  <TableHead>{t("clients.table.lastRun")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {clients.slice(0, OVERVIEW_ROW_LIMIT).map((client) => (
                  <TableRow key={client.id}>
                    <TableCell>
                      <Link
                        to="/clients/$id"
                        params={{ id: client.id }}
                        className="font-medium hover:underline"
                      >
                        {client.name}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <ClientStatusBadge value={client.status} />
                    </TableCell>
                    <TableCell className="text-right">{formatNumber(client.bookedToday)}</TableCell>
                    <TableCell className="text-right">
                      {client.openExceptions > 0 ? (
                        <span className="font-medium text-amber-600 dark:text-amber-400">
                          {client.openExceptions}
                        </span>
                      ) : (
                        "0"
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDateTime(client.lastRunAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </div>

      <div className="mt-6">
        <h2 className="mb-3 text-sm font-semibold">{t("dashboard.attentionHeading")}</h2>
        {data.attention.length === 0 ? (
          <EmptyState
            title={t("dashboard.allGoodTitle")}
            description={t("dashboard.allGoodDescription")}
          />
        ) : (
          <div className="space-y-2">
            {data.attention.map((item, idx) => (
              <Link
                key={`${item.clientId}-${idx}`}
                to="/clients/$id"
                params={{ id: item.clientId }}
                className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 transition-all duration-150 hover:translate-x-0.5 hover:bg-accent hover:shadow-sm"
              >
                {item.kind === "failed_run" ? (
                  <PlayCircle className="h-4 w-4 text-red-500" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{item.clientName}</p>
                  <p className="truncate text-xs text-muted-foreground">{item.detail}</p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
