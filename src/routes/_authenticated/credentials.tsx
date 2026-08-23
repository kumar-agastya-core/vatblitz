import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Eye, KeyRound, Loader2, RefreshCcw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState, PageHeader } from "@/components/page-header";
import { ClientStatusBadge, VerifyStatusBadge } from "@/components/status-badges";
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
import {
  listCredentials,
  replaceCredential,
  revealCredential,
  testCredentialNow,
} from "@/lib/credentials.functions";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";
import type { CredentialRow } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/credentials")({
  head: () => ({
    meta: [
      { title: `Zugangsdaten — ${APP_NAME}` },
      { name: "description", content: "Verschlüsselte Lexware-API-Schlüssel je Mandant." },
      { property: "og:title", content: `Zugangsdaten — ${APP_NAME}` },
      { property: "og:description", content: "Verschlüsselte Lexware-API-Schlüssel je Mandant." },
    ],
  }),
  component: CredentialsPage,
});

function CredentialsPage() {
  const { t } = useT();
  const queryClient = useQueryClient();
  const fetchCredentials = useServerFn(listCredentials);
  const runTest = useServerFn(testCredentialNow);
  const runReplace = useServerFn(replaceCredential);
  const runReveal = useServerFn(revealCredential);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<CredentialRow | null>(null);
  const [newKey, setNewKey] = useState("");
  const [revealTarget, setRevealTarget] = useState<CredentialRow | null>(null);
  const [revealPassword, setRevealPassword] = useState("");
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  const { data: rows, isLoading } = useQuery({
    queryKey: ["credentials"],
    queryFn: () => fetchCredentials(),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["credentials"] });
  };

  const handleTest = async (row: CredentialRow) => {
    setBusyId(row.clientId);
    try {
      const result = await runTest({ data: { clientId: row.clientId } });
      if (result.ok) {
        toast.success(
          result.companyName
            ? t("credentials.toasts.connectionOkWithCompany", {
                client: row.clientName,
                company: result.companyName,
              })
            : t("credentials.toasts.connectionOk", { client: row.clientName }),
        );
      } else {
        toast.error(
          t("credentials.toasts.connectionFailedWithError", {
            client: row.clientName,
            error: result.error ?? t("credentials.toasts.connectionFailedGeneric"),
          }),
        );
      }
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("credentials.toasts.testFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const handleReplace = async () => {
    if (!replaceTarget || newKey.length < 8) return;
    setBusyId(replaceTarget.clientId);
    try {
      await runReplace({ data: { clientId: replaceTarget.clientId, apiKey: newKey } });
      toast.success(t("credentials.toasts.keyReplaced"));
      setReplaceTarget(null);
      setNewKey("");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("credentials.toasts.replaceFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const handleReveal = async () => {
    if (!revealTarget || !revealPassword) return;
    setBusyId(revealTarget.clientId);
    try {
      const result = await runReveal({
        data: { clientId: revealTarget.clientId, password: revealPassword },
      });
      setRevealedKey(result.apiKey);
      toast.info(t("credentials.toasts.revealLogged"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("credentials.toasts.revealFailed"));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <PageHeader title={t("credentials.title")} description={t("credentials.description")} />

      {isLoading ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : (rows ?? []).length === 0 ? (
        <EmptyState
          title={t("credentials.emptyTitle")}
          description={t("credentials.emptyDescription")}
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("credentials.table.client")}</TableHead>
                <TableHead>{t("credentials.table.status")}</TableHead>
                <TableHead>{t("credentials.table.key")}</TableHead>
                <TableHead>{t("credentials.table.connection")}</TableHead>
                <TableHead>{t("credentials.table.lastChecked")}</TableHead>
                <TableHead className="w-40" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(rows ?? []).map((row) => (
                <TableRow key={row.clientId}>
                  <TableCell>
                    <Link
                      to="/clients/$id"
                      params={{ id: row.clientId }}
                      className="font-medium text-primary hover:underline"
                    >
                      {row.clientName}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <ClientStatusBadge value={row.clientStatus} />
                  </TableCell>
                  <TableCell>
                    <code className="rounded bg-muted px-2 py-1 text-xs">{row.maskedKey}</code>
                  </TableCell>
                  <TableCell>
                    <div>
                      <VerifyStatusBadge value={row.lastVerifyStatus} />
                      {row.lastVerifyError && (
                        <p
                          className="mt-1 max-w-[240px] truncate text-xs text-red-600 dark:text-red-400"
                          title={row.lastVerifyError}
                        >
                          {row.lastVerifyError}
                        </p>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDateTime(row.lastVerifiedAt)}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t("credentials.testAria", { name: row.clientName })}
                        disabled={busyId === row.clientId}
                        onClick={() => void handleTest(row)}
                      >
                        {busyId === row.clientId ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCcw className="h-4 w-4" />
                        )}
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t("credentials.replaceAria", { name: row.clientName })}
                        onClick={() => {
                          setNewKey("");
                          setReplaceTarget(row);
                        }}
                      >
                        <KeyRound className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t("credentials.revealAria", { name: row.clientName })}
                        onClick={() => {
                          setRevealPassword("");
                          setRevealedKey(null);
                          setRevealTarget(row);
                        }}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog open={replaceTarget != null} onOpenChange={(open) => !open && setReplaceTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("credentials.dialogs.replace.title", { name: replaceTarget?.clientName ?? "" })}
            </DialogTitle>
            <DialogDescription>{t("credentials.dialogs.replace.description")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="replaceKey">{t("credentials.dialogs.replace.label")}</Label>
            <Input
              id="replaceKey"
              type="password"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReplaceTarget(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              onClick={() => void handleReplace()}
              disabled={newKey.length < 8 || busyId != null}
            >
              {busyId != null && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("credentials.dialogs.replace.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={revealTarget != null}
        onOpenChange={(open) => {
          if (!open) {
            setRevealTarget(null);
            setRevealedKey(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("credentials.dialogs.reveal.title", { name: revealTarget?.clientName ?? "" })}
            </DialogTitle>
            <DialogDescription>{t("credentials.dialogs.reveal.description")}</DialogDescription>
          </DialogHeader>
          {revealedKey ? (
            <div className="space-y-2">
              <Label>{t("credentials.dialogs.reveal.apiKeyLabel")}</Label>
              <code className="block break-all rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950">
                {revealedKey}
              </code>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="revealPassword">
                {t("credentials.dialogs.reveal.passwordLabel")}
              </Label>
              <Input
                id="revealPassword"
                type="password"
                value={revealPassword}
                onChange={(e) => setRevealPassword(e.target.value)}
              />
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setRevealTarget(null);
                setRevealedKey(null);
              }}
            >
              {t("common.close")}
            </Button>
            {!revealedKey && (
              <Button
                onClick={() => void handleReveal()}
                disabled={!revealPassword || busyId != null}
              >
                {busyId != null && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("credentials.dialogs.reveal.show")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
