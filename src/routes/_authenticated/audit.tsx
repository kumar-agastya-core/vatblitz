import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { EmptyState, PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { listAuditLog } from "@/lib/audit.functions";
import { listClients } from "@/lib/clients.functions";
import { APP_NAME, AUDIT_ACTION_LABELS, auditActionLabel } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";

export const Route = createFileRoute("/_authenticated/audit")({
  head: () => ({
    meta: [
      { title: `Audit-Log — ${APP_NAME}` },
      { name: "description", content: "GoBD-konformes Protokoll aller Admin-Aktionen." },
      { property: "og:title", content: `Audit-Log — ${APP_NAME}` },
      { property: "og:description", content: "GoBD-konformes Protokoll aller Admin-Aktionen." },
    ],
  }),
  component: AuditPage,
});

const AUDIT_ACTION_VALUES = Object.keys(AUDIT_ACTION_LABELS);

function AuditPage() {
  const { t } = useT();
  const fetchLog = useServerFn(listAuditLog);
  const fetchClients = useServerFn(listClients);

  const [actionFilter, setActionFilter] = useState("all");
  const [clientFilter, setClientFilter] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const filters = {
    ...(actionFilter !== "all" ? { action: actionFilter } : {}),
    ...(clientFilter !== "all" ? { clientId: clientFilter } : {}),
    ...(from ? { from: new Date(from).toISOString() } : {}),
    ...(to ? { to: new Date(`${to}T23:59:59`).toISOString() } : {}),
  };

  const { data: rows, isLoading } = useQuery({
    queryKey: ["audit-log", filters],
    queryFn: () => fetchLog({ data: filters }),
  });
  const { data: clients } = useQuery({
    queryKey: ["clients"],
    queryFn: () => fetchClients(),
  });

  return (
    <div>
      <PageHeader title={t("audit.title")} description={t("audit.description")} />

      <div className="mb-4 flex flex-wrap gap-3">
        <Select value={actionFilter} onValueChange={setActionFilter}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder={t("audit.actionFilterPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("audit.allActions")}</SelectItem>
            {AUDIT_ACTION_VALUES.map((value) => (
              <SelectItem key={value} value={value}>
                {auditActionLabel(value, t)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={clientFilter} onValueChange={setClientFilter}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder={t("audit.clientFilterPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("audit.allClients")}</SelectItem>
            {(clients ?? []).map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="w-44"
          aria-label={t("audit.fromDateAria")}
        />
        <Input
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="w-44"
          aria-label={t("audit.toDateAria")}
        />
      </div>

      {isLoading ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : (rows ?? []).length === 0 ? (
        <EmptyState title={t("audit.emptyTitle")} description={t("audit.emptyDescription")} />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("audit.table.timestamp")}</TableHead>
                <TableHead>{t("audit.table.actor")}</TableHead>
                <TableHead>{t("audit.table.action")}</TableHead>
                <TableHead>{t("audit.table.client")}</TableHead>
                <TableHead>{t("audit.table.details")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(rows ?? []).map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {formatDateTime(row.created_at)}
                  </TableCell>
                  <TableCell className="font-medium">{row.actor}</TableCell>
                  <TableCell>{auditActionLabel(row.action, t)}</TableCell>
                  <TableCell className="text-muted-foreground">{row.clientName ?? "—"}</TableCell>
                  <TableCell className="max-w-sm">
                    {row.detail_json ? (
                      <code
                        className="block truncate text-xs text-muted-foreground"
                        title={JSON.stringify(row.detail_json)}
                      >
                        {JSON.stringify(row.detail_json)}
                      </code>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
