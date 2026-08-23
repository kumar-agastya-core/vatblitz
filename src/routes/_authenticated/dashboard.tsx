import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Building2, Coins, FileCheck2, PlayCircle } from "lucide-react";

import { EmptyState, PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getDashboardData } from "@/lib/dashboard.functions";
import { APP_NAME } from "@/lib/constants";
import { formatNumber, tokensToEur, formatEur } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";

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

function KpiCard({
  title,
  value,
  sub,
  icon: Icon,
}: {
  title: string;
  value: string;
  sub?: string;
  icon: typeof Building2;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold">{value}</div>
        {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title={t("dashboard.kpi.activeClients")}
          value={`${data.activeClients} / ${data.totalClients}`}
          sub={t("dashboard.kpi.activeClientsSub")}
          icon={Building2}
        />
        <KpiCard
          title={t("dashboard.kpi.bookedToday")}
          value={formatNumber(data.bookedToday)}
          sub={t("dashboard.kpi.bookedTodaySub")}
          icon={FileCheck2}
        />
        <KpiCard
          title={t("dashboard.kpi.openExceptions")}
          value={formatNumber(data.openExceptions)}
          sub={t("dashboard.kpi.openExceptionsSub")}
          icon={AlertTriangle}
        />
        <KpiCard
          title={t("dashboard.kpi.tokensToday")}
          value={formatNumber(data.tokensToday)}
          sub={`≈ ${formatEur(tokensToEur(data.tokensToday))}`}
          icon={Coins}
        />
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
                className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 transition-colors hover:bg-accent"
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
