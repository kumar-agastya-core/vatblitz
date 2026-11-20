// The Debug tab on client detail: full step-by-step pipeline log of a
// selected run. Polls every 2s while the run is still "running" (log rows
// commit live during the inline pipeline execution), so failures can be
// watched as they happen — and inspected afterwards with the complete
// structured detail (raw Claude response, contact-match trace, PUT payload).
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, OctagonX, Search } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";

import { EmptyState } from "@/components/page-header";
import { RunStatusBadge } from "@/components/status-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";
import { listRunLogs } from "@/lib/runs.functions";
import type { RunWithClient } from "@/lib/types";

export type LogRow = {
  id: string;
  level: string;
  step: string | null;
  voucher_id: string | null;
  message: string;
  detail: unknown;
  created_at: string;
};

/** Derives a live "where exactly are we" summary purely from the same log
 * rows the table below already renders — no extra query, no schema change.
 * Approximate by nature (the pipeline doesn't stamp an explicit progress
 * percentage anywhere), but every number here comes from a real log row
 * that was actually written during this run, not a guess. */
function computeLiveProgress(logs: LogRow[], status: string) {
  if (logs.length === 0) return null;
  const last = logs[logs.length - 1]!;
  const running = status === "running";

  const fetchRow = logs.find((r) => r.step === "fetch_vouchers");
  const detail = fetchRow?.detail;
  const total =
    detail && typeof detail === "object" && "count" in (detail as Record<string, unknown>)
      ? Number((detail as Record<string, unknown>)["count"])
      : null;

  // Each distinct voucher_id that has shown up in the log is (at least)
  // being worked on — since processing is strictly one voucher at a time,
  // "how many distinct vouchers seen so far" doubles as "which voucher
  // ordinal we're currently on".
  const voucherIds = new Set(logs.filter((r) => r.voucher_id).map((r) => r.voucher_id!));
  const currentVoucherOrdinal = voucherIds.size;

  // How long the current step has been running: walk back from the latest
  // row while step + voucher stay the same, and take the earliest of that
  // run's timestamps — that's when we actually entered this step.
  let stepStartedAt = last.created_at;
  for (let i = logs.length - 1; i >= 0; i--) {
    const row = logs[i]!;
    if (row.step !== last.step || row.voucher_id !== last.voucher_id) break;
    stepStartedAt = row.created_at;
  }

  const progressPct =
    !running || !total
      ? running
        ? null
        : 100
      : Math.min(99, Math.round(((currentVoucherOrdinal - 1) / total) * 100));

  return {
    running,
    step: last.step,
    message: last.message,
    voucherId: last.voucher_id,
    stepStartedAt,
    total,
    currentVoucherOrdinal,
    progressPct,
  };
}

function useTicker(enabled: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setTick((n) => n + 1), 1_000);
    return () => clearInterval(id);
  }, [enabled]);
}

const STUCK_THRESHOLD_MS = 90_000;

