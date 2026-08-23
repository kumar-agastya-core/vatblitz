import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Play, RefreshCcw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { EmptyState, PageHeader } from "@/components/page-header";
import {
  ClientStatusBadge,
  OutcomeBadge,
  RunStatusBadge,
  TierBadge,
  VerifyStatusBadge,
} from "@/components/status-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  deleteClient,
  getCategoryProfile,
  getClientDetail,
  importContacts,
  listContacts,
  listPendingContacts,
  resolvePendingContact,
  saveCategoryProfile,
  setClientStatus,
  updateClientSettings,
} from "@/lib/clients.functions";
import {
  APP_NAME,
  BUSINESS_TYPES,
  LEGAL_FORMS,
  SCHEDULES,
} from "@/lib/constants";
import { replaceCredential, testCredentialNow } from "@/lib/credentials.functions";
import { listExceptions } from "@/lib/exceptions.functions";
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format";
import { listRunItems, listRuns, triggerRun } from "@/lib/runs.functions";

export const Route = createFileRoute("/_authenticated/clients/$id")({
  head: () => ({
    meta: [
      { title: `Mandant — ${APP_NAME}` },
      { name: "description", content: "Mandanten-Detail: Einstellungen, Kategorien, Kontakte, Läufe." },
      { property: "og:title", content: `Mandant — ${APP_NAME}` },
      { property: "og:description", content: "Mandanten-Detail: Einstellungen, Kategorien, Kontakte, Läufe." },
    ],
  }),
  component: ClientDetailPage,
});

function ClientDetailPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const fetchDetail = useServerFn(getClientDetail);
  const fetchProfile = useServerFn(getCategoryProfile);
  const fetchContacts = useServerFn(listContacts);
  const fetchRuns = useServerFn(listRuns);
  const fetchItems = useServerFn(listRunItems);
  const fetchExceptions = useServerFn(listExceptions);
  const fetchPending = useServerFn(listPendingContacts);
  const runUpdateSettings = useServerFn(updateClientSettings);
  const runSetStatus = useServerFn(setClientStatus);
  const runSaveProfile = useServerFn(saveCategoryProfile);
  const runImportContacts = useServerFn(importContacts);
  const runResolvePending = useServerFn(resolvePendingContact);
  const runDelete = useServerFn(deleteClient);
  const runTrigger = useServerFn(triggerRun);
  const runTestConnection = useServerFn(testCredentialNow);
  const runReplaceCredential = useServerFn(replaceCredential);

  const { data: detail, isLoading } = useQuery({
    queryKey: ["client", id],
    queryFn: () => fetchDetail({ data: { id } }),
  });
  const { data: profile } = useQuery({
    queryKey: ["client-profile", id],
    queryFn: () => fetchProfile({ data: { clientId: id } }),
  });
  const { data: contacts } = useQuery({
    queryKey: ["client-contacts", id],
    queryFn: () => fetchContacts({ data: { clientId: id } }),
  });
  const { data: runs } = useQuery({
    queryKey: ["runs", id],
    queryFn: () => fetchRuns({ data: { clientId: id } }),
  });
  const { data: items } = useQuery({
    queryKey: ["run-items", id],
    queryFn: () => fetchItems({ data: { clientId: id } }),
  });
  const { data: exceptions } = useQuery({
    queryKey: ["exceptions", id],
    queryFn: () => fetchExceptions({ data: { clientId: id } }),
  });
  const { data: pending } = useQuery({
    queryKey: ["pending-contacts", id],
    queryFn: () => fetchPending({ data: { clientId: id } }),
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["client", id] }),
      queryClient.invalidateQueries({ queryKey: ["client-profile", id] }),
      queryClient.invalidateQueries({ queryKey: ["client-contacts", id] }),
      queryClient.invalidateQueries({ queryKey: ["runs", id] }),
      queryClient.invalidateQueries({ queryKey: ["run-items", id] }),
      queryClient.invalidateQueries({ queryKey: ["exceptions", id] }),
      queryClient.invalidateQueries({ queryKey: ["pending-contacts", id] }),
    ]);
  };

  const [form, setForm] = useState<{
    name: string;
    legalForm: string;
    businessType: string;
    ownVatId: string;
    ownIbans: string;
    schedule: string;
  } | null>(null);

  useEffect(() => {
    if (detail && !form) {
      setForm({
        name: detail.client.name,
        legalForm: detail.client.legal_form ?? "",
        businessType: detail.client.business_type ?? "",
        ownVatId: detail.client.own_vat_id ?? "",
        ownIbans: detail.client.own_ibans.join(", "),
        schedule: detail.client.automation_schedule,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  const [busy, setBusy] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [keyDialogOpen, setKeyDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [vatInputs, setVatInputs] = useState<Record<string, string>>({});

  const handleSaveSettings = async () => {
    if (!form) return;
    setBusy(true);
    try {
      await runUpdateSettings({
        data: {
          id,
          name: form.name,
          legalForm: form.legalForm,
          businessType: form.businessType,
          ownVatId: form.ownVatId,
          ownIbans: form.ownIbans
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          schedule: form.schedule,
          zuPruefenCategoryId: detail?.client.zu_pruefen_category_id ?? null,
        },
      });
      toast.success("Gespeichert");
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Speichern fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!detail) return;
    const next = detail.client.status === "active" ? ("paused" as const) : ("active" as const);
    setBusy(true);
    try {
      await runSetStatus({ data: { id, status: next } });
      toast.success(next === "active" ? "Mandant aktiviert" : "Mandant pausiert");
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Statuswechsel fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerRun = async () => {
    setBusy(true);
    try {
      const result = await runTrigger({ data: { clientId: id } });
      toast.success(`Lauf gestartet (${result.id.slice(0, 8)}…)`);
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Lauf konnte nicht gestartet werden");
    } finally {
      setBusy(false);
    }
  };

  const handleImportContacts = async () => {
    setBusy(true);
    try {
      const result = await runImportContacts({ data: { clientId: id } });
      toast.success(`${result.imported} Kontakte importiert`);
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Import fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  const handleResolveVat = async (pendingId: string) => {
    const vatId = (vatInputs[pendingId] ?? "").trim();
    if (!vatId) return;
    try {
      await runResolvePending({ data: { pendingContactId: pendingId, vatId } });
      toast.success("USt-IdNr. hinterlegt — Kontakt aufgelöst");
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Auflösen fehlgeschlagen");
    }
  };

  const handleTestConnection = async () => {
    setBusy(true);
    try {
      const result = await runTestConnection({ data: { clientId: id } });
      if (result.ok) {
        toast.success(result.companyName ? `Verbindung OK — ${result.companyName}` : "Verbindung OK");
      } else {
        toast.error(result.error ?? "Verbindung fehlgeschlagen");
      }
      await invalidateAll();
    } finally {
      setBusy(false);
    }
  };

  const handleReplaceKey = async () => {
    if (!newKey) return;
    setBusy(true);
    try {
      await runReplaceCredential({ data: { clientId: id, apiKey: newKey } });
      toast.success("API-Schlüssel aktualisiert und geprüft");
      setNewKey("");
      setKeyDialogOpen(false);
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Schlüssel fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!detail || deleteConfirm !== detail.client.name) return;
    setBusy(true);
    try {
      await runDelete({ data: { id, confirmName: deleteConfirm } });
      toast.success("Mandant gelöscht");
      await navigate({ to: "/clients" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Löschen fehlgeschlagen");
      setBusy(false);
    }
  };

  if (isLoading || !detail) {
    return <div className="text-sm text-muted-foreground">Lade Mandant …</div>;
  }

  const { client, credential } = detail;
  const profileCategories = profile?.categories ?? [];
  const enabledIds = profile?.enabledCategoryIds ?? [];
  const contactRows = contacts ?? [];
  const pendingRows = pending ?? [];

  return (
    <div>
      <PageHeader
        title={client.name}
        description={`${client.legal_form ?? "—"} · ${BUSINESS_TYPES.find((t) => t.value === client.business_type)?.label ?? "—"}`}
        actions={
          <div className="flex items-center gap-2">
            <ClientStatusBadge value={client.status} />
            <Button variant="outline" onClick={() => void handleTriggerRun()} disabled={busy}>
              <Play className="mr-2 h-4 w-4" /> Lauf starten
            </Button>
            <Button variant="outline" onClick={() => void handleToggleStatus()} disabled={busy}>
              {client.status === "active" ? "Pausieren" : "Aktivieren"}
            </Button>
          </div>
        }
      />

      <Tabs defaultValue="settings">
        <TabsList>
          <TabsTrigger value="settings">Einstellungen</TabsTrigger>
          <TabsTrigger value="categories">
            Kategorien{enabledIds.length > 0 ? ` (${enabledIds.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="contacts">
            Kontakte{pendingRows.length > 0 ? ` (${pendingRows.length} offen)` : ""}
          </TabsTrigger>
          <TabsTrigger value="runs">Läufe</TabsTrigger>
        </TabsList>

        <TabsContent value="settings" className="mt-4 space-y-4">
          {form && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Stammdaten</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Name</Label>
                    <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  </div>
                  <div className="space-y-2">
                    <Label>Rechtsform</Label>
                    <Select value={form.legalForm} onValueChange={(v) => setForm({ ...form, legalForm: v })}>
                      <SelectTrigger>
                        <SelectValue placeholder="Wählen …" />
                      </SelectTrigger>
                      <SelectContent>
                        {LEGAL_FORMS.map((f) => (
                          <SelectItem key={f} value={f}>
                            {f}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Geschäftstyp</Label>
                    <Select
                      value={form.businessType}
                      onValueChange={(v) => setForm({ ...form, businessType: v })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Wählen …" />
                      </SelectTrigger>
                      <SelectContent>
                        {BUSINESS_TYPES.map((t) => (
                          <SelectItem key={t.value} value={t.value}>
                            {t.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Automatisierung</Label>
                    <Select value={form.schedule} onValueChange={(v) => setForm({ ...form, schedule: v })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SCHEDULES.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {s.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Eigene USt-IdNr.</Label>
                    <Input
                      value={form.ownVatId}
                      onChange={(e) => setForm({ ...form, ownVatId: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Eigene IBANs (kommagetrennt)</Label>
                    <Input
                      value={form.ownIbans}
                      onChange={(e) => setForm({ ...form, ownIbans: e.target.value })}
                    />
                  </div>
                </div>
                <Button onClick={() => void handleSaveSettings()} disabled={busy}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Speichern
                </Button>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Lexware-Verbindung</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <code className="rounded bg-muted px-2 py-1">
                  {credential?.maskedKey ?? "Kein Schlüssel hinterlegt"}
                </code>
                {credential && <VerifyStatusBadge value={credential.last_verify_status} />}
                {credential?.last_verified_at && (
                  <span className="text-muted-foreground">
                    Geprüft {formatDateTime(credential.last_verified_at)}
                  </span>
                )}
              </div>
              {credential?.last_verify_error && (
                <p className="text-sm text-red-600 dark:text-red-400">
                  {credential.last_verify_error}
                </p>
              )}
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => void handleTestConnection()} disabled={busy}>
                  <RefreshCcw className="mr-2 h-4 w-4" /> Verbindung testen
                </Button>
                <Button variant="outline" size="sm" onClick={() => setKeyDialogOpen(true)}>
                  API-Schlüssel ersetzen
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="border-destructive/40">
            <CardHeader>
              <CardTitle className="text-base text-destructive">Gefahrenzone</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-3 text-sm text-muted-foreground">
                Löscht den Mandanten inkl. aller Läufe, Ausnahmen und Zugangsdaten.
              </p>
              <Button variant="destructive" size="sm" onClick={() => setDeleteDialogOpen(true)}>
                <Trash2 className="mr-2 h-4 w-4" /> Mandant löschen
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="categories" className="mt-4">
          <CategoryEditor
            categories={profileCategories}
            enabledIds={enabledIds}
            onSave={async (ids) => {
              await runSaveProfile({ data: { clientId: id, categoryIds: ids } });
              toast.success("Kategorien gespeichert");
              await invalidateAll();
            }}
          />
        </TabsContent>

        <TabsContent value="contacts" className="mt-4 space-y-4">
          {pendingRows.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Wartende Kontakte ({pendingRows.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {pendingRows.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3"
                  >
                    <div className="flex-1">
                      <p className="text-sm font-medium">{p.vendor_name_extracted}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.invoice_count_waiting} Beleg(e) warten · seit{" "}
                        {formatDateTime(p.first_seen_at)}
                      </p>
                    </div>
                    <Input
                      placeholder="USt-IdNr. (DE…)"
                      className="w-44"
                      value={vatInputs[p.id] ?? ""}
                      onChange={(e) =>
                        setVatInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!(vatInputs[p.id] ?? "").trim()}
                      onClick={() => void handleResolveVat(p.id)}
                    >
                      Auflösen
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Kontakte ({contactRows.length})</CardTitle>
              <Button variant="outline" size="sm" onClick={() => void handleImportContacts()} disabled={busy}>
                <RefreshCcw className="mr-2 h-4 w-4" /> Aus Lexware importieren
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {contactRows.length === 0 ? (
                <EmptyState
                  title="Keine Kontakte"
                  description="Importiere Lieferanten-Kontakte aus Lexware."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>USt-IdNr.</TableHead>
                      <TableHead>Rolle</TableHead>
                      <TableHead>Quelle</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {contactRows.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell className="font-medium">{c.name}</TableCell>
                        <TableCell>
                          {c.vat_id ?? (
                            <span className="text-amber-600 dark:text-amber-400">fehlt</span>
                          )}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {c.role_vendor && c.role_customer
                            ? "Lieferant & Kunde"
                            : c.role_vendor
                              ? "Lieferant"
                              : "Kunde"}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-xs">
                            {c.source}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="runs" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Letzte Läufe</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(runs ?? []).length === 0 ? (
                <EmptyState title="Noch keine Läufe" description="Starte den ersten Lauf oben rechts." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Gestartet</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Gefunden</TableHead>
                      <TableHead className="text-right">Gebucht</TableHead>
                      <TableHead className="text-right">Wartend</TableHead>
                      <TableHead className="text-right">Fehler</TableHead>
                      <TableHead className="text-right">Dauer</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(runs ?? []).slice(0, 15).map((run) => (
                      <TableRow key={run.id}>
                        <TableCell className="text-muted-foreground">
                          {formatDateTime(run.started_at)}
                        </TableCell>
                        <TableCell>
                          <RunStatusBadge value={run.status} />
                        </TableCell>
                        <TableCell className="text-right">{formatNumber(run.pdfs_found)}</TableCell>
                        <TableCell className="text-right">{formatNumber(run.pdfs_booked)}</TableCell>
                        <TableCell className="text-right">{formatNumber(run.pdfs_skipped)}</TableCell>
                        <TableCell className="text-right">{run.pdfs_failed}</TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {formatDuration(run.started_at, run.finished_at)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Letzte Belege</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(items ?? []).length === 0 ? (
                <EmptyState title="Keine Belege" description="Noch keine Belege verarbeitet." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Datum</TableHead>
                      <TableHead>Lieferant</TableHead>
                      <TableHead>Kategorie</TableHead>
                      <TableHead>Stufe</TableHead>
                      <TableHead>Ergebnis</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(items ?? []).slice(0, 20).map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="text-muted-foreground">
                          {formatDateTime(item.created_at)}
                        </TableCell>
                        <TableCell>{item.vendor_name_extracted ?? "–"}</TableCell>
                        <TableCell>{item.category_name ?? "–"}</TableCell>
                        <TableCell>
                          <TierBadge value={item.classification_tier} />
                        </TableCell>
                        <TableCell>
                          <OutcomeBadge value={item.outcome} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {(exceptions?.length ?? 0) > 0 && (
            <p className="text-sm text-muted-foreground">
              {exceptions!.length} offene Ausnahmen für diesen Mandanten —{" "}
              <a href="/exceptions" className="text-primary underline">
                zur Ausnahmen-Seite
              </a>
            </p>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={keyDialogOpen} onOpenChange={setKeyDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>API-Schlüssel ersetzen</DialogTitle>
            <DialogDescription>
              Der neue Schlüssel wird gegen Lexware geprüft, verschlüsselt gespeichert und ersetzt den alten.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="newKey">Neuer Lexware API-Schlüssel</Label>
            <Input
              id="newKey"
              type="password"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setKeyDialogOpen(false)}>
              Abbrechen
            </Button>
            <Button onClick={() => void handleReplaceKey()} disabled={!newKey || busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Prüfen & speichern
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mandant endgültig löschen?</DialogTitle>
            <DialogDescription>
              Tippe zur Bestätigung den Namen „{client.name}“.
            </DialogDescription>
          </DialogHeader>
          <Input value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              Abbrechen
            </Button>
            <Button
              variant="destructive"
              disabled={deleteConfirm !== client.name || busy}
              onClick={() => void handleDelete()}
            >
              Endgültig löschen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CategoryEditor({
  categories,
  enabledIds,
  onSave,
}: {
  categories: Array<{ id: string; name: string; group_name: string; usageThisMonth?: number }>;
  enabledIds: string[];
  onSave: (ids: string[]) => Promise<void>;
}) {
  const [selected, setSelected] = useState<string[]>(enabledIds);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSelected(enabledIds);
  }, [enabledIds]);

  if (categories.length === 0) {
    return (
      <EmptyState
        title="Keine Kategorien verfügbar"
        description="Synchronisiere zuerst die Buchungskategorien auf der Kategorien-Seite."
      />
    );
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="max-h-[28rem] space-y-1 overflow-y-auto pr-2">
          {categories.map((cat) => (
            <label
              key={cat.id}
              className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 hover:bg-accent"
            >
              <Checkbox
                checked={selected.includes(cat.id)}
                onCheckedChange={(checked) =>
                  setSelected((prev) =>
                    checked === true ? [...prev, cat.id] : prev.filter((id) => id !== cat.id),
                  )
                }
              />
              <span className="flex-1 text-sm">{cat.name}</span>
              {(cat.usageThisMonth ?? 0) > 0 && (
                <span className="text-xs text-muted-foreground">
                  {cat.usageThisMonth}× diesen Monat
                </span>
              )}
              <Badge variant="outline" className="text-xs">
                {cat.group_name}
              </Badge>
            </label>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between">
          <p className="text-xs text-muted-foreground">{selected.length} ausgewählt</p>
          <Button
            size="sm"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(selected);
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Speichern
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
