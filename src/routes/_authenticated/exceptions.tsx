import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState, PageHeader } from "@/components/page-header";
import { ExceptionTypeBadge } from "@/components/status-badges";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Textarea } from "@/components/ui/textarea";
import { listCategories } from "@/lib/categories.functions";
import { listClients } from "@/lib/clients.functions";
import { APP_NAME } from "@/lib/constants";
import {
  listExceptions,
  markExceptionResolved,
  resolveLowConfidence,
  resolveMissingVat,
} from "@/lib/exceptions.functions";
import { formatAge, formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";
import { rebookItem } from "@/lib/runs.functions";
import type { ExceptionWithRefs } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/exceptions")({
  head: () => ({
    meta: [
      { title: `Ausnahmen — ${APP_NAME}` },
      {
        name: "description",
        content: "Ausnahmen-Queue: fehlende USt-IdNr., unsichere Klassifizierung, harte Fehler.",
      },
      { property: "og:title", content: `Ausnahmen — ${APP_NAME}` },
      {
        property: "og:description",
        content: "Ausnahmen-Queue: fehlende USt-IdNr., unsichere Klassifizierung, harte Fehler.",
      },
    ],
  }),
  component: ExceptionsPage,
});

const EXCEPTION_TYPE_VALUES = ["missing_vat_id", "low_confidence", "hard_failure"] as const;