export function RunLiveProgress({
  logs,
  status,
}: {
  logs: LogRow[];
  status: RunWithClient["status"];
}) {
  const { t } = useT();
  const progress = computeLiveProgress(logs, status);
  useTicker(progress?.running ?? false); // re-render every second so the elapsed-time text ticks

  if (!progress) return null;

  const elapsedMs = Date.now() - new Date(progress.stepStartedAt).getTime();
  const elapsedSec = Math.max(0, Math.round(elapsedMs / 1000));
  const stuck = progress.running && elapsedMs > STUCK_THRESHOLD_MS;
  const stepLabel = progress.step
    ? t(`clientDetail.debug.stepLabels.${progress.step}`)
    : progress.message;

  return (
    <div className="rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium">
          {progress.running && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
          {stepLabel}
        </div>
        <div className="flex items-center gap-2">
          {stuck && (
            <Badge
              variant="outline"
              className="border-amber-500/40 text-amber-600 dark:text-amber-400"
            >
              <AlertTriangle className="mr-1 h-3 w-3" />
              {t("clientDetail.debug.stuck")}
            </Badge>
          )}
          <span className="text-xs text-muted-foreground">
            {progress.running
              ? t("clientDetail.debug.elapsedInStep", { seconds: String(elapsedSec) })
              : t("clientDetail.debug.done")}
          </span>
        </div>
      </div>
      <Progress value={progress.progressPct ?? (progress.running ? 5 : 100)} className="mt-3" />
      <p className="mt-2 text-xs text-muted-foreground">
        {progress.total &&
          `${t("clientDetail.debug.voucherProgress", {
            current: String(progress.currentVoucherOrdinal),
            total: String(progress.total),
          })} — `}
        {progress.message}
      </p>
    </div>
  );
}

type LevelFilter = "all" | "warn" | "error";

function levelClass(level: string): string {
  if (level === "error") return "text-destructive";
  if (level === "warn") return "text-amber-600 dark:text-amber-400";
  return "text-muted-foreground";
}

function LevelDot({ level }: { level: string }) {
  const color =
    level === "error" ? "bg-destructive" : level === "warn" ? "bg-amber-500" : "bg-emerald-500";
  return <span className={`inline-block h-2 w-2 rounded-full ${color}`} />;
}

export function RunDebugLog({ runs }: { runs: RunWithClient[] }) {
  const { t } = useT();
  const fetchLogs = useServerFn(listRunLogs);

  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [levelFilter, setLevelFilter] = useState<LevelFilter>("all");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // Default to the newest run; follow along when a fresh run appears.
  const newestRunId = runs[0]?.id ?? null;
  useEffect(() => {
    if (!selectedRunId || !runs.some((r) => r.id === selectedRunId)) {
      setSelectedRunId(newestRunId);
    }
  }, [newestRunId, runs, selectedRunId]);

  const selectedRun = runs.find((r) => r.id === selectedRunId) ?? null;
  const isRunning = selectedRun?.status === "running";

  const { data: logs } = useQuery({
    queryKey: ["run-logs", selectedRunId],
    queryFn: () => fetchLogs({ data: { runId: selectedRunId! } }),
    enabled: Boolean(selectedRunId),
    refetchInterval: isRunning ? 2_000 : false,
  });

  const filtered = useMemo(() => {
    const all = logs ?? [];
    const q = search.trim().toLowerCase();
    return all.filter((row) => {
      if (levelFilter === "error" && row.level !== "error") return false;
      if (levelFilter === "warn" && row.level !== "warn" && row.level !== "error") return false;
      if (!q) return true;
      const haystack = `${row.step ?? ""} ${row.voucher_id ?? ""} ${row.message} ${
        row.detail ? JSON.stringify(row.detail) : ""
      }`.toLowerCase();
      return haystack.includes(q);
    });
  }, [logs, levelFilter, search]);

  const errorCount = (logs ?? []).filter((l) => l.level === "error").length;
  const warnCount = (logs ?? []).filter((l) => l.level === "warn").length;

  const toggleExpanded = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (runs.length === 0) {
    return (
      <Card>
        <CardContent className="p-0">
          <EmptyState
            title={t("clientDetail.debug.noRuns")}
            description={t("clientDetail.debug.noRunsDescription")}
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">{t("clientDetail.debug.title")}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("clientDetail.debug.description")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isRunning && (
              <Badge
                variant="outline"
                className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
              >
                <span className="mr-1.5 inline-block h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                {t("clientDetail.debug.live")}
              </Badge>
            )}
            <Select value={selectedRunId ?? ""} onValueChange={setSelectedRunId}>
              <SelectTrigger className="w-64">
                <SelectValue placeholder={t("clientDetail.debug.selectRun")} />
              </SelectTrigger>
              <SelectContent>
                {runs.slice(0, 25).map((run) => (
                  <SelectItem key={run.id} value={run.id}>
                    {t("clientDetail.debug.runOptionLabel", {
                      date: formatDateTime(run.started_at),
                      status: run.status,
                    })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {selectedRun && (logs ?? []).length > 0 && (
          <div className="mt-3">
            <RunLiveProgress logs={logs ?? []} status={selectedRun.status} />
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            {(
              [
                ["all", t("clientDetail.debug.filterAll")],
                ["warn", t("clientDetail.debug.filterWarnings")],
                ["error", t("clientDetail.debug.filterErrors")],
              ] as [LevelFilter, string][]
            ).map(([value, label]) => (
              <Button
                key={value}
                size="sm"
                variant={levelFilter === value ? "default" : "outline"}
                onClick={() => setLevelFilter(value)}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="relative max-w-xs flex-1">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-8 pl-8 text-sm"
              placeholder={t("clientDetail.debug.searchPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
            {selectedRun && <RunStatusBadge value={selectedRun.status} />}
            {errorCount > 0 && (
              <span className="flex items-center gap-1 text-destructive">
                <OctagonX className="h-3.5 w-3.5" />
                {t("clientDetail.debug.errorCount", { count: String(errorCount) })}
              </span>
            )}
            {warnCount > 0 && (
              <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                {t("clientDetail.debug.warnCount", { count: String(warnCount) })}
              </span>
            )}
            <span>
              {t("clientDetail.debug.entryCount", {
                shown: String(filtered.length),
                total: String((logs ?? []).length),
              })}
            </span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {(logs ?? []).length === 0 ? (
          <EmptyState
            title={t("clientDetail.debug.noLogs")}
            description={t("clientDetail.debug.noLogsDescription")}
          />
        ) : (
          <div className="max-h-[36rem] overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead className="w-24">{t("clientDetail.debug.colTime")}</TableHead>
                  <TableHead className="w-32">{t("clientDetail.debug.colStep")}</TableHead>
                  <TableHead className="w-24">{t("clientDetail.debug.colVoucher")}</TableHead>
                  <TableHead>{t("clientDetail.debug.colMessage")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((row) => {
                  const hasDetail = row.detail != null;
                  const isOpen = expanded.has(row.id);
                  return (
                    <Fragment key={row.id}>
                      <TableRow
                        className={hasDetail ? "cursor-pointer" : undefined}
                        onClick={hasDetail ? () => toggleExpanded(row.id) : undefined}
                      >
                        <TableCell className="pr-0">
                          <span className="flex items-center gap-1.5">
                            <LevelDot level={row.level} />
                            {hasDetail &&
                              (isOpen ? (
                                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                              ))}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {new Date(row.created_at).toLocaleTimeString("de-DE")}
                        </TableCell>
                        <TableCell>
                          {row.step ? (
                            <Badge variant="outline" className="font-mono text-[11px]">
                              {row.step}
                            </Badge>
                          ) : (
                            "–"
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {row.voucher_id ? row.voucher_id.slice(0, 8) : "–"}
                        </TableCell>
                        <TableCell className={`text-sm ${levelClass(row.level)}`}>
                          {row.message}
                        </TableCell>
                      </TableRow>
                      {hasDetail && isOpen && (
                        <TableRow>
                          <TableCell colSpan={5} className="bg-muted/40 p-0">
                            <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all p-4 font-mono text-xs">
                              {JSON.stringify(row.detail, null, 2)}
                            </pre>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
