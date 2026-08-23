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
import { useT } from "@/lib/i18n/use-translation";
import { createRule, deleteRule, listRules, updateRule } from "@/lib/rules.functions";
import type { RuleWithClient } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/rules")({
  head: () => ({
    meta: [
      { title: `Lieferanten-Regeln — ${APP_NAME}` },
      {
        name: "description",
        content: "Regelwerk für wiederkehrende Lieferanten und Buchungsfälle.",
      },
      { property: "og:title", content: `Lieferanten-Regeln — ${APP_NAME}` },
      {
        property: "og:description",
        content: "Regelwerk für wiederkehrende Lieferanten und Buchungsfälle.",
      },
    ],
  }),
  component: RulesPage,
});

function RulesPage() {
  const { t } = useT();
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
    queryFn: () => fetchRules({ data: clientFilter !== "all" ? { clientId: clientFilter } : {} }),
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
        toast.success(t("rules.toasts.updated"));
        setEditTarget(null);
      } else {
        await runCreate({
          data: {
            clientId: formClientId === "global" ? null : formClientId,
            vendorMatch: formVendorMatch.trim(),
            ruleText: formRuleText.trim(),
          },
        });
        toast.success(t("rules.toasts.created"));
        setCreateOpen(false);
      }
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("rules.toasts.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await runDelete({ data: { id: deleteTarget.id } });
      toast.success(t("rules.toasts.deleted"));
      setDeleteTarget(null);
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("rules.toasts.deleteFailed"));
    } finally {
      setBusy(false);
    }
  };

  const dialogOpen = createOpen || editTarget != null;

  return (
    <div>
      <PageHeader
        title={t("rules.title")}
        description={t("rules.description")}
        actions={
          <Button onClick={openCreate}>
            <Plus className="mr-2 h-4 w-4" /> {t("rules.createButton")}
          </Button>
        }
      />

      <div className="mb-4">
        <Select value={clientFilter} onValueChange={setClientFilter}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder={t("rules.clientFilterPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("rules.allClients")}</SelectItem>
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
          title={t("rules.emptyTitle")}
          description={t("rules.emptyDescription")}
          action={
            <Button onClick={openCreate}>
              <Plus className="mr-2 h-4 w-4" /> {t("rules.emptyCreateFirst")}
            </Button>
          }
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("rules.table.vendorMatch")}</TableHead>
                <TableHead>{t("rules.table.rule")}</TableHead>
                <TableHead>{t("rules.table.scope")}</TableHead>
                <TableHead>{t("rules.table.updated")}</TableHead>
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
                      <Badge
                        variant="outline"
                        className="border-blue-200 text-blue-700 dark:border-blue-900 dark:text-blue-300"
                      >
                        {t("common.global")}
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
                        aria-label={t("rules.editAria", { vendor: rule.vendor_match })}
                        onClick={() => openEdit(rule)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t("rules.deleteAria", { vendor: rule.vendor_match })}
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
            <DialogTitle>
              {editTarget ? t("rules.dialogs.edit.titleEdit") : t("rules.dialogs.edit.titleCreate")}
            </DialogTitle>
            <DialogDescription>{t("rules.dialogs.edit.description")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {!editTarget && (
              <div className="space-y-2">
                <Label>{t("rules.dialogs.edit.scopeLabel")}</Label>
                <Select value={formClientId} onValueChange={setFormClientId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="global">{t("rules.dialogs.edit.scopeGlobal")}</SelectItem>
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
              <Label htmlFor="vendorMatch">{t("rules.dialogs.edit.vendorMatchLabel")}</Label>
              <Input
                id="vendorMatch"
                value={formVendorMatch}
                onChange={(e) => setFormVendorMatch(e.target.value)}
                placeholder={t("rules.dialogs.edit.vendorMatchPlaceholder")}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ruleText">{t("rules.dialogs.edit.ruleTextLabel")}</Label>
              <Textarea
                id="ruleText"
                value={formRuleText}
                onChange={(e) => setFormRuleText(e.target.value)}
                placeholder={t("rules.dialogs.edit.ruleTextPlaceholder")}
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
              {t("common.cancel")}
            </Button>
            <Button
              onClick={() => void handleSave()}
              disabled={!formVendorMatch.trim() || !formRuleText.trim() || busy}
            >
              {t("rules.dialogs.edit.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteTarget != null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("rules.dialogs.delete.title")}</DialogTitle>
            <DialogDescription>
              {t("rules.dialogs.delete.description", { vendor: deleteTarget?.vendor_match ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              {t("common.cancel")}
            </Button>
            <Button variant="destructive" onClick={() => void handleDelete()} disabled={busy}>
              {t("rules.dialogs.delete.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