function ExceptionsPage() {
  const { t } = useT();
  const queryClient = useQueryClient();
  const fetchExceptions = useServerFn(listExceptions);
  const fetchClients = useServerFn(listClients);
  const fetchCategories = useServerFn(listCategories);
  const runResolveVat = useServerFn(resolveMissingVat);
  const runResolveConfidence = useServerFn(resolveLowConfidence);
  const runMarkResolved = useServerFn(markExceptionResolved);
  const runRebook = useServerFn(rebookItem);

  const [statusFilter, setStatusFilter] = useState<string>("open");
  const [clientFilter, setClientFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");

  const [vatTarget, setVatTarget] = useState<ExceptionWithRefs | null>(null);
  const [vatInput, setVatInput] = useState("");
  const [confidenceTarget, setConfidenceTarget] = useState<ExceptionWithRefs | null>(null);
  const [categoryChoice, setCategoryChoice] = useState("");
  const [hardTarget, setHardTarget] = useState<ExceptionWithRefs | null>(null);
  const [hardNote, setHardNote] = useState("");
  const [busy, setBusy] = useState(false);

  const queryInput = {
    ...(clientFilter !== "all" ? { clientId: clientFilter } : {}),
    ...(typeFilter !== "all" ? { type: typeFilter } : {}),
    includeResolved: statusFilter !== "open",
    order: "oldest" as const,
  };

  const { data: exceptionsRaw, isLoading } = useQuery({
    queryKey: ["exceptions", queryInput],
    queryFn: () => fetchExceptions({ data: queryInput }),
  });
  const { data: clients } = useQuery({
    queryKey: ["clients"],
    queryFn: () => fetchClients(),
  });
  const { data: categoryData } = useQuery({
    queryKey: ["all-categories"],
    queryFn: () => fetchCategories(),
  });

  const exceptions = (exceptionsRaw ?? []).filter((ex) =>
    statusFilter === "resolved" ? ex.resolved_at != null : true,
  );

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["exceptions"] });
    await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const handleResolveVat = async () => {
    if (!vatTarget || !vatInput.trim()) return;
    setBusy(true);
    try {
      await runResolveVat({
        data: { exceptionId: vatTarget.id, vatId: vatInput.trim() },
      });
      toast.success(t("exceptions.toasts.vatResolved"));
      setVatTarget(null);
      setVatInput("");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("exceptions.toasts.resolveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleResolveConfidence = async () => {
    if (!confidenceTarget || !categoryChoice) return;
    setBusy(true);
    try {
      await runResolveConfidence({
        data: { exceptionId: confidenceTarget.id, categoryId: categoryChoice },
      });
      toast.success(t("exceptions.toasts.categoryResolved"));
      setConfidenceTarget(null);
      setCategoryChoice("");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("exceptions.toasts.resolveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleResolveHard = async (action: "resolved" | "rebook") => {
    if (!hardTarget) return;
    setBusy(true);
    try {
      if (action === "rebook" && hardTarget.reference_id) {
        await runRebook({ data: { itemId: hardTarget.reference_id } });
        toast.success(t("exceptions.toasts.rebooked"));
      }
      await runMarkResolved({
        data: { exceptionId: hardTarget.id, note: hardNote || undefined },
      });
      toast.success(t("exceptions.toasts.exceptionClosed"));
      setHardTarget(null);
      setHardNote("");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("exceptions.toasts.actionFailed"));
    } finally {
      setBusy(false);
    }
  };

  const openResolution = (ex: ExceptionWithRefs) => {
    if (ex.type === "missing_vat_id") {
      setVatInput("");
      setVatTarget(ex);
    } else if (ex.type === "low_confidence") {
      setCategoryChoice("");
      setConfidenceTarget(ex);
    } else {
      setHardNote("");
      setHardTarget(ex);
    }
  };

  return (
    <div>
      <PageHeader title={t("exceptions.title")} description={t("exceptions.description")} />

      <div className="mb-4 flex flex-wrap gap-3">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">{t("exceptions.statusFilter.open")}</SelectItem>
            <SelectItem value="resolved">{t("exceptions.statusFilter.resolved")}</SelectItem>
            <SelectItem value="all">{t("exceptions.statusFilter.all")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={clientFilter} onValueChange={setClientFilter}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder={t("exceptions.clientFilterPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("exceptions.allClients")}</SelectItem>
            {(clients ?? []).map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder={t("exceptions.typeFilterPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("exceptions.allTypes")}</SelectItem>
            {EXCEPTION_TYPE_VALUES.map((value) => (
              <SelectItem key={value} value={value}>
                {t(`constants.exceptionType.${value}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : exceptions.length === 0 ? (
        <EmptyState
          title={
            statusFilter === "open"
              ? t("exceptions.emptyOpenTitle")
              : t("exceptions.emptyOtherTitle")
          }
          description={
            statusFilter === "open"
              ? t("exceptions.emptyOpenDescription")
              : t("exceptions.emptyOtherDescription")
          }
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("exceptions.table.age")}</TableHead>
                <TableHead>{t("exceptions.table.client")}</TableHead>
                <TableHead>{t("exceptions.table.type")}</TableHead>
                <TableHead>{t("exceptions.table.summary")}</TableHead>
                <TableHead>{t("exceptions.table.status")}</TableHead>
                <TableHead className="w-28" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {exceptions.map((ex) => (
                <TableRow key={ex.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {formatAge(ex.created_at)}
                  </TableCell>
                  <TableCell>
                    <Link
                      to="/clients/$id"
                      params={{ id: ex.client_id }}
                      className="font-medium text-primary hover:underline"
                    >
                      {ex.clientName}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <ExceptionTypeBadge value={ex.type} />
                  </TableCell>
                  <TableCell className="max-w-md">
                    <span className="line-clamp-2 text-sm">{ex.summary}</span>
                    {ex.pendingContact && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("exceptions.pendingContactNotice", {
                          count: ex.pendingContact.invoice_count_waiting,
                        })}
                      </p>
                    )}
                    {ex.resolved_by_note && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("exceptions.noteLabel", { note: ex.resolved_by_note })}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    {ex.resolved_at ? (
                      <span className="text-xs text-muted-foreground">
                        {t("exceptions.resolvedAt", { date: formatDateTime(ex.resolved_at) })}
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                        {t("exceptions.openBadge")}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    {!ex.resolved_at && (
                      <Button size="sm" variant="outline" onClick={() => openResolution(ex)}>
                        {t("exceptions.editButton")}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Missing VAT resolution */}
      <Dialog open={vatTarget != null} onOpenChange={(open) => !open && setVatTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("exceptions.dialogs.vat.title")}</DialogTitle>
            <DialogDescription className="whitespace-pre-wrap break-all text-left">
              {t("exceptions.dialogs.vat.description", { summary: vatTarget?.summary ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="vat">{t("exceptions.dialogs.vat.label")}</Label>
            <Input
              id="vat"
              value={vatInput}
              onChange={(e) => setVatInput(e.target.value)}
              placeholder={t("exceptions.dialogs.vat.placeholder")}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVatTarget(null)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={() => void handleResolveVat()} disabled={!vatInput.trim() || busy}>
              {t("exceptions.dialogs.vat.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Low confidence resolution */}
      <Dialog
        open={confidenceTarget != null}
        onOpenChange={(open) => !open && setConfidenceTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("exceptions.dialogs.confidence.title")}</DialogTitle>
            <DialogDescription className="whitespace-pre-wrap break-all text-left">
              {t("exceptions.dialogs.confidence.description", {
                summary: confidenceTarget?.summary ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>{t("exceptions.dialogs.confidence.label")}</Label>
            <Select value={categoryChoice} onValueChange={setCategoryChoice}>
              <SelectTrigger>
                <SelectValue placeholder={t("exceptions.dialogs.confidence.placeholder")} />
              </SelectTrigger>
              <SelectContent>
                {(categoryData?.categories ?? []).map((cat) => (
                  <SelectItem key={cat.id} value={cat.id}>
                    {cat.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfidenceTarget(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              onClick={() => void handleResolveConfidence()}
              disabled={!categoryChoice || busy}
            >
              {t("exceptions.dialogs.confidence.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hard failure resolution */}
      <Dialog open={hardTarget != null} onOpenChange={(open) => !open && setHardTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("exceptions.dialogs.hard.title")}</DialogTitle>
            <DialogDescription className="whitespace-pre-wrap break-all text-left">
              {hardTarget?.summary}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="note">{t("exceptions.dialogs.hard.noteLabel")}</Label>
            <Textarea
              id="note"
              value={hardNote}
              onChange={(e) => setHardNote(e.target.value)}
              placeholder={t("exceptions.dialogs.hard.notePlaceholder")}
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setHardTarget(null)}>
              {t("common.cancel")}
            </Button>
            {hardTarget?.reference_id && (
              <Button
                variant="outline"
                onClick={() => void handleResolveHard("rebook")}
                disabled={busy}
              >
                {t("exceptions.dialogs.hard.rebookAndClose")}
              </Button>
            )}
            <Button onClick={() => void handleResolveHard("resolved")} disabled={busy}>
              {t("exceptions.dialogs.hard.markResolved")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
