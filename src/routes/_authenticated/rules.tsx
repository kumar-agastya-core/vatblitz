import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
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
import { listClients } from "@/lib/clients.functions";
import { APP_NAME } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import { createRule, deleteRule, listRules, updateRule } from "@/lib/rules.functions";
import type { RuleWithClient } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/rules")({
  head: () => ({
    meta: [
      { title: `Lieferanten-Regeln — ${APP_NAME}` },
      { name: "description", content: "Regelwerk für wiederkehrende Lieferanten und Buchungsfälle." },
      { property: "og:title", content: `Lieferanten-Regeln — ${APP_NAME}` },
      { property: "og:description", content: "Regelwerk für wiederkehrende Lieferanten und Buchungsfälle." },
    ],
  }),
  component: RulesPage,
});

function RulesPage() {
  const queryClient = useQueryClient();
  const fetchRules = useServerFn(listRules);
  const fetchClients = useServerFn(listClients);
  const runCreate = useServerFn(createRule);
  const runUpdate = useServerFn(updateRule);
  const runDelete = useServerFn(deleteRule);

  const [clientFilter, setClientFilter] = useState("all");
  const [editTarget, setEditTarget] = useState<RuleWithClient | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RuleWithClient | null>(null);

  const [formClientId, setFormClientId] = useState<string>("global");
  const [formVendorMatch, setFormVendorMatch] = useState("");
  const [formRuleText, setFormRuleText] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: rules, isLoading } = useQuery({
    queryKey: ["rules", clientFilter],
    queryFn: () =>
      fetchRules({ data: clientFilter !== "all" ? { clientId: clientFilter } : {} }),
  });
  const { data: clients } = useQuery({
    queryKey: ["clients"],
    queryFn: () => fetchClients(),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["rules"] });
  };

  const openCreate = () => {
    setFormClientId("global");
    setFormVendorMatch("");
    setFormRuleText("");
    setCreateOpen(true);
  };

  const openEdit = (rule: RuleWithClient) => {
    setFormVendorMatch(rule.vendor_match);
    setFormRuleText(rule.rule_text);
    setEditTarget(rule);
  };

  const handleSave = async () => {
    if (!formVendorMatch.trim() || !formRuleText.trim()) return;
    setBusy(true);
    try {
      if (editTarget) {
        await runUpdate({
          data: {
            id: editTarget.id,
            vendorMatch: formVendorMatch.trim(),
            ruleText: formRuleText.trim(),
          },
        });
        toast.success("Regel aktualisiert");
        setEditTarget(null);
      } else {
        await runCreate({
          data: {
            clientId: formClientId === "global" ? null : formClientId,
            vendorMatch: formVendorMatch.trim(),
            ruleText: formRuleText.trim(),
          },
        });
        toast.success("Regel angelegt");
        setCreateOpen(false);
      }
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Speichern fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await runDelete({ data: { id: deleteTarget.id } });
      toast.success("Regel gelöscht");
      setDeleteTarget(null);
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Löschen fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  const dialogOpen = createOpen || editTarget != null;

  return (
    <div>
      <PageHeader
        title="Lieferanten-Regeln"
        description="Überschreiben die KI-Klassifizierung für bekannte Lieferanten — höchste Priorität im Cache-Tier"
        actions={
          <Button onClick={openCreate}>
            <Plus className="mr-2 h-4 w-4" /> Regel anlegen
          </Button>
        }
      />

      <div className="mb-4">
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
      </div>

      {isLoading ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : (rules ?? []).length === 0 ? (
        <EmptyState
          title="Keine Regeln"
          description="Lege Regeln an, damit wiederkehrende Lieferanten ohne KI-Aufruf korrekt gebucht werden."
          action={
            <Button onClick={openCreate}>
              <Plus className="mr-2 h-4 w-4" /> Erste Regel anlegen
            </Button>
          }
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Lieferant (Match)</TableHead>
                <TableHead>Regel</TableHead>
                <TableHead>Geltung</TableHead>
                <TableHead>Aktualisiert</TableHead>
                <TableHead className="w-28" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(rules ?? []).map((rule) => (
                <TableRow key={rule.id}>
                  <TableCell className="font-medium">{rule.vendor_match}</TableCell>
                  <TableCell className="max-w-md">
                    <span className="line-clamp-2 text-sm">{rule.rule_text}</span>
                  </TableCell>
                  <TableCell>
                    {rule.clientName ? (
                      <Badge variant="outline">{rule.clientName}</Badge>
                    ) : (
                      <Badge variant="outline" className="border-blue-200 text-blue-700 dark:border-blue-900 dark:text-blue-300">
                        Global
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDateTime(rule.updated_at)}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Regel ${rule.vendor_match} bearbeiten`}
                        onClick={() => openEdit(rule)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Regel ${rule.vendor_match} löschen`}
                        onClick={() => setDeleteTarget(rule)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setCreateOpen(false);
            setEditTarget(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editTarget ? "Regel bearbeiten" : "Regel anlegen"}</DialogTitle>
            <DialogDescription>
              Beispiel: „Buche immer auf Werbekosten, §13b beachten." — greift, sobald der
              Lieferanten-Name den Match-Text enthält.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {!editTarget && (
              <div className="space-y-2">
                <Label>Geltung</Label>
                <Select value={formClientId} onValueChange={setFormClientId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="global">Global (alle Mandanten)</SelectItem>
                    {(clients ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="vendorMatch">Lieferanten-Match</Label>
              <Input
                id="vendorMatch"
                value={formVendorMatch}
                onChange={(e) => setFormVendorMatch(e.target.value)}
                placeholder="z. B. „Hetzner“ oder „Amazon Web Services“"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ruleText">Regeltext</Label>
              <Textarea
                id="ruleText"
                value={formRuleText}
                onChange={(e) => setFormRuleText(e.target.value)}
                placeholder="z. B. „Immer auf IT-Betriebskosten buchen, 19 % USt.“"
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setCreateOpen(false);
                setEditTarget(null);
              }}
            >
              Abbrechen
            </Button>
            <Button
              onClick={() => void handleSave()}
              disabled={!formVendorMatch.trim() || !formRuleText.trim() || busy}
            >
              Speichern
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteTarget != null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Regel löschen?</DialogTitle>
            <DialogDescription>
              „{deleteTarget?.vendor_match}“ wird entfernt. Künftige Belege dieses Lieferanten
              fallen auf die KI-Klassifizierung zurück.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Abbrechen
            </Button>
            <Button variant="destructive" onClick={() => void handleDelete()} disabled={busy}>
              Löschen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
