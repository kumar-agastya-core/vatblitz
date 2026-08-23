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
import { APP_NAME, EXCEPTION_TYPE_LABELS } from "@/lib/constants";
import {
  listExceptions,
  markExceptionResolved,
  resolveLowConfidence,
  resolveMissingVat,
} from "@/lib/exceptions.functions";
import { formatAge, formatDateTime } from "@/lib/format";
import { rebookItem } from "@/lib/runs.functions";
import type { ExceptionWithRefs } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/exceptions")({
  head: () => ({
    meta: [
      { title: `Ausnahmen — ${APP_NAME}` },
      { name: "description", content: "Ausnahmen-Queue: fehlende USt-IdNr., unsichere Klassifizierung, harte Fehler." },
      { property: "og:title", content: `Ausnahmen — ${APP_NAME}` },
      { property: "og:description", content: "Ausnahmen-Queue: fehlende USt-IdNr., unsichere Klassifizierung, harte Fehler." },
    ],
  }),
  component: ExceptionsPage,
});

function ExceptionsPage() {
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
      toast.success("USt-IdNr. hinterlegt — Ausnahme aufgelöst");
      setVatTarget(null);
      setVatInput("");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Auflösen fehlgeschlagen");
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
      toast.success("Kategorie bestätigt — Ausnahme aufgelöst");
      setConfidenceTarget(null);
      setCategoryChoice("");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Auflösen fehlgeschlagen");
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
        toast.success("Neubuchung angestoßen");
      }
      await runMarkResolved({
        data: { exceptionId: hardTarget.id, note: hardNote || undefined },
      });
      toast.success("Ausnahme geschlossen");
      setHardTarget(null);
      setHardNote("");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Aktion fehlgeschlagen");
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
      <PageHeader
        title="Ausnahmen"
        description="Belege, die manuelle Prüfung brauchen — GoBD-konform protokolliert"
      />

      <div className="mb-4 flex flex-wrap gap-3">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Offen</SelectItem>
            <SelectItem value="resolved">Gelöst</SelectItem>
            <SelectItem value="all">Alle</SelectItem>
          </SelectContent>
        </Select>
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
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder="Typ" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Alle Typen</SelectItem>
            {Object.entries(EXCEPTION_TYPE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : exceptions.length === 0 ? (
        <EmptyState
          title={statusFilter === "open" ? "Keine offenen Ausnahmen" : "Keine Ausnahmen"}
          description={
            statusFilter === "open"
              ? "Alles sauber — die Pipeline läuft ohne manuelle Eingriffe."
              : "Für diesen Filter gibt es keine Einträge."
          }
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Alter</TableHead>
                <TableHead>Mandant</TableHead>
                <TableHead>Typ</TableHead>
                <TableHead>Zusammenfassung</TableHead>
                <TableHead>Status</TableHead>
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
                        {ex.pendingContact.invoice_count_waiting} Beleg(e) warten auf diesen Kontakt
                      </p>
                    )}
                    {ex.resolved_by_note && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Notiz: {ex.resolved_by_note}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    {ex.resolved_at ? (
                      <span className="text-xs text-muted-foreground">
                        Gelöst {formatDateTime(ex.resolved_at)}
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                        Offen
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    {!ex.resolved_at && (
                      <Button size="sm" variant="outline" onClick={() => openResolution(ex)}>
                        Bearbeiten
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
            <DialogTitle>USt-IdNr. nachtragen</DialogTitle>
            <DialogDescription>
              {vatTarget?.summary} — die USt-IdNr. wird am Kontakt hinterlegt und die wartenden
              Belege können gebucht werden.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="vat">USt-IdNr. des Lieferanten</Label>
            <Input
              id="vat"
              value={vatInput}
              onChange={(e) => setVatInput(e.target.value)}
              placeholder="DE123456789"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVatTarget(null)}>
              Abbrechen
            </Button>
            <Button onClick={() => void handleResolveVat()} disabled={!vatInput.trim() || busy}>
              Auflösen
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
            <DialogTitle>Kategorie bestätigen</DialogTitle>
            <DialogDescription>
              {confidenceTarget?.summary} — wähle die korrekte Buchungskategorie.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Buchungskategorie</Label>
            <Select value={categoryChoice} onValueChange={setCategoryChoice}>
              <SelectTrigger>
                <SelectValue placeholder="Kategorie wählen …" />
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
              Abbrechen
            </Button>
            <Button onClick={() => void handleResolveConfidence()} disabled={!categoryChoice || busy}>
              Bestätigen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hard failure resolution */}
      <Dialog open={hardTarget != null} onOpenChange={(open) => !open && setHardTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Harten Fehler bearbeiten</DialogTitle>
            <DialogDescription>{hardTarget?.summary}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="note">Notiz (optional, GoBD-Trail)</Label>
            <Textarea
              id="note"
              value={hardNote}
              onChange={(e) => setHardNote(e.target.value)}
              placeholder="Was wurde unternommen?"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setHardTarget(null)}>
              Abbrechen
            </Button>
            {hardTarget?.reference_id && (
              <Button
                variant="outline"
                onClick={() => void handleResolveHard("rebook")}
                disabled={busy}
              >
                Erneut buchen & schließen
              </Button>
            )}
            <Button onClick={() => void handleResolveHard("resolved")} disabled={busy}>
              Als gelöst markieren
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
