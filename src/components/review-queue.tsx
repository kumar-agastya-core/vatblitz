// The "Freigaben" tab on client detail — §4 "Human review — one inbox,
// three card types": new vendors, contact enrichment, and Tier-D/
// supervised categorisation review. Every Approve routes through the
// server-side resume logic (resume-voucher.server.ts) — no re-extraction.
//
// Bulk approve: each item still has its own Approve/Reject buttons for
// one-off use, but every section also has a "select all" checkbox + a
// single "Approve selected" button. Selected items are booked ONE AT A
// TIME, awaited in sequence with a small gap between each — never
// Promise.all — because every approval here ends in a real Lexware PUT
// (via resumeAndBookVoucher), and Lexware's real limit is 2 req/s shared
// across every call. Firing N approvals in parallel from the browser would
// race that limit outside of any single call's own internal throttle.
// Sequential + a fixed gap is the queue.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2, UserPlus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/page-header";
import { ViewDocumentButton } from "@/components/view-document-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { listCategories } from "@/lib/categories.functions";
import {
  approveEnrichment,
  approvePendingReviewItem,
  approveVendorRequest,
  getEnrichmentDocument,
  getRunItemDocument,
  getVendorRequestDocument,
  listEnrichmentSuggestions,
  listPendingReviewItems,
  listVendorRequests,
  rejectEnrichment,
  rejectPendingReviewItem,
  rejectVendorRequest,
} from "@/lib/contact-requests.functions";
import { formatDateTime, formatEur } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";

// Gap between each sequential bulk approval — not a Lexware-official number,
// just enough headroom that a burst of fast, no-Lexware-call failures (e.g.
// "voucher no longer unchecked") can't itself become a tight loop. Matches
// the 300ms convention already used elsewhere in this codebase for other
// dedicated, non-orchestrator Lexware-adjacent calls.
const BULK_APPROVE_GAP_MS = 300;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// approvePendingReviewItem (and friends) don't throw when the actual
// Lexware booking fails (a locked/406/etc. voucher is a normal, expected
// outcome, not a server error) — they resolve with { ok: false, error }.
// Trusting "the call didn't throw" as "it succeeded" would fire a success
// toast even when nothing was actually booked.
function isFailedResumeResult(result: unknown): result is { ok: false; error?: string } {
  return (
    !!result &&
    typeof result === "object" &&
    "ok" in result &&
    (result as { ok: unknown }).ok === false
  );
}

function ActionButtons({
  onApprove,
  onReject,
  busy,
}: {
  onApprove: () => void;
  onReject: () => void;
  busy: boolean;
}) {
  const { t } = useT();
  return (
    <div className="flex gap-2">
      <Button size="sm" onClick={onApprove} disabled={busy}>
        {busy ? (
          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
        ) : (
          <Check className="mr-1.5 h-3.5 w-3.5" />
        )}
        {t("clientDetail.reviewQueue.approve")}
      </Button>
      <Button size="sm" variant="outline" onClick={onReject} disabled={busy}>
        <X className="mr-1.5 h-3.5 w-3.5" />
        {t("clientDetail.reviewQueue.reject")}
      </Button>
    </div>
  );
}

/** Section header bit: title, "select all" checkbox, and the bulk-approve
 * button/progress — reused by the enrichment and pending-review sections
 * (the ones the user actually books through Lexware and cares about
 * queuing safely; the new-vendor section keeps single-item actions only,
 * since approving a vendor request doesn't itself PUT a voucher here). */
function SectionSelectionBar({
  allIds,
  selected,
  onToggleAll,
  onApproveSelected,
  bulkBusy,
  bulkProgress,
}: {
  allIds: string[];
  selected: Set<string>;
  onToggleAll: (checked: boolean) => void;
  onApproveSelected: () => void;
  bulkBusy: boolean;
  bulkProgress: { done: number; total: number } | null;
}) {
  const { t } = useT();
  const selectedInSection = allIds.filter((id) => selected.has(id)).length;
  const allSelected = allIds.length > 0 && selectedInSection === allIds.length;
  const someSelected = selectedInSection > 0 && !allSelected;

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border pb-3">
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={allSelected ? true : someSelected ? "indeterminate" : false}
          onCheckedChange={(checked) => onToggleAll(checked === true)}
          disabled={bulkBusy || allIds.length === 0}
        />
        {t("clientDetail.reviewQueue.selectAll")}
      </label>
      <Button
        size="sm"
        variant="secondary"
        disabled={selectedInSection === 0 || bulkBusy}
        onClick={onApproveSelected}
      >
        {bulkBusy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
        {t("clientDetail.reviewQueue.approveSelected", { count: selectedInSection })}
      </Button>
      {bulkProgress && (
        <span className="text-xs text-muted-foreground">
          {t("clientDetail.reviewQueue.bulkProgress", {
            done: bulkProgress.done,
            total: bulkProgress.total,
          })}
        </span>
      )}
    </div>
  );
}

