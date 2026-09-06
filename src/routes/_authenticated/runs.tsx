import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState, PageHeader } from "@/components/page-header";
import { OutcomeBadge, RunStatusBadge, TierBadge } from "@/components/status-badges";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { APP_NAME } from "@/lib/constants";
import { listClients } from "@/lib/clients.functions";
import { formatDateTime, formatDuration, formatEur, formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";
import { listRunItems, listRuns, resetPermanentlyFailedItem } from "@/lib/runs.functions";

export const Route = createFileRoute("/_authenticated/runs")({
  head: () => ({
    meta: [
      { title: `Läufe — ${APP_NAME}` },
      { name: "description", content: "Pipeline-Läufe und einzelne Beleg-Ergebnisse." },
      { property: "og:title", content: `Läufe — ${APP_NAME}` },
      { property: "og:description", content: "Pipeline-Läufe und einzelne Beleg-Ergebnisse." },
    ],
  }),
  component: RunsPage,
});

const RUN_STATUS_VALUES = ["running", "completed", "completed_with_errors", "failed"] as const;

function RunsPage() {
  const { t } = useT();
  const queryClient = useQueryClient();
  const fetchRuns = useServerFn(listRuns);
  const fetchItems = useServerFn(listRunItems);
  const fetchClients = useServerFn(listClients);
  const resetItem = useServerFn(resetPermanentlyFailedItem);

  const [clientFilter, setClientFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const resetMutation = useMutation({
    mutationFn: async (itemId: string) => {
      const result = await resetItem({ data: { itemId } });
      if (!result.ok) throw new Error("Reset failed");
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["run-items", clientFilter] });
      toast.success(t("runs.toasts.resetDone"));
    },
    onError: () => {
      toast.error(t("runs.toasts.resetFailed"));
    },
  });

  const { data: clients } = useQuery({
    queryKey: ["clients"],
    queryFn: () => fetchClients(),
  });

  const runFilters = {
    ...(clientFilter !== "all" ? { clientId: clientFilter } : {}),
    ...(statusFilter !== "all" ? { status: statusFilter } : {}),
  };

  const { data: runs, isLoading: runsLoading } = useQuery({
    queryKey: ["runs", runFilters],
    queryFn: () => fetchRuns({ data: runFilters }),
  });

  const { data: items, isLoading: itemsLoading } = useQuery({
    queryKey: ["run-items", clientFilter],
    queryFn: () =>
      fetchItems({
        data: clientFilter !== "all" ? { clientId: clientFilter } : {},
      }),
  });

  return (
    <div>
      <PageHeader title={t("runs.title")} description={t("runs.description")} />

      <div className="mb-4 flex flex-wrap gap-3">
        <Select value={clientFilter} onValueChange={setClientFilter}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder={t("runs.clientFilterPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("runs.allClients")}</SelectItem>
            {(clients ?? []).map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder={t("runs.statusFilterPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("runs.allStatuses")}</SelectItem>
            {RUN_STATUS_VALUES.map((value) => (
              <SelectItem key={value} value={value}>
                {t(`constants.runStatus.${value}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Tabs defaultValue="runs">
        <TabsList>
          <TabsTrigger value="runs">{t("runs.tabs.runs")}</TabsTrigger>
          <TabsTrigger value="items">{t("runs.tabs.items")}</TabsTrigger>
        </TabsList>

        <TabsContent value="runs" className="mt-4">
          {runsLoading ? (
            <Skeleton className="h-64 rounded-xl" />
          ) : (runs ?? []).length === 0 ? (
            <EmptyState
              title={t("runs.emptyRunsTitle")}
              description={t("runs.emptyRunsDescription")}
            />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("runs.runsTable.started")}</TableHead>
                    <TableHead>{t("runs.runsTable.client")}</TableHead>
                    <TableHead>{t("runs.runsTable.status")}</TableHead>
                    <TableHead className="text-right">{t("runs.runsTable.found")}</TableHead>
                    <TableHead className="text-right">{t("runs.runsTable.booked")}</TableHead>
                    <TableHead className="text-right">{t("runs.runsTable.waiting")}</TableHead>
                    <TableHead className="text-right">{t("runs.runsTable.failed")}</TableHead>
                    <TableHead className="text-right">{t("runs.runsTable.tokens")}</TableHead>
                    <TableHead className="text-right">{t("runs.runsTable.duration")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(runs ?? []).map((run) => (
                    <TableRow key={run.id}>
                      <TableCell className="text-muted-foreground">
                        {formatDateTime(run.started_at)}
                      </TableCell>
                      <TableCell className="font-medium">{run.clientName}</TableCell>
                      <TableCell>
                        <RunStatusBadge value={run.status} />
                      </TableCell>
                      <TableCell className="text-right">{formatNumber(run.pdfs_found)}</TableCell>
                      <TableCell className="text-right">{formatNumber(run.pdfs_booked)}</TableCell>
                      <TableCell className="text-right">{formatNumber(run.pdfs_skipped)}</TableCell>
                      <TableCell className="text-right">
                        {run.pdfs_failed > 0 ? (
                          <span className="font-medium text-red-600 dark:text-red-400">
                            {run.pdfs_failed}
                          </span>
                        ) : (
                          "0"
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatNumber(run.tokens_used_total)}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">
                        {formatDuration(run.started_at, run.finished_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="items" className="mt-4">
          {itemsLoading ? (
            <Skeleton className="h-64 rounded-xl" />
          ) : (items ?? []).length === 0 ? (
            <EmptyState
              title={t("runs.emptyItemsTitle")}
              description={t("runs.emptyItemsDescription")}
            />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("runs.itemsTable.date")}</TableHead>
                    <TableHead>{t("runs.itemsTable.client")}</TableHead>
                    <TableHead>{t("runs.itemsTable.vendor")}</TableHead>
                    <TableHead>{t("runs.itemsTable.category")}</TableHead>
                    <TableHead>{t("runs.itemsTable.tier")}</TableHead>
                    <TableHead>{t("runs.itemsTable.outcome")}</TableHead>
                    <TableHead className="text-right">{t("runs.itemsTable.amount")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(items ?? []).map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-muted-foreground">
                        {formatDateTime(item.created_at)}
                      </TableCell>
                      <TableCell className="font-medium">{item.clientName}</TableCell>
                      <TableCell>{item.vendor_name_extracted ?? "–"}</TableCell>
                      <TableCell>{item.category_name ?? "–"}</TableCell>
                      <TableCell>
                        <TierBadge value={item.classification_tier} />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <OutcomeBadge value={item.outcome} />
                          {item.outcome === "permanently_failed" && item.voucher_id ? (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={resetMutation.isPending && resetMutation.variables === item.id}
                              onClick={() => resetMutation.mutate(item.id)}
                            >
                              {t("runs.itemsTable.reset")}
                            </Button>
                          ) : null}
                        </div>
                        {item.error_detail ? (
                          <p
                            className="mt-1 max-w-[220px] truncate text-xs text-muted-foreground"
                            title={item.error_detail}
                          >
                            {item.error_detail}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right">
                        {item.total_gross != null ? formatEur(Number(item.total_gross)) : "–"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
