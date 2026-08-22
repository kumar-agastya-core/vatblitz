import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { EmptyState, PageHeader } from "@/components/page-header";
import { OutcomeBadge, RunStatusBadge, TierBadge } from "@/components/status-badges";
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
import { APP_NAME, RUN_STATUS_LABELS, OUTCOME_LABELS } from "@/lib/constants";
import { listClients } from "@/lib/clients.functions";
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format";
import { listRunItems, listRuns } from "@/lib/runs.functions";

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

function RunsPage() {
  const fetchRuns = useServerFn(listRuns);
  const fetchItems = useServerFn(listRunItems);
  const fetchClients = useServerFn(listClients);

  const [clientFilter, setClientFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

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
      <PageHeader
        title="Läufe & Belege"
        description="Pipeline-Läufe und die Ergebnisse einzelner Belege"
      />

      <div className="mb-4 flex flex-wrap gap-3">
        <Select value={clientFilter} onValueChange={setClientFilter}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder="Mandant" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Alle Mandanten</SelectItem>
            {(clients ?? []).map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Alle Status</SelectItem>
            {Object.entries(RUN_STATUS_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Tabs defaultValue="runs">
        <TabsList>
          <TabsTrigger value="runs">Läufe</TabsTrigger>
          <TabsTrigger value="items">Belege</TabsTrigger>
        </TabsList>

        <TabsContent value="runs" className="mt-4">
          {runsLoading ? (
            <Skeleton className="h-64 rounded-xl" />
          ) : (runs ?? []).length === 0 ? (
            <EmptyState
              title="Noch keine Läufe"
              description="Starte einen Lauf über die Mandanten-Detailseite."
            />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Gestartet</TableHead>
                    <TableHead>Mandant</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Gefunden</TableHead>
                    <TableHead className="text-right">Gebucht</TableHead>
                    <TableHead className="text-right">Wartend</TableHead>
                    <TableHead className="text-right">Fehler</TableHead>
                    <TableHead className="text-right">Tokens</TableHead>
                    <TableHead className="text-right">Dauer</TableHead>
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
                      <TableCell className="text-right">
                        {formatNumber(run.pdfs_found)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatNumber(run.pdfs_booked)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatNumber(run.pdfs_skipped)}
                      </TableCell>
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
            <EmptyState title="Keine Belege" description="Für diesen Filter gibt es keine Belege." />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Datum</TableHead>
                    <TableHead>Mandant</TableHead>
                    <TableHead>Lieferant</TableHead>
                    <TableHead>Kategorie</TableHead>
                    <TableHead>Stufe</TableHead>
                    <TableHead>Ergebnis</TableHead>
                    <TableHead className="text-right">Betrag</TableHead>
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
                        <OutcomeBadge value={item.outcome} />
                        {item.error_detail ? (
                          <p className="mt-1 max-w-[220px] truncate text-xs text-muted-foreground" title={item.error_detail}>
                            {item.error_detail}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right">
                        {item.total_gross != null
                          ? `${new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(Number(item.total_gross))}`
                          : "–"}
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

void OUTCOME_LABELS;
