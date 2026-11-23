import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet, useMatches, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  FileText,
  FlaskConical,
  Loader2,
  Play,
  RefreshCcw,
  Square,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { EmptyState, PageHeader } from "@/components/page-header";
import { RunDebugLog, RunLiveProgress } from "@/components/run-debug-log";
import { ReviewQueue } from "@/components/review-queue";
import { ViewDocumentButton } from "@/components/view-document-button";
import { CategoryRecommendations } from "@/components/category-recommendations";
import {
  ClientStatusBadge,
  InvoiceStatusBadge,
  OutcomeBadge,
  RunStatusBadge,
  TierBadge,
  VerifyStatusBadge,
} from "@/components/status-badges";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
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
  purgeClient,
  resolvePendingContact,
  saveCategoryProfile,
  setClientStatus,
  updateClientSettings,
} from "@/lib/clients.functions";
import { APP_NAME, BUSINESS_TYPES, LEGAL_FORMS, SCHEDULES } from "@/lib/constants";
import { replaceCredential, testCredentialNow } from "@/lib/credentials.functions";
import { listExceptions } from "@/lib/exceptions.functions";
import { formatDate, formatDateTime, formatDuration, formatEur, formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";
import {
  generateInvoice,
  getInvoiceDownloadUrl,
  listInvoices,
  markInvoiceAsPaid,
  markInvoiceAsSent,
} from "@/lib/billing.functions";
import { addClientNote, listClientNotes } from "@/lib/notes.functions";
import { getRunItemDocument } from "@/lib/contact-requests.functions";
import { SANDBOX_CLIENT_ID } from "@/lib/pipeline-lab.server";
import { labClearTestDataFn } from "@/lib/pipeline-lab.functions";
import {
  listRunItems,
  listRunLogs,
  listRuns,
  rebookItem,
  resetPermanentlyFailedItem,
  clearVoucherAiCache,
  triggerRun,
  triggerContactsOnlyRun,
  cancelRun,
  updateRunItemCategory,
} from "@/lib/runs.functions";
import type { RunItemWithClient } from "@/lib/types";
import { getPendingVoucherCount } from "@/lib/voucher-count.functions";
import { listClaudeModels } from "@/lib/ai-models.functions";
import { runHistoryBootstrapBatch } from "@/lib/history-bootstrap.functions";

// The active tab lives in the URL (?tab=runs) instead of only in local
// state — this is what lets the AppShell's workspace-scoped sidebar nav
// (added for the Katalyst-style reorg) deep-link straight to a client's
// Runs/Debug/Approvals/etc. section as a real, shareable/bookmarkable URL
// instead of always landing on the default tab.
const clientDetailSearchSchema = z.object({ tab: z.string().optional() });

export const Route = createFileRoute("/_authenticated/clients/$id")({
  validateSearch: clientDetailSearchSchema,
  head: () => ({
    meta: [
      { title: `Mandant — ${APP_NAME}` },
      {
        name: "description",
        content: "Mandanten-Detail: Einstellungen, Kategorien, Kontakte, Läufe.",
      },
      { property: "og:title", content: `Mandant — ${APP_NAME}` },
      {
        property: "og:description",
        content: "Mandanten-Detail: Einstellungen, Kategorien, Kontakte, Läufe.",
      },
    ],
  }),
  component: ClientDetailPage,
});

function ClientDetailPage() {
  const { t } = useT();
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const activeTab = search.tab ?? "settings";
  const navigate = useNavigate();
  const setActiveTab = (tab: string) =>
    navigate({ to: "/clients/$id", params: { id }, search: { tab }, replace: true });
  const queryClient = useQueryClient();
  // clients.$id.lab.tsx nests under this route in the router tree (same
  // "clients.$id." filename prefix), so without this bailout its content
  // never renders — this page has no <Outlet/> of its own and just draws
  // its full body regardless of which child route (if any) matched.
  const matches = useMatches();
  const isLabRoute = matches.some((m) => m.routeId === "/_authenticated/clients/$id/lab");

  const fetchDetail = useServerFn(getClientDetail);
  const fetchRunItemDocument = useServerFn(getRunItemDocument);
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
  const runPurge = useServerFn(purgeClient);
  const runTrigger = useServerFn(triggerRun);
  const runCancel = useServerFn(cancelRun);
  const runTestConnection = useServerFn(testCredentialNow);
  const runReplaceCredential = useServerFn(replaceCredential);
  const fetchNotes = useServerFn(listClientNotes);
  const runAddNote = useServerFn(addClientNote);
  const fetchInvoices = useServerFn(listInvoices);
  const runGenerateInvoice = useServerFn(generateInvoice);
  const runGetInvoiceUrl = useServerFn(getInvoiceDownloadUrl);
  const runMarkSent = useServerFn(markInvoiceAsSent);
  const runMarkPaid = useServerFn(markInvoiceAsPaid);
  const runRebookItem = useServerFn(rebookItem);
  const runUpdateItemCategory = useServerFn(updateRunItemCategory);
  const runResetPermanentlyFailed = useServerFn(resetPermanentlyFailedItem);
  const runClearAiCache = useServerFn(clearVoucherAiCache);
  const [resetBusyId, setResetBusyId] = useState<string | null>(null);
  const [cacheBusyId, setCacheBusyId] = useState<string | null>(null);
  const [clearTestDataOpen, setClearTestDataOpen] = useState(false);
  const [clearingTestData, setClearingTestData] = useState(false);
  const runClearTestData = useServerFn(labClearTestDataFn);

  const { data: detail, isLoading } = useQuery({
    queryKey: ["client", id],
    queryFn: () => fetchDetail({ data: { id } }),
  });

  const fetchPendingVoucherCount = useServerFn(getPendingVoucherCount);
  // Only worth polling once a Lexware credential exists — otherwise every
  // 30s we'd just re-confirm "no key configured".
  const { data: pendingVoucherCount } = useQuery({
    queryKey: ["pending-voucher-count", id],
    queryFn: () => fetchPendingVoucherCount({ data: { clientId: id } }),
    enabled: Boolean(detail?.credential),
    refetchInterval: 30_000,
  });
  const fetchClaudeModels = useServerFn(listClaudeModels);
  const { data: claudeModelsResult } = useQuery({
    queryKey: ["claude-models"],
    queryFn: () => fetchClaudeModels(),
    staleTime: 10 * 60_000, // the model list barely changes; no need to refetch per client-detail visit
  });
  const claudeModels = claudeModelsResult?.models ?? [];
  const claudeModelsError = claudeModelsResult?.error ?? null;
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
    // While a run is in flight (inline in the trigger request), keep the run
    // list fresh so the Debug tab sees the status flip without a manual reload.
    refetchInterval: (query) =>
      (query.state.data ?? []).some((r) => r.status === "running") ? 5_000 : false,
  });
  const { data: items } = useQuery({
    queryKey: ["run-items", id],
    queryFn: () => fetchItems({ data: { clientId: id } }),
  });

  // Live progress panel shown right under the page header while a run is
  // in flight — so "Start Run" no longer jumps straight from click to
  // results with no feedback in between. Reuses the same per-step log
  // feed and progress component as the Debug tab.
  const [liveRunId, setLiveRunId] = useState<string | null>(null);
  useEffect(() => {
    const activeRun = runs?.find((r) => r.status === "running");
    if (activeRun && !liveRunId) setLiveRunId(activeRun.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runs]);
  const fetchLiveLogs = useServerFn(listRunLogs);
  const liveRun = runs?.find((r) => r.id === liveRunId) ?? null;
  const { data: liveLogs } = useQuery({
    queryKey: ["run-logs-live", liveRunId],
    queryFn: () => fetchLiveLogs({ data: { runId: liveRunId! } }),
    enabled: Boolean(liveRunId),
    refetchInterval: liveRun?.status === "running" ? 2_000 : false,
  });
  const { data: exceptions } = useQuery({
    queryKey: ["exceptions", id],
    queryFn: () => fetchExceptions({ data: { clientId: id } }),
  });
  const { data: pending } = useQuery({
    queryKey: ["pending-contacts", id],
    queryFn: () => fetchPending({ data: { clientId: id } }),
  });
  const { data: notes } = useQuery({
    queryKey: ["client-notes", id],
    queryFn: () => fetchNotes({ data: { clientId: id } }),
  });
  const { data: invoices } = useQuery({
    queryKey: ["client-invoices", id],
    queryFn: () => fetchInvoices({ data: { clientId: id } }),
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
      queryClient.invalidateQueries({ queryKey: ["client-notes", id] }),
      queryClient.invalidateQueries({ queryKey: ["client-invoices", id] }),
    ]);
  };

  const [form, setForm] = useState<{
    name: string;
    legalForm: string;
    businessType: string;
    ownVatId: string;
    ownIbans: string;
    schedule: string;
    supervised: boolean;
    claudeModel: string;
    monthlyFee: string;
    contactName: string;
    contactEmail: string;
    contactPhone: string;
    billingEmail: string;
    steuernummer: string;
    street: string;
    zip: string;
    city: string;
    filingFrequency: string;
    dauerfristverlaengerung: boolean;
    nextVatDeadline: string;
    lastFilingAt: string;
    steuerberaterName: string;
    steuerberaterEmail: string;
    engagementStartedAt: string;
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
        supervised: detail.client.supervised,
        claudeModel: detail.client.claude_model ?? "",
        monthlyFee: detail.client.monthly_fee != null ? String(detail.client.monthly_fee) : "",
        contactName: detail.client.contact_name ?? "",
        contactEmail: detail.client.contact_email ?? "",
        contactPhone: detail.client.contact_phone ?? "",
        billingEmail: detail.client.billing_email ?? "",
        steuernummer: detail.client.steuernummer ?? "",
        street: detail.client.street ?? "",
        zip: detail.client.zip ?? "",
        city: detail.client.city ?? "",
        filingFrequency: detail.client.filing_frequency ?? "",
        dauerfristverlaengerung: detail.client.dauerfristverlaengerung,
        nextVatDeadline: detail.client.next_vat_deadline ?? "",
        lastFilingAt: detail.client.last_filing_at ?? "",
        steuerberaterName: detail.client.steuerberater_name ?? "",
        steuerberaterEmail: detail.client.steuerberater_email ?? "",
        engagementStartedAt: detail.client.engagement_started_at ?? "",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  const [busy, setBusy] = useState(false);
  const [runBatchCount, setRunBatchCount] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const runHistoryBatch = useServerFn(runHistoryBootstrapBatch);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyProgress, setHistoryProgress] = useState<{
    page: number;
    totalPages: number;
    patternsWritten: number;
  } | null>(null);
  const handleImportHistory = async () => {
    setHistoryBusy(true);
    try {
      const nextPage = historyProgress ? historyProgress.page + 1 : 0;
      const result = await runHistoryBatch({ data: { clientId: id, page: nextPage } });
      setHistoryProgress({
        page: nextPage,
        totalPages: result.totalPages,
        patternsWritten: (historyProgress?.patternsWritten ?? 0) + result.patternsWritten,
      });
      if (!result.hasMore) {
        toast.success(
          t("clientDetail.historyBootstrap.toasts.done", { count: result.patternsWritten }),
        );
      } else {
        toast.success(
          t("clientDetail.historyBootstrap.toasts.batchDone", { count: result.processed }),
        );
      }
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : t("clientDetail.historyBootstrap.toasts.failed"),
      );
    } finally {
      setHistoryBusy(false);
    }
  };
  const [newKey, setNewKey] = useState("");
  const [keyDialogOpen, setKeyDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [purgeDialogOpen, setPurgeDialogOpen] = useState(false);
  const [purgeConfirm, setPurgeConfirm] = useState("");
  const [vatInputs, setVatInputs] = useState<Record<string, string>>({});
  const [noteBody, setNoteBody] = useState("");
  const [noteBusy, setNoteBusy] = useState(false);
  const monthStart = new Date();
  monthStart.setDate(1);
  const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0);
  // Not `.toISOString().slice(0, 10)` — that converts to UTC, and a date
  // built at local midnight rolls back a day in any timezone ahead of UTC
  // (confirmed: in CEST, "Aug 31" silently became "Aug 30"). Build the
  // YYYY-MM-DD string from local Y/M/D components instead.
  const toLocalDateInput = (d: Date): string =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const [invoicePeriodStart, setInvoicePeriodStart] = useState(toLocalDateInput(monthStart));
  const [invoicePeriodEnd, setInvoicePeriodEnd] = useState(toLocalDateInput(monthEnd));
  const [invoiceAmount, setInvoiceAmount] = useState("");
  const [invoiceBusy, setInvoiceBusy] = useState(false);
  const [selectedItem, setSelectedItem] = useState<RunItemWithClient | null>(null);
  const [voucherCategoryId, setVoucherCategoryId] = useState("");
  const [voucherBusy, setVoucherBusy] = useState(false);

  useEffect(() => {
    if (detail?.client.monthly_fee != null && !invoiceAmount) {
      setInvoiceAmount(String(detail.client.monthly_fee));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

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
          supervised: form.supervised,
          zuPruefenCategoryId: detail?.client.zu_pruefen_category_id ?? null,
          claudeModel: form.claudeModel || null,
          monthlyFee: form.monthlyFee.trim() ? Number(form.monthlyFee.trim()) : null,
          contactName: form.contactName,
          contactEmail: form.contactEmail,
          contactPhone: form.contactPhone,
          billingEmail: form.billingEmail,
          steuernummer: form.steuernummer,
          street: form.street,
          zip: form.zip,
          city: form.city,
          filingFrequency:
            form.filingFrequency === ""
              ? null
              : (form.filingFrequency as "monthly" | "quarterly" | "yearly"),
          dauerfristverlaengerung: form.dauerfristverlaengerung,
          nextVatDeadline: form.nextVatDeadline || null,
          lastFilingAt: form.lastFilingAt || null,
          steuerberaterName: form.steuerberaterName,
          steuerberaterEmail: form.steuerberaterEmail,
          engagementStartedAt: form.engagementStartedAt || null,
        },
      });
      toast.success(t("clientDetail.toasts.saved"));
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("clientDetail.toasts.saveFailed"));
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
      toast.success(
        next === "active" ? t("clientDetail.toasts.activated") : t("clientDetail.toasts.paused"),
      );
      await invalidateAll();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("clientDetail.toasts.statusChangeFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  // Each server call processes one bounded batch of vouchers (see
  // runPipelineForClient's maxVouchers cap — protects against Cloudflare's
  // request-duration limit on a client with a large unchecked-voucher
  // backlog). This loop keeps calling with the SAME runId, so every
  // batch's stats accumulate onto one run row, until the server reports
  // no more vouchers are waiting.
  const handleTriggerRun = async () => {
    setBusy(true);
    setRunBatchCount(0);
    try {
      let runId: string | undefined;
      let hasMore = true;
      let batches = 0;
      while (hasMore) {
        const result = await runTrigger({ data: { clientId: id, runId } });
        runId = result.id;
        setLiveRunId(runId);
        hasMore = result.hasMore;
        batches += 1;
        setRunBatchCount(batches);
        await invalidateAll();
      }
      toast.success(t("clientDetail.toasts.runStarted", { id: runId!.slice(0, 8) }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("clientDetail.toasts.runFailed"));
    } finally {
      setBusy(false);
      setRunBatchCount(0);
    }
  };

  // Same batching shape as handleTriggerRun above, pointed at the
  // contacts-only server fn instead — every voucher gets fetched +
  // extracted + contact-matched, nothing is categorised or booked.
  const runTriggerContactsOnly = useServerFn(triggerContactsOnlyRun);
  const [contactsOnlyBusy, setContactsOnlyBusy] = useState(false);
  const [contactsOnlyBatchCount, setContactsOnlyBatchCount] = useState(0);
  const handleTriggerContactsOnlyRun = async () => {
    setContactsOnlyBusy(true);
    setContactsOnlyBatchCount(0);
    try {
      let runId: string | undefined;
      let hasMore = true;
      let batches = 0;
      while (hasMore) {
        const result = await runTriggerContactsOnly({ data: { clientId: id, runId } });
        runId = result.id;
        setLiveRunId(runId);
        hasMore = result.hasMore;
        batches += 1;
        setContactsOnlyBatchCount(batches);
        await invalidateAll();
      }
      toast.success(t("clientDetail.toasts.contactsOnlyRunStarted", { id: runId!.slice(0, 8) }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("clientDetail.toasts.runFailed"));
    } finally {
      setContactsOnlyBusy(false);
      setContactsOnlyBatchCount(0);
    }
  };

  // Cooperative — checked once per voucher inside runPipelineForClient, not
  // a forceful interrupt of whatever external call is in flight right now.
  // The Debug tab's own live polling (every 2s) picks up the status flip to
  // "cancelled" on its own once the loop notices — no extra plumbing here.
  const handleCancelRun = async (runId: string) => {
    setCancelling(true);
    try {
      await runCancel({ data: { runId } });
      toast.success(t("clientDetail.toasts.runCancelRequested"));
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("clientDetail.toasts.runFailed"));
    } finally {
      setCancelling(false);
    }
  };

  const handleClearTestData = async () => {
    setClearingTestData(true);
    try {
      const result = await runClearTestData({ data: { clientId: id } });
      if (result.ok) {
        toast.success(`Cleared: ${result.tablesCleared.join(", ")}`);
      } else {
        toast.error(`Some tables failed to clear: ${JSON.stringify(result.tablesFailed)}`);
      }
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Clear failed");
    } finally {
      setClearingTestData(false);
      setClearTestDataOpen(false);
    }
  };

  const handleImportContacts = async () => {
    setBusy(true);
    try {
      const result = await runImportContacts({ data: { clientId: id } });
      toast.success(
        t("clientDetail.toasts.contactsImported", {
          count: result.imported,
          removed: result.removed,
        }),
      );
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("clientDetail.toasts.importFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleResolveVat = async (pendingId: string) => {
    const vatId = (vatInputs[pendingId] ?? "").trim();
    if (!vatId) return;
    try {
      await runResolvePending({ data: { pendingContactId: pendingId, vatId } });
      toast.success(t("clientDetail.toasts.vatResolved"));
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("clientDetail.toasts.resolveFailed"));
    }
  };

  const handleAddNote = async () => {
    const body = noteBody.trim();
    if (!body) return;
    setNoteBusy(true);
    try {
      await runAddNote({ data: { clientId: id, body } });
      setNoteBody("");
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("clientDetail.notes.addFailed"));
    } finally {
      setNoteBusy(false);
    }
  };

  const handleGenerateInvoice = async () => {
    const amount = Number(invoiceAmount);
    if (!Number.isFinite(amount) || amount <= 0) return;
    setInvoiceBusy(true);
    try {
      await runGenerateInvoice({
        data: {
          clientId: id,
          amount,
          periodStart: invoicePeriodStart,
          periodEnd: invoicePeriodEnd,
        },
      });
      toast.success(t("clientDetail.invoices.toasts.generated"));
      await invalidateAll();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("clientDetail.invoices.toasts.generateFailed"),
      );
    } finally {
      setInvoiceBusy(false);
    }
  };

  const handleDownloadInvoice = async (path: string | null) => {
    if (!path) return;
    try {
      const { url } = await runGetInvoiceUrl({ data: { path } });
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("clientDetail.invoices.toasts.downloadFailed"),
      );
    }
  };

  const handleMarkSent = async (invoiceId: string) => {
    try {
      await runMarkSent({ data: { id: invoiceId } });
      await invalidateAll();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("clientDetail.invoices.toasts.markFailed"),
      );
    }
  };

  const handleMarkPaid = async (invoiceId: string) => {
    try {
      await runMarkPaid({ data: { id: invoiceId } });
      await invalidateAll();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("clientDetail.invoices.toasts.markFailed"),
      );
    }
  };

  const openVoucher = (item: RunItemWithClient) => {
    setSelectedItem(item);
    setVoucherCategoryId(item.category_id ?? "");
  };

  const handleChangeVoucherCategory = async () => {
    if (!selectedItem || !voucherCategoryId) return;
    const category = profileCategories.find((c) => c.id === voucherCategoryId);
    if (!category) return;
    setVoucherBusy(true);
    try {
      await runUpdateItemCategory({
        data: { itemId: selectedItem.id, categoryId: category.id, categoryName: category.name },
      });
      toast.success(t("clientDetail.voucher.toasts.categoryChanged"));
      setSelectedItem({ ...selectedItem, category_id: category.id, category_name: category.name });
      await invalidateAll();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("clientDetail.voucher.toasts.categoryFailed"),
      );
    } finally {
      setVoucherBusy(false);
    }
  };

  const handleResetPermanentlyFailed = async (itemId: string) => {
    setResetBusyId(itemId);
    try {
      await runResetPermanentlyFailed({ data: { itemId } });
      toast.success(t("clientDetail.runsSection.itemsTable.resetDone"));
      await invalidateAll();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("clientDetail.runsSection.itemsTable.resetFailed"),
      );
    } finally {
      setResetBusyId(null);
    }
  };

  const handleClearAiCache = async (itemId: string) => {
    setCacheBusyId(itemId);
    try {
      await runClearAiCache({ data: { itemId } });
      toast.success(t("clientDetail.runsSection.itemsTable.cacheCleared"));
      await invalidateAll();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("clientDetail.runsSection.itemsTable.cacheClearFailed"),
      );
    } finally {
      setCacheBusyId(null);
    }
  };

  const handleRebookVoucher = async () => {
    if (!selectedItem) return;
    setVoucherBusy(true);
    try {
      await runRebookItem({ data: { itemId: selectedItem.id } });
      toast.success(t("clientDetail.voucher.toasts.rebooked"));
      setSelectedItem(null);
      await invalidateAll();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("clientDetail.voucher.toasts.rebookFailed"),
      );
    } finally {
      setVoucherBusy(false);
    }
  };

  const handleTestConnection = async () => {
    setBusy(true);
    try {
      const result = await runTestConnection({ data: { clientId: id } });
      if (result.ok) {
        toast.success(
          result.companyName
            ? t("clientDetail.toasts.connectionOkWithCompany", { company: result.companyName })
            : t("clientDetail.toasts.connectionOk"),
        );
      } else {
        toast.error(result.error ?? t("clientDetail.toasts.connectionFailed"));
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
      toast.success(t("clientDetail.toasts.keyUpdated"));
      setNewKey("");
      setKeyDialogOpen(false);
      await invalidateAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("clientDetail.toasts.keyFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!detail || deleteConfirm !== detail.client.name) return;
    setBusy(true);
    try {
      await runDelete({ data: { id, confirmName: deleteConfirm } });
      toast.success(t("clientDetail.toasts.clientDeleted"));
      await navigate({ to: "/clients" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("clientDetail.toasts.deleteFailed"));
      setBusy(false);
    }
  };

  const handlePurge = async () => {
    if (!detail || purgeConfirm !== detail.client.name) return;
    setBusy(true);
    try {
      await runPurge({ data: { id, confirmName: purgeConfirm } });
      toast.success(t("clientDetail.toasts.clientPurged"));
      await navigate({ to: "/clients" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("clientDetail.toasts.purgeFailed"));
      setBusy(false);
    }
  };

  if (isLoading || !detail) {
    return <div className="text-sm text-muted-foreground">{t("clientDetail.loading")}</div>;
  }

  if (isLabRoute) return <Outlet />;

  const { client, credential } = detail;
  const profileCategories = profile?.categories ?? [];
  const enabledIds = profile?.enabledCategoryIds ?? [];
  const contactRows = contacts ?? [];
  const pendingRows = pending ?? [];

  return (
    <div>
      <PageHeader
        title={client.name}
        description={`${client.legal_form ?? "—"} · ${client.business_type ? t(`constants.businessTypes.${client.business_type}`) : "—"}`}
        actions={
          <div className="flex items-center gap-2">
            {credential ? (
              <Badge
                variant="outline"
                className="gap-1"
                title={
                  pendingVoucherCount?.error
                    ? t("clientDetail.pendingVouchers.tooltipError", {
                        error: pendingVoucherCount.error,
                      })
                    : t("clientDetail.pendingVouchers.tooltipOk")
                }
              >
                <FileText className="h-3 w-3" />
                {pendingVoucherCount?.count != null
                  ? `${pendingVoucherCount.count} ${t("clientDetail.pendingVouchers.label")}`
                  : pendingVoucherCount?.error
                    ? t("clientDetail.pendingVouchers.unavailable")
                    : "…"}
              </Badge>
            ) : null}
            <ClientStatusBadge value={client.status} />
            {id === SANDBOX_CLIENT_ID ? (
              <>
                <Button variant="outline" asChild>
                  <Link to="/clients/$id/lab" params={{ id }}>
                    <FlaskConical className="mr-2 h-4 w-4" /> Pipeline Lab
                  </Link>
                </Button>
                <AlertDialog open={clearTestDataOpen} onOpenChange={setClearTestDataOpen}>
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive">
                      <Trash2 className="mr-2 h-4 w-4" /> Clear Test Data
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Clear all sandbox pipeline data?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Deletes pipeline_runs, run_items, pipeline_run_logs, voucher_extractions,
                        pending_contacts, contact_enrichment_suggestions, booking_patterns, and
                        contact_aliases — scoped strictly to this sandbox client only. Lexware
                        data is not affected. Cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => void handleClearTestData()}
                        disabled={clearingTestData}
                      >
                        {clearingTestData && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Yes, clear it
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            ) : null}
            <Button
              variant="outline"
              onClick={() => void handleTriggerRun()}
              disabled={busy || contactsOnlyBusy}
            >
              <Play className="mr-2 h-4 w-4" />
              {busy && runBatchCount > 0
                ? t("clientDetail.startRunBatch", { count: runBatchCount })
                : t("clientDetail.startRun")}
            </Button>
            <Button
              variant="outline"
              onClick={() => void handleTriggerContactsOnlyRun()}
              disabled={busy || contactsOnlyBusy}
              title={t("clientDetail.contactsOnlyRunHint")}
            >
              {contactsOnlyBusy ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="mr-2 h-4 w-4" />
              )}
              {contactsOnlyBusy && contactsOnlyBatchCount > 0
                ? t("clientDetail.startRunBatch", { count: contactsOnlyBatchCount })
                : t("clientDetail.startContactsOnlyRun")}
            </Button>
            {(() => {
              const activeRun = runs?.find((r) => r.status === "running");
              if (!activeRun) return null;
              return (
                <Button
                  variant="destructive"
                  onClick={() => void handleCancelRun(activeRun.id)}
                  disabled={cancelling || activeRun.cancel_requested}
                >
                  {cancelling ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Square className="mr-2 h-4 w-4" />
                  )}
                  {activeRun.cancel_requested
                    ? t("clientDetail.runCancelling")
                    : t("clientDetail.stopRun")}
                </Button>
              );
            })()}
            <Button variant="outline" onClick={() => void handleToggleStatus()} disabled={busy}>
              {client.status === "active" ? t("clientDetail.pause") : t("clientDetail.activate")}
            </Button>
          </div>
        }
      />

      {liveRunId && (liveLogs?.length ?? 0) > 0 && (
        <div className="mb-4">
          <RunLiveProgress logs={liveLogs ?? []} status={liveRun?.status ?? "running"} />
        </div>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="settings">{t("clientDetail.tabs.settings")}</TabsTrigger>
          <TabsTrigger value="categories">
            {t("clientDetail.tabs.categories")}
            {enabledIds.length > 0 ? ` (${enabledIds.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="contacts">
            {t("clientDetail.tabs.contacts")}
            {pendingRows.length > 0
              ? ` (${pendingRows.length} ${t("clientDetail.contactsOpenSuffix")})`
              : ""}
          </TabsTrigger>
          <TabsTrigger value="runs">{t("clientDetail.tabs.runs")}</TabsTrigger>
          <TabsTrigger value="debug">{t("clientDetail.tabs.debug")}</TabsTrigger>
          <TabsTrigger value="review">{t("clientDetail.tabs.review")}</TabsTrigger>
          <TabsTrigger value="notes">
            {t("clientDetail.tabs.notes")}
            {(notes?.length ?? 0) > 0 ? ` (${notes!.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="invoices">
            {t("clientDetail.tabs.invoices")}
            {(invoices?.length ?? 0) > 0 ? ` (${invoices!.length})` : ""}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="settings" className="mt-4 space-y-4">
          {form && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("clientDetail.masterData.title")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>{t("clientDetail.masterData.name")}</Label>
                    <Input
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t("clientDetail.masterData.legalForm")}</Label>
                    <Select
                      value={form.legalForm}
                      onValueChange={(v) => setForm({ ...form, legalForm: v })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t("clientDetail.masterData.selectPlaceholder")} />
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
                    <Label>{t("clientDetail.masterData.businessType")}</Label>
                    <Select
                      value={form.businessType}
                      onValueChange={(v) => setForm({ ...form, businessType: v })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t("clientDetail.masterData.selectPlaceholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        {BUSINESS_TYPES.map((bt) => (
                          <SelectItem key={bt.value} value={bt.value}>
                            {t(`constants.businessTypes.${bt.value}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>{t("clientDetail.masterData.automation")}</Label>
                    <Select
                      value={form.schedule}
                      onValueChange={(v) => setForm({ ...form, schedule: v })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SCHEDULES.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {t(`constants.schedules.${s.value}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>{t("clientDetail.masterData.supervised")}</Label>
                    <div className="flex h-9 items-center gap-2">
                      <Switch
                        checked={form.supervised}
                        onCheckedChange={(v) => setForm({ ...form, supervised: v })}
                      />
                      <span className="text-sm text-muted-foreground">
                        {form.supervised
                          ? t("clientDetail.masterData.supervisedOn")
                          : t("clientDetail.masterData.supervisedOff")}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>{t("clientDetail.masterData.claudeModel")}</Label>
                    <Select
                      value={form.claudeModel || "__default"}
                      onValueChange={(v) =>
                        setForm({ ...form, claudeModel: v === "__default" ? "" : v })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__default">
                          {t("clientDetail.masterData.claudeModelDefault")}
                        </SelectItem>
                        {claudeModelsError ? (
                          <div className="px-2 py-1.5 text-xs text-destructive">
                            {t("clientDetail.masterData.claudeModelsError", {
                              error: claudeModelsError,
                            })}
                          </div>
                        ) : (
                          claudeModels.map((m) => (
                            <SelectItem key={m.id} value={m.id}>
                              {m.displayName}
                            </SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>{t("clientDetail.masterData.ownVatId")}</Label>
                    <Input
                      value={form.ownVatId}
                      onChange={(e) => setForm({ ...form, ownVatId: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t("clientDetail.masterData.ownIbans")}</Label>
                    <Input
                      value={form.ownIbans}
                      onChange={(e) => setForm({ ...form, ownIbans: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t("clientDetail.masterData.monthlyFee")}</Label>
                    <Input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      placeholder="0,00"
                      value={form.monthlyFee}
                      onChange={(e) => setForm({ ...form, monthlyFee: e.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("clientDetail.masterData.monthlyFeeHint")}
                    </p>
                  </div>
                </div>

                <div className="border-t border-border pt-4">
                  <h3 className="mb-3 text-sm font-medium">
                    {t("clientDetail.masterData.contactSection")}
                  </h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label>{t("clientDetail.masterData.contactName")}</Label>
                      <Input
                        value={form.contactName}
                        onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("clientDetail.masterData.contactEmail")}</Label>
                      <Input
                        type="email"
                        value={form.contactEmail}
                        onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("clientDetail.masterData.contactPhone")}</Label>
                      <Input
                        value={form.contactPhone}
                        onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("clientDetail.masterData.billingEmail")}</Label>
                      <Input
                        type="email"
                        value={form.billingEmail}
                        onChange={(e) => setForm({ ...form, billingEmail: e.target.value })}
                      />
                      <p className="text-xs text-muted-foreground">
                        {t("clientDetail.masterData.billingEmailHint")}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="border-t border-border pt-4">
                  <h3 className="mb-3 text-sm font-medium">
                    {t("clientDetail.masterData.addressSection")}
                  </h3>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-2 sm:col-span-2">
                      <Label>{t("clientDetail.masterData.street")}</Label>
                      <Input
                        value={form.street}
                        onChange={(e) => setForm({ ...form, street: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("clientDetail.masterData.zip")}</Label>
                      <Input
                        value={form.zip}
                        onChange={(e) => setForm({ ...form, zip: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2 sm:col-span-2">
                      <Label>{t("clientDetail.masterData.city")}</Label>
                      <Input
                        value={form.city}
                        onChange={(e) => setForm({ ...form, city: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t border-border pt-4">
                  <h3 className="mb-3 text-sm font-medium">
                    {t("clientDetail.masterData.taxSection")}
                  </h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label>{t("clientDetail.masterData.steuernummer")}</Label>
                      <Input
                        value={form.steuernummer}
                        onChange={(e) => setForm({ ...form, steuernummer: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("clientDetail.masterData.filingFrequency")}</Label>
                      <Select
                        value={form.filingFrequency || "none"}
                        onValueChange={(v) =>
                          setForm({ ...form, filingFrequency: v === "none" ? "" : v })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue
                            placeholder={t("clientDetail.masterData.selectPlaceholder")}
                          />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">
                            {t("clientDetail.masterData.filingFrequencyNone")}
                          </SelectItem>
                          <SelectItem value="monthly">
                            {t("constants.filingFrequency.monthly")}
                          </SelectItem>
                          <SelectItem value="quarterly">
                            {t("constants.filingFrequency.quarterly")}
                          </SelectItem>
                          <SelectItem value="yearly">
                            {t("constants.filingFrequency.yearly")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>{t("clientDetail.masterData.nextVatDeadline")}</Label>
                      <Input
                        type="date"
                        value={form.nextVatDeadline}
                        onChange={(e) => setForm({ ...form, nextVatDeadline: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("clientDetail.masterData.lastFilingAt")}</Label>
                      <Input
                        type="date"
                        value={form.lastFilingAt}
                        onChange={(e) => setForm({ ...form, lastFilingAt: e.target.value })}
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-border px-4 py-2 sm:col-span-2">
                      <div>
                        <p className="text-sm font-medium">
                          {t("clientDetail.masterData.dauerfristverlaengerung")}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {t("clientDetail.masterData.dauerfristverlaengerungHint")}
                        </p>
                      </div>
                      <Checkbox
                        checked={form.dauerfristverlaengerung}
                        onCheckedChange={(checked) =>
                          setForm({ ...form, dauerfristverlaengerung: checked === true })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("clientDetail.masterData.steuerberaterName")}</Label>
                      <Input
                        value={form.steuerberaterName}
                        onChange={(e) => setForm({ ...form, steuerberaterName: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("clientDetail.masterData.steuerberaterEmail")}</Label>
                      <Input
                        type="email"
                        value={form.steuerberaterEmail}
                        onChange={(e) => setForm({ ...form, steuerberaterEmail: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("clientDetail.masterData.engagementStartedAt")}</Label>
                      <Input
                        type="date"
                        value={form.engagementStartedAt}
                        onChange={(e) => setForm({ ...form, engagementStartedAt: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                <Button onClick={() => void handleSaveSettings()} disabled={busy}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t("common.save")}
                </Button>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("clientDetail.historyBootstrap.title")}
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                {t("clientDetail.historyBootstrap.description")}
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              {historyProgress && (
                <p className="text-sm text-muted-foreground">
                  {t("clientDetail.historyBootstrap.progress", {
                    page: historyProgress.page + 1,
                    totalPages: historyProgress.totalPages,
                    patterns: historyProgress.patternsWritten,
                  })}
                </p>
              )}
              <Button
                variant="outline"
                onClick={() => void handleImportHistory()}
                disabled={historyBusy}
              >
                {historyBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {historyProgress
                  ? t("clientDetail.historyBootstrap.continueButton")
                  : t("clientDetail.historyBootstrap.startButton")}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("clientDetail.connection.title")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <code className="rounded bg-muted px-2 py-1">
                  {credential?.maskedKey ?? t("clientDetail.connection.noKey")}
                </code>
                {credential && <VerifyStatusBadge value={credential.last_verify_status} />}
                {credential?.last_verified_at && (
                  <span className="text-muted-foreground">
                    {t("clientDetail.connection.checkedAt", {
                      date: formatDateTime(credential.last_verified_at),
                    })}
                  </span>
                )}
              </div>
              {credential?.last_verify_error && (
                <p className="text-sm text-red-600 dark:text-red-400">
                  {credential.last_verify_error}
                </p>
              )}
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleTestConnection()}
                  disabled={busy}
                >
                  <RefreshCcw className="mr-2 h-4 w-4" />{" "}
                  {t("clientDetail.connection.testConnection")}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setKeyDialogOpen(true)}>
                  {t("clientDetail.connection.replaceKey")}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="border-destructive/40">
            <CardHeader>
              <CardTitle className="text-base text-destructive">
                {t("clientDetail.dangerZone.title")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-3 text-sm text-muted-foreground">
                {t("clientDetail.dangerZone.description")}
              </p>
              <Button variant="destructive" size="sm" onClick={() => setDeleteDialogOpen(true)}>
                <Trash2 className="mr-2 h-4 w-4" /> {t("clientDetail.dangerZone.deleteButton")}
              </Button>
              <div className="mt-4 border-t border-border pt-4">
                <p className="mb-3 text-sm text-muted-foreground">
                  {t("clientDetail.dangerZone.purgeHint")}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-destructive/40 text-destructive hover:bg-destructive/10"
                  onClick={() => setPurgeDialogOpen(true)}
                >
                  <Trash2 className="mr-2 h-4 w-4" /> {t("clientDetail.dangerZone.purgeButton")}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="categories" className="mt-4">
          <CategoryRecommendations clientId={id} />
          <CategoryEditor
            categories={profileCategories}
            enabledIds={enabledIds}
            onSave={async (ids) => {
              await runSaveProfile({ data: { clientId: id, categoryIds: ids } });
              toast.success(t("clientDetail.toasts.categoriesSaved"));
              await invalidateAll();
            }}
          />
        </TabsContent>

        <TabsContent value="contacts" className="mt-4 space-y-4">
          {pendingRows.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {t("clientDetail.pendingContacts.title", { count: pendingRows.length })}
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
                        {t("clientDetail.pendingContacts.waitingSince", {
                          count: p.invoice_count_waiting,
                          date: formatDateTime(p.first_seen_at),
                        })}
                      </p>
                    </div>
                    <Input
                      placeholder={t("clientDetail.pendingContacts.vatPlaceholder")}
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
                      {t("clientDetail.pendingContacts.resolve")}
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">
                {t("clientDetail.contacts.title", { count: contactRows.length })}
              </CardTitle>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleImportContacts()}
                disabled={busy}
              >
                <RefreshCcw className="mr-2 h-4 w-4" /> {t("clientDetail.contacts.importButton")}
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {contactRows.length === 0 ? (
                <EmptyState
                  title={t("clientDetail.contacts.emptyTitle")}
                  description={t("clientDetail.contacts.emptyDescription")}
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("clientDetail.contacts.table.name")}</TableHead>
                      <TableHead>{t("clientDetail.contacts.table.vatId")}</TableHead>
                      <TableHead>{t("clientDetail.contacts.table.role")}</TableHead>
                      <TableHead>{t("clientDetail.contacts.table.source")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {contactRows.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell className="font-medium">{c.name}</TableCell>
                        <TableCell>
                          {c.vat_id ?? (
                            <span className="text-amber-600 dark:text-amber-400">
                              {t("clientDetail.contacts.missing")}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {c.role_vendor && c.role_customer
                            ? t("clientDetail.contacts.roleVendorAndCustomer")
                            : c.role_vendor
                              ? t("clientDetail.contacts.roleVendor")
                              : t("clientDetail.contacts.roleCustomer")}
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
              <CardTitle className="text-base">
                {t("clientDetail.runsSection.lastRunsTitle")}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(runs ?? []).length === 0 ? (
                <EmptyState
                  title={t("clientDetail.runsSection.emptyTitle")}
                  description={t("clientDetail.runsSection.emptyDescription")}
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("clientDetail.runsSection.table.started")}</TableHead>
                      <TableHead>{t("clientDetail.runsSection.table.status")}</TableHead>
                      <TableHead className="text-right">
                        {t("clientDetail.runsSection.table.found")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t("clientDetail.runsSection.table.booked")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t("clientDetail.runsSection.table.waiting")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t("clientDetail.runsSection.table.failed")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t("clientDetail.runsSection.table.duration")}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(runs ?? []).slice(0, 15).map((run) => (
                      <TableRow key={run.id}>
                        <TableCell className="text-muted-foreground">
                          {formatDateTime(run.started_at)}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <RunStatusBadge value={run.status} />
                            {run.mode === "contacts_only" && (
                              <Badge variant="outline" className="text-xs">
                                {t("clientDetail.startContactsOnlyRun")}
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">{formatNumber(run.pdfs_found)}</TableCell>
                        <TableCell className="text-right">
                          {formatNumber(run.pdfs_booked)}
                        </TableCell>
                        <TableCell className="text-right">
                          {formatNumber(run.pdfs_skipped)}
                        </TableCell>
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
              <CardTitle className="text-base">
                {t("clientDetail.runsSection.lastItemsTitle")}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(items ?? []).length === 0 ? (
                <EmptyState
                  title={t("clientDetail.runsSection.emptyItemsTitle")}
                  description={t("clientDetail.runsSection.emptyItemsDescription")}
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("clientDetail.runsSection.itemsTable.date")}</TableHead>
                      <TableHead>{t("clientDetail.runsSection.itemsTable.vendor")}</TableHead>
                      <TableHead>{t("clientDetail.runsSection.itemsTable.category")}</TableHead>
                      <TableHead>{t("clientDetail.runsSection.itemsTable.tier")}</TableHead>
                      <TableHead>{t("clientDetail.runsSection.itemsTable.outcome")}</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(items ?? []).slice(0, 20).map((item) => (
                      <TableRow
                        key={item.id}
                        className="cursor-pointer"
                        onClick={() => openVoucher(item)}
                      >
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
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <div className="flex flex-wrap justify-end gap-2">
                            {item.outcome.startsWith("failed") ||
                            item.outcome === "permanently_failed" ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={cacheBusyId === item.id}
                                onClick={() => void handleClearAiCache(item.id)}
                              >
                                {cacheBusyId === item.id && (
                                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                )}
                                {t("clientDetail.runsSection.itemsTable.clearCache")}
                              </Button>
                            ) : null}
                            {item.outcome === "permanently_failed" && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={resetBusyId === item.id}
                                onClick={() => void handleResetPermanentlyFailed(item.id)}
                              >
                                {resetBusyId === item.id && (
                                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                )}
                                {t("clientDetail.runsSection.itemsTable.reset")}
                              </Button>
                            )}
                          </div>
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
              {t("clientDetail.runsSection.openExceptionsNotice", { count: exceptions!.length })}{" "}
              <a href="/exceptions" className="text-primary underline">
                {t("clientDetail.runsSection.openExceptionsLink")}
              </a>
            </p>
          )}
        </TabsContent>

        <TabsContent value="debug" className="mt-4">
          <RunDebugLog runs={runs ?? []} />
        </TabsContent>

        <TabsContent value="review" className="mt-4">
          <ReviewQueue clientId={id} />
        </TabsContent>

        <TabsContent value="notes" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("clientDetail.notes.addTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <textarea
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                rows={3}
                placeholder={t("clientDetail.notes.placeholder")}
                className="flex w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring"
              />
              <Button
                size="sm"
                onClick={() => void handleAddNote()}
                disabled={noteBusy || !noteBody.trim()}
              >
                {noteBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("clientDetail.notes.save")}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("clientDetail.notes.listTitle", { count: notes?.length ?? 0 })}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(notes ?? []).length === 0 ? (
                <EmptyState
                  title={t("clientDetail.notes.emptyTitle")}
                  description={t("clientDetail.notes.emptyDescription")}
                />
              ) : (
                <ul className="divide-y divide-border">
                  {(notes ?? []).map((n) => (
                    <li key={n.id} className="px-6 py-4">
                      <p className="text-sm">{n.body}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {n.author} · {formatDateTime(n.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="invoices" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("clientDetail.invoices.generateTitle")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label>{t("clientDetail.invoices.periodStart")}</Label>
                  <Input
                    type="date"
                    value={invoicePeriodStart}
                    onChange={(e) => setInvoicePeriodStart(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>{t("clientDetail.invoices.periodEnd")}</Label>
                  <Input
                    type="date"
                    value={invoicePeriodEnd}
                    onChange={(e) => setInvoicePeriodEnd(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>{t("clientDetail.invoices.amount")}</Label>
                  <Input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={invoiceAmount}
                    onChange={(e) => setInvoiceAmount(e.target.value)}
                  />
                </div>
              </div>
              <Button
                onClick={() => void handleGenerateInvoice()}
                disabled={invoiceBusy || !invoiceAmount}
              >
                {invoiceBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("clientDetail.invoices.generateButton")}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("clientDetail.invoices.listTitle", { count: invoices?.length ?? 0 })}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(invoices ?? []).length === 0 ? (
                <EmptyState
                  title={t("clientDetail.invoices.emptyTitle")}
                  description={t("clientDetail.invoices.emptyDescription")}
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("clientDetail.invoices.table.number")}</TableHead>
                      <TableHead>{t("clientDetail.invoices.table.period")}</TableHead>
                      <TableHead className="text-right">
                        {t("clientDetail.invoices.table.amount")}
                      </TableHead>
                      <TableHead>{t("clientDetail.invoices.table.status")}</TableHead>
                      <TableHead className="text-right">
                        {t("clientDetail.invoices.table.actions")}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(invoices ?? []).map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell className="font-medium">{inv.invoice_number}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {formatDate(inv.period_start)} – {formatDate(inv.period_end)}
                        </TableCell>
                        <TableCell className="text-right">{formatEur(inv.amount)}</TableCell>
                        <TableCell>
                          <InvoiceStatusBadge value={inv.status} />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void handleDownloadInvoice(inv.pdf_storage_path)}
                            >
                              {t("clientDetail.invoices.download")}
                            </Button>
                            {inv.status === "draft" && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void handleMarkSent(inv.id)}
                              >
                                {t("clientDetail.invoices.markSent")}
                              </Button>
                            )}
                            {inv.status === "sent" && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void handleMarkPaid(inv.id)}
                              >
                                {t("clientDetail.invoices.markPaid")}
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={keyDialogOpen} onOpenChange={setKeyDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("clientDetail.dialogs.replaceKey.title")}</DialogTitle>
            <DialogDescription>
              {t("clientDetail.dialogs.replaceKey.description")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="newKey">{t("clientDetail.dialogs.replaceKey.label")}</Label>
            <Input
              id="newKey"
              type="password"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setKeyDialogOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={() => void handleReplaceKey()} disabled={!newKey || busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("clientDetail.dialogs.replaceKey.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("clientDetail.dialogs.delete.title")}</DialogTitle>
            <DialogDescription>
              {t("clientDetail.dialogs.delete.description", { name: client.name })}
            </DialogDescription>
          </DialogHeader>
          <Input value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={deleteConfirm !== client.name || busy}
              onClick={() => void handleDelete()}
            >
              {t("clientDetail.dialogs.delete.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={purgeDialogOpen} onOpenChange={setPurgeDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("clientDetail.dialogs.purge.title")}</DialogTitle>
            <DialogDescription>
              {t("clientDetail.dialogs.purge.description", { name: client.name })}
            </DialogDescription>
          </DialogHeader>
          <Input value={purgeConfirm} onChange={(e) => setPurgeConfirm(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setPurgeDialogOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={purgeConfirm !== client.name || busy}
              onClick={() => void handlePurge()}
            >
              {t("clientDetail.dialogs.purge.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={selectedItem != null} onOpenChange={(open) => !open && setSelectedItem(null)}>
        <DialogContent className="max-w-lg">
          {selectedItem && (
            <>
              <DialogHeader>
                <DialogTitle>{selectedItem.vendor_name_extracted ?? "–"}</DialogTitle>
                <DialogDescription>
                  {t("clientDetail.voucher.voucherId", {
                    id: selectedItem.voucher_id ?? "–",
                  })}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-muted-foreground">
                      {t("clientDetail.voucher.amount")}
                    </p>
                    <p className="font-medium">{formatEur(selectedItem.total_gross)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      {t("clientDetail.voucher.taxType")}
                    </p>
                    <p className="font-medium">{selectedItem.tax_type ?? "–"}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      {t("clientDetail.voucher.tier")}
                    </p>
                    <TierBadge value={selectedItem.classification_tier} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      {t("clientDetail.voucher.outcome")}
                    </p>
                    <OutcomeBadge value={selectedItem.outcome} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      {t("clientDetail.voucher.tokens")}
                    </p>
                    <p className="font-medium">{formatNumber(selectedItem.tokens_used)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      {t("clientDetail.voucher.date")}
                    </p>
                    <p className="font-medium">{formatDateTime(selectedItem.created_at)}</p>
                  </div>
                </div>

                {selectedItem.error_detail && (
                  <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                    {selectedItem.error_detail}
                  </p>
                )}

                <div>
                  <p className="mb-1 text-xs text-muted-foreground">
                    {t("clientDetail.voucher.pdf")}
                  </p>
                  {selectedItem.voucher_id ? (
                    <ViewDocumentButton
                      fetchDoc={() => fetchRunItemDocument({ data: { itemId: selectedItem.id } })}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t("clientDetail.voucher.pdfMissing")}
                    </p>
                  )}
                </div>

                <div className="border-t border-border pt-3">
                  <p className="mb-2 text-xs text-muted-foreground">
                    {t("clientDetail.voucher.changeCategory")}
                  </p>
                  <div className="flex gap-2">
                    <Select value={voucherCategoryId} onValueChange={setVoucherCategoryId}>
                      <SelectTrigger className="flex-1">
                        <SelectValue placeholder={t("clientDetail.masterData.selectPlaceholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        {profileCategories.map((cat) => (
                          <SelectItem key={cat.id} value={cat.id}>
                            {cat.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      variant="outline"
                      disabled={
                        voucherBusy ||
                        !voucherCategoryId ||
                        voucherCategoryId === selectedItem.category_id
                      }
                      onClick={() => void handleChangeVoucherCategory()}
                    >
                      {t("clientDetail.voucher.apply")}
                    </Button>
                  </div>
                </div>
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setSelectedItem(null)}>
                  {t("common.close")}
                </Button>
                <Button disabled={voucherBusy} onClick={() => void handleRebookVoucher()}>
                  {voucherBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t("clientDetail.voucher.rebook")}
                </Button>
              </DialogFooter>
            </>
          )}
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
  const { t } = useT();
  // enabledIds === [] means "no restriction on file" (every category goes to
  // the AI) — show that honestly as every box checked, not every box empty,
  // so this reads as an opt-out list rather than something that must be
  // filled in before anything works. Saving with everything still checked
  // is a no-op either way (same as staying empty); only unchecking something
  // actually narrows what Claude is allowed to pick.
  const allIds = categories.map((c) => c.id);
  const [selected, setSelected] = useState<string[]>(enabledIds.length > 0 ? enabledIds : allIds);

  useEffect(() => {
    setSelected(enabledIds.length > 0 ? enabledIds : allIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabledIds]);
  const [saving, setSaving] = useState(false);

  if (categories.length === 0) {
    return (
      <EmptyState
        title={t("clientDetail.categoryEditor.emptyTitle")}
        description={t("clientDetail.categoryEditor.emptyDescription")}
      />
    );
  }

  return (
    <Card>
      <CardHeader>
        <p className="text-sm text-muted-foreground">
          {t("clientDetail.categoryEditor.description")}
        </p>
      </CardHeader>
      <CardContent className="pt-0">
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
                  {t("clientDetail.categoryEditor.usedThisMonth", {
                    count: cat.usageThisMonth ?? 0,
                  })}
                </span>
              )}
              <Badge variant="outline" className="text-xs">
                {cat.group_name}
              </Badge>
            </label>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            {t("clientDetail.categoryEditor.selectedCount", {
              count: selected.length,
              total: allIds.length,
            })}
          </p>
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
            {t("common.save")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
