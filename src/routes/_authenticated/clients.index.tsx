import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Building2, Plus, Search } from "lucide-react";
import { useState } from "react";

import { EmptyState, PageHeader } from "@/components/page-header";
import { ClientStatusBadge } from "@/components/status-badges";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { APP_NAME } from "@/lib/constants";
import { listClients } from "@/lib/clients.functions";
import { formatDateTime, formatNumber, formatPercent } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";
import { listPendingVoucherCounts } from "@/lib/voucher-count.functions";

export const Route = createFileRoute("/_authenticated/clients/")({
  head: () => ({
    meta: [
      { title: `Mandanten — ${APP_NAME}` },
      { name: "description", content: "Alle Mandanten mit Lexware-Verbindung und Status." },
      { property: "og:title", content: `Mandanten — ${APP_NAME}` },
      { property: "og:description", content: "Alle Mandanten mit Lexware-Verbindung und Status." },
    ],
  }),
  component: ClientsPage,
});

function ClientsPage() {
  const { t } = useT();
  const navigate = useNavigate();
  const fetchClients = useServerFn(listClients);
  const [search, setSearch] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["clients"],
    queryFn: () => fetchClients(),
  });

  const fetchPendingCounts = useServerFn(listPendingVoucherCounts);
  // Safe to fetch every client's live Lexware count at once and refresh it
  // on an interval — Lexware's 2 req/sec cap is per API key (per client's
  // own account), so this is N independent one-request calls, not N calls
  // competing for one shared quota.
  const { data: pendingCounts } = useQuery({
    queryKey: ["pending-voucher-counts"],
    queryFn: () => fetchPendingCounts(),
    refetchInterval: 30_000,
  });

  const filtered = (data ?? []).filter((c) =>
    c.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div>
      <PageHeader
        title={t("clients.title")}
        description={t("clients.description")}
        actions={
          <Button onClick={() => navigate({ to: "/clients/new" })}>
            <Plus className="mr-2 h-4 w-4" /> {t("clients.createButton")}
          </Button>
        }
      />

      <div className="mb-4 relative max-w-sm">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder={t("clients.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {isLoading ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={search ? t("clients.emptyNoMatchesTitle") : t("clients.emptyNoneTitle")}
          description={
            search
              ? t("clients.emptyNoMatchesDescription", { search })
              : t("clients.emptyNoneDescription")
          }
          action={
            !search ? (
              <Button onClick={() => navigate({ to: "/clients/new" })}>
                <Plus className="mr-2 h-4 w-4" /> {t("clients.createButton")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("clients.table.name")}</TableHead>
                <TableHead>{t("clients.table.status")}</TableHead>
                <TableHead className="text-right">{t("clients.table.bookedToday")}</TableHead>
                <TableHead className="text-right">{t("clients.table.cacheRate")}</TableHead>
                <TableHead className="text-right">{t("clients.table.openExceptions")}</TableHead>
                <TableHead className="text-right">{t("clients.table.pendingVouchers")}</TableHead>
                <TableHead>{t("clients.table.lastRun")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((client) => (
                <TableRow
                  key={client.id}
                  className="cursor-pointer"
                  onClick={() => navigate({ to: "/clients/$id", params: { id: client.id } })}
                >
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-muted-foreground" />
                      <span className="font-medium">{client.name}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <ClientStatusBadge value={client.status} />
                  </TableCell>
                  <TableCell className="text-right">{formatNumber(client.bookedToday)}</TableCell>
                  <TableCell className="text-right">{formatPercent(client.cacheHitRate)}</TableCell>
                  <TableCell className="text-right">
                    {client.openExceptions > 0 ? (
                      <span className="font-medium text-amber-600 dark:text-amber-400">
                        {client.openExceptions}
                      </span>
                    ) : (
                      "0"
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {(() => {
                      const pending = pendingCounts?.[client.id];
                      if (!pending) return <span className="text-muted-foreground">–</span>;
                      if (pending.count != null) return formatNumber(pending.count);
                      return (
                        <span
                          className="text-xs text-destructive"
                          title={pending.error ?? undefined}
                        >
                          {t("clients.table.pendingVouchersError")}
                        </span>
                      );
                    })()}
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
  );
}
