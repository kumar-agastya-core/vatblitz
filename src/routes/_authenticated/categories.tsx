import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Pencil, RefreshCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { EmptyState, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import {
  listCategories,
  listTemplates,
  syncCategories,
  updateTemplate,
} from "@/lib/categories.functions";
import { APP_NAME, businessTypeLabel } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";
import type { PostingCategory } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/categories")({
  head: () => ({
    meta: [
      { title: `Buchungskategorien — ${APP_NAME}` },
      { name: "description", content: "Lexware-Buchungskategorien und Geschäftstyp-Vorlagen." },
      { property: "og:title", content: `Buchungskategorien — ${APP_NAME}` },
      {
        property: "og:description",
        content: "Lexware-Buchungskategorien und Geschäftstyp-Vorlagen.",
      },
    ],
  }),
  component: CategoriesPage,
});

type CategoryRow = PostingCategory & { usedBy: number };

function CategoriesPage() {
  const { t } = useT();
  const queryClient = useQueryClient();
  const fetchCategories = useServerFn(listCategories);
  const fetchTemplates = useServerFn(listTemplates);
  const runSync = useServerFn(syncCategories);
  const runUpdateTemplate = useServerFn(updateTemplate);

  const [search, setSearch] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [templateEdit, setTemplateEdit] = useState<{
    businessType: string;
    label: string;
    ids: string[];
  } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["categories"],
    queryFn: () => fetchCategories(),
  });
  const { data: templates } = useQuery({
    queryKey: ["templates"],
    queryFn: () => fetchTemplates(),
  });

  const categories = useMemo(() => {
    const rows = data?.categories ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (c) => c.name.toLowerCase().includes(q) || c.group_name.toLowerCase().includes(q),
    );
  }, [data, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, CategoryRow[]>();
    for (const c of categories) {
      map.set(c.group_name, [...(map.get(c.group_name) ?? []), c]);
    }
    return Array.from(map.entries());
  }, [categories]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const result = await runSync({ data: {} });
      toast.success(t("categories.toasts.synced", { count: result.synced }));
      if (result.healedZuPruefen > 0) {
        toast.info(t("categories.toasts.healedZuPruefen", { count: result.healedZuPruefen }));
      }
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("categories.toasts.syncFailed"));
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveTemplate = async () => {
    if (!templateEdit) return;
    try {
      await runUpdateTemplate({
        data: { businessType: templateEdit.businessType, categoryIds: templateEdit.ids },
      });
      toast.success(t("categories.toasts.templateSaved"));
      setTemplateEdit(null);
      await queryClient.invalidateQueries({ queryKey: ["templates"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("categories.toasts.saveFailed"));
    }
  };

  return (
    <div>
      <PageHeader
        title={t("categories.title")}
        description={`${t("categories.descriptionBase")}${data?.lastSyncedAt ? t("categories.lastSynced", { date: formatDateTime(data.lastSyncedAt) }) : ""}`}
        actions={
          <Button variant="outline" onClick={() => void handleSync()} disabled={syncing}>
            {syncing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCcw className="mr-2 h-4 w-4" />
            )}
            {t("categories.syncButton")}
          </Button>
        }
      />

      <Tabs defaultValue="categories">
        <TabsList>
          <TabsTrigger value="categories">
            {data
              ? t("categories.tabs.categoriesWithCount", { count: data.categories.length })
              : t("categories.tabs.categories")}
          </TabsTrigger>
          <TabsTrigger value="templates">{t("categories.tabs.templates")}</TabsTrigger>
        </TabsList>

        <TabsContent value="categories" className="mt-4">
          <Input
            placeholder={t("categories.searchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="mb-4 max-w-sm"
          />
          {isLoading ? (
            <Skeleton className="h-96 rounded-xl" />
          ) : categories.length === 0 ? (
            <EmptyState
              title={t("categories.emptyCategoriesTitle")}
              description={t("categories.emptyCategoriesDescription")}
            />
          ) : (
            <div className="space-y-4">
              {grouped.map(([group, rows]) => (
                <Card key={group}>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead colSpan={4} className="text-sm font-semibold">
                          {group}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((cat) => (
                        <TableRow key={cat.id}>
                          <TableCell className="font-medium">{cat.name}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-xs">
                              {cat.type === "income"
                                ? t("categories.income")
                                : t("categories.expense")}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {cat.contact_required
                              ? t("categories.contactRequired")
                              : t("categories.contactOptional")}
                            {cat.split_allowed ? t("categories.splittable") : ""}
                          </TableCell>
                          <TableCell className="text-right text-sm text-muted-foreground">
                            {cat.usedBy > 0
                              ? t("categories.usedByClients", {
                                  count: cat.usedBy,
                                  suffix: cat.usedBy > 1 ? "s" : "",
                                })
                              : "–"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="templates" className="mt-4">
          {(templates ?? []).length === 0 ? (
            <EmptyState
              title={t("categories.emptyTemplatesTitle")}
              description={t("categories.emptyTemplatesDescription")}
            />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("categories.templatesTable.businessType")}</TableHead>
                    <TableHead>{t("categories.templatesTable.categories")}</TableHead>
                    <TableHead className="w-24" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(templates ?? []).map((tpl) => (
                    <TableRow key={tpl.business_type}>
                      <TableCell className="font-medium">
                        {businessTypeLabel(tpl.business_type, t)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {t("categories.categoriesCount", { count: tpl.category_ids.length })}
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setTemplateEdit({
                              businessType: tpl.business_type,
                              label: tpl.label,
                              ids: [...tpl.category_ids],
                            })
                          }
                        >
                          <Pencil className="mr-2 h-3.5 w-3.5" /> {t("categories.editButton")}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={templateEdit != null} onOpenChange={(open) => !open && setTemplateEdit(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {t("categories.templateDialog.title", {
                label: templateEdit ? businessTypeLabel(templateEdit.businessType, t) : "",
              })}
            </DialogTitle>
            <DialogDescription>{t("categories.templateDialog.description")}</DialogDescription>
          </DialogHeader>
          <div className="max-h-80 space-y-1 overflow-y-auto rounded-lg border border-border p-3">
            {(data?.categories ?? []).map((cat) => (
              <label
                key={cat.id}
                className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-accent"
              >
                <Checkbox
                  checked={templateEdit?.ids.includes(cat.id) ?? false}
                  onCheckedChange={(checked) =>
                    setTemplateEdit((prev) =>
                      prev
                        ? {
                            ...prev,
                            ids:
                              checked === true
                                ? [...prev.ids, cat.id]
                                : prev.ids.filter((id) => id !== cat.id),
                          }
                        : prev,
                    )
                  }
                />
                <span className="flex-1">{cat.name}</span>
                <span className="text-xs text-muted-foreground">{cat.group_name}</span>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTemplateEdit(null)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={() => void handleSaveTemplate()}>
              {t("categories.templateDialog.saveWithCount", {
                count: templateEdit?.ids.length ?? 0,
              })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