export function ReviewQueue({ clientId }: { clientId: string }) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);

  // Selection is per section — "select all" in Contact Enrichment never
  // touches Needs Review's checkboxes, and vice versa.
  const [selectedEnrichments, setSelectedEnrichments] = useState<Set<string>>(new Set());
  const [selectedReview, setSelectedReview] = useState<Set<string>>(new Set());

  // Which section (if any) is currently running its sequential bulk-approve
  // queue, plus live progress — drives every section's disabled state so
  // two bulk queues can never run at once (they'd share the same Lexware
  // rate limit).
  const [bulkSection, setBulkSection] = useState<"enrichment" | "review" | null>(null);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);

  const fetchVendorRequests = useServerFn(listVendorRequests);
  const runApproveVendor = useServerFn(approveVendorRequest);
  const runRejectVendor = useServerFn(rejectVendorRequest);
  const fetchEnrichments = useServerFn(listEnrichmentSuggestions);
  const runApproveEnrichment = useServerFn(approveEnrichment);
  const runRejectEnrichment = useServerFn(rejectEnrichment);
  const fetchPendingReview = useServerFn(listPendingReviewItems);
  const runApproveReview = useServerFn(approvePendingReviewItem);
  const runRejectReview = useServerFn(rejectPendingReviewItem);
  const fetchVendorDocument = useServerFn(getVendorRequestDocument);
  const fetchEnrichmentDocument = useServerFn(getEnrichmentDocument);
  const fetchReviewDocument = useServerFn(getRunItemDocument);
  const fetchCategories = useServerFn(listCategories);

  const { data: vendorRequests } = useQuery({
    queryKey: ["vendor-requests", clientId],
    queryFn: () => fetchVendorRequests({ data: { clientId } }),
  });
  const { data: enrichments } = useQuery({
    queryKey: ["enrichment-suggestions", clientId],
    queryFn: () => fetchEnrichments({ data: { clientId } }),
  });
  const { data: pendingReview } = useQuery({
    queryKey: ["pending-review", clientId],
    queryFn: () => fetchPendingReview({ data: { clientId } }),
  });
  // Lets a reviewer fix a wrong category right here instead of only ever
  // accept/reject what the AI proposed — approving a wrong pick as-is would
  // otherwise book it uncorrected every time. staleTime: the category list
  // barely changes within one review session.
  const { data: categoriesResult } = useQuery({
    queryKey: ["categories-for-review"],
    queryFn: () => fetchCategories(),
    staleTime: 60_000,
  });
  const availableCategories = categoriesResult?.categories ?? [];
  const [categoryOverrides, setCategoryOverrides] = useState<
    Record<string, { id: string; name: string } | undefined>
  >({});

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["vendor-requests", clientId] }),
      queryClient.invalidateQueries({ queryKey: ["enrichment-suggestions", clientId] }),
      queryClient.invalidateQueries({ queryKey: ["pending-review", clientId] }),
      queryClient.invalidateQueries({ queryKey: ["client-contacts", clientId] }),
      queryClient.invalidateQueries({ queryKey: ["run-items", clientId] }),
    ]);
  };

  const withBusy = async (id: string, fn: () => Promise<unknown>, successMsg: string) => {
    setBusyId(id);
    try {
      const result = await fn();
      if (isFailedResumeResult(result)) {
        toast.error(
          typeof result.error === "string"
            ? result.error
            : t("clientDetail.reviewQueue.actionFailed"),
        );
      } else {
        toast.success(successMsg);
      }
      await invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("clientDetail.reviewQueue.actionFailed"));
    } finally {
      setBusyId(null);
    }
  };

  /** Books every selected id in `ids`, one at a time, awaited in sequence
   * with a fixed gap between each — the actual queue. Never Promise.all. */
  const runBulkApprove = async (
    section: "enrichment" | "review",
    ids: string[],
    approveOne: (id: string) => Promise<unknown>,
    clearSelection: () => void,
  ) => {
    if (ids.length === 0 || bulkSection) return;
    setBulkSection(section);
    let okCount = 0;
    let failCount = 0;
    for (let i = 0; i < ids.length; i++) {
      setBulkProgress({ done: i, total: ids.length });
      try {
        const result = await approveOne(ids[i]!);
        if (isFailedResumeResult(result)) failCount++;
        else okCount++;
      } catch {
        failCount++;
      }
      setBulkProgress({ done: i + 1, total: ids.length });
      if (i < ids.length - 1) await sleep(BULK_APPROVE_GAP_MS);
    }
    clearSelection();
    setBulkSection(null);
    setBulkProgress(null);
    toast[failCount > 0 ? "warning" : "success"](
      t("clientDetail.reviewQueue.bulkDone", { ok: okCount, failed: failCount }),
    );
    await invalidate();
  };

  const totalCount =
    (vendorRequests?.length ?? 0) + (enrichments?.length ?? 0) + (pendingReview?.length ?? 0);

  if (totalCount === 0) {
    return (
      <Card>
        <CardContent className="p-0">
          <EmptyState
            title={t("clientDetail.reviewQueue.emptyTitle")}
            description={t("clientDetail.reviewQueue.emptyDescription")}
          />
        </CardContent>
      </Card>
    );
  }

  const enrichmentIds = (enrichments ?? []).map((s) => s.id);
  const reviewIds = (pendingReview ?? []).map((item) => item.id);
  const anyBulkRunning = bulkSection !== null;

  return (
    <div className="space-y-4">
      {(vendorRequests ?? []).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <UserPlus className="h-4 w-4" />
              {t("clientDetail.reviewQueue.newVendors", { count: vendorRequests!.length })}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {vendorRequests!.map((r) => {
              const profile = r.proposed_profile as unknown as {
                name: string;
                vatId: string | null;
                taxNumber: string | null;
                iban: string | null;
              };
              return (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                >
                  <div>
                    <p className="text-sm font-medium">{profile.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {profile.vatId ?? t("clientDetail.reviewQueue.noVatId")}
                      {" · "}
                      {t("clientDetail.reviewQueue.voucherCount", { count: r.voucher_ids.length })}
                      {" · "}
                      {formatDateTime(r.created_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <ViewDocumentButton
                      fetchDoc={() => fetchVendorDocument({ data: { requestId: r.id } })}
                    />
                    <ActionButtons
                      busy={busyId === r.id}
                      onApprove={() =>
                        void withBusy(
                          r.id,
                          () => runApproveVendor({ data: { requestId: r.id } }),
                          t("clientDetail.reviewQueue.vendorApproved"),
                        )
                      }
                      onReject={() =>
                        void withBusy(
                          r.id,
                          () => runRejectVendor({ data: { requestId: r.id } }),
                          t("clientDetail.reviewQueue.vendorRejected"),
                        )
                      }
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {(enrichments ?? []).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("clientDetail.reviewQueue.enrichments", { count: enrichments!.length })}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <SectionSelectionBar
              allIds={enrichmentIds}
              selected={selectedEnrichments}
              bulkBusy={anyBulkRunning}
              bulkProgress={bulkSection === "enrichment" ? bulkProgress : null}
              onToggleAll={(checked) =>
                setSelectedEnrichments(checked ? new Set(enrichmentIds) : new Set())
              }
              onApproveSelected={() =>
                void runBulkApprove(
                  "enrichment",
                  enrichmentIds.filter((id) => selectedEnrichments.has(id)),
                  (id) => runApproveEnrichment({ data: { suggestionId: id } }),
                  () => setSelectedEnrichments(new Set()),
                )
              }
            />
            {enrichments!.map((s) => {
              const diffs = s.diff as unknown as Array<{
                field: string;
                local: string | null;
                proposed: string;
                kind: "fill" | "conflict";
              }>;
              return (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                >
                  <div className="flex items-center gap-3">
                    <Checkbox
                      checked={selectedEnrichments.has(s.id)}
                      disabled={anyBulkRunning}
                      onCheckedChange={(checked) =>
                        setSelectedEnrichments((prev) => {
                          const next = new Set(prev);
                          if (checked === true) next.add(s.id);
                          else next.delete(s.id);
                          return next;
                        })
                      }
                    />
                    <div>
                      <p className="text-sm font-medium">
                        {diffs
                          .map((d) => `${d.field}: ${d.local ?? "–"} → ${d.proposed}`)
                          .join(", ")}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t("clientDetail.reviewQueue.evidenceCount", { count: s.evidence_count })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <ViewDocumentButton
                      fetchDoc={() => fetchEnrichmentDocument({ data: { suggestionId: s.id } })}
                    />
                    <ActionButtons
                      busy={busyId === s.id}
                      onApprove={() =>
                        void withBusy(
                          s.id,
                          () => runApproveEnrichment({ data: { suggestionId: s.id } }),
                          t("clientDetail.reviewQueue.enrichmentApproved"),
                        )
                      }
                      onReject={() =>
                        void withBusy(
                          s.id,
                          () => runRejectEnrichment({ data: { suggestionId: s.id } }),
                          t("clientDetail.reviewQueue.enrichmentRejected"),
                        )
                      }
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {(pendingReview ?? []).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("clientDetail.reviewQueue.pendingReview", { count: pendingReview!.length })}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <SectionSelectionBar
              allIds={reviewIds}
              selected={selectedReview}
              bulkBusy={anyBulkRunning}
              bulkProgress={bulkSection === "review" ? bulkProgress : null}
              onToggleAll={(checked) => setSelectedReview(checked ? new Set(reviewIds) : new Set())}
              onApproveSelected={() =>
                void runBulkApprove(
                  "review",
                  reviewIds.filter((id) => selectedReview.has(id)),
                  (id) => {
                    const override = categoryOverrides[id];
                    return runApproveReview({
                      data: {
                        itemId: id,
                        ...(override
                          ? { categoryOverrideId: override.id, categoryOverrideName: override.name }
                          : {}),
                      },
                    });
                  },
                  () => setSelectedReview(new Set()),
                )
              }
            />
            {pendingReview!.map((item) => {
              const override = categoryOverrides[item.id];
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                >
                  <div className="flex items-center gap-3">
                    <Checkbox
                      checked={selectedReview.has(item.id)}
                      disabled={anyBulkRunning}
                      onCheckedChange={(checked) =>
                        setSelectedReview((prev) => {
                          const next = new Set(prev);
                          if (checked === true) next.add(item.id);
                          else next.delete(item.id);
                          return next;
                        })
                      }
                    />
                    <div>
                      <p className="text-sm font-medium">{item.vendor_name_extracted ?? "–"}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.total_gross != null ? formatEur(item.total_gross) : ""}
                        {item.blocked_reason ? ` · ${item.blocked_reason}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {/* Defaults to the AI's own pick — changing it here is what
                        lets a wrong category get corrected AT approval time,
                        not just accepted or rejected outright. */}
                    <Select
                      value={override?.id ?? item.category_id ?? ""}
                      onValueChange={(id) => {
                        const cat = availableCategories.find((c) => c.id === id);
                        setCategoryOverrides((prev) => ({
                          ...prev,
                          [item.id]: cat ? { id: cat.id, name: cat.name } : undefined,
                        }));
                      }}
                    >
                      <SelectTrigger className="h-8 w-56 text-xs">
                        <SelectValue placeholder={item.category_name ?? "–"} />
                      </SelectTrigger>
                      <SelectContent>
                        {availableCategories.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.group_name ? `${c.group_name} > ${c.name}` : c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <ViewDocumentButton
                      fetchDoc={() => fetchReviewDocument({ data: { itemId: item.id } })}
                    />
                    <ActionButtons
                      busy={busyId === item.id}
                      onApprove={() =>
                        void withBusy(
                          item.id,
                          () =>
                            runApproveReview({
                              data: {
                                itemId: item.id,
                                ...(override
                                  ? {
                                      categoryOverrideId: override.id,
                                      categoryOverrideName: override.name,
                                    }
                                  : {}),
                              },
                            }),
                          t("clientDetail.reviewQueue.reviewApproved"),
                        )
                      }
                      onReject={() =>
                        void withBusy(
                          item.id,
                          () => runRejectReview({ data: { itemId: item.id } }),
                          t("clientDetail.reviewQueue.reviewRejected"),
                        )
                      }
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      <Badge variant="outline" className="text-xs">
        {t("clientDetail.reviewQueue.totalWaiting", { count: totalCount })}
      </Badge>
    </div>
  );
}
