// The "Freigaben" tab on client detail — §4 "Human review — one inbox,
// three card types": new vendors, contact enrichment, and Tier-D/
// supervised categorisation review. Every Approve routes through the
// server-side resume logic (resume-voucher.server.ts) — no re-extraction.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2, UserPlus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  approveEnrichment,
  approvePendingReviewItem,
  approveVendorRequest,
  listEnrichmentSuggestions,
  listPendingReviewItems,
  listVendorRequests,
  rejectEnrichment,
  rejectPendingReviewItem,
  rejectVendorRequest,
} from "@/lib/contact-requests.functions";
import { formatDateTime, formatEur } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";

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

export function ReviewQueue({ clientId }: { clientId: string }) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);

  const fetchVendorRequests = useServerFn(listVendorRequests);
  const runApproveVendor = useServerFn(approveVendorRequest);
  const runRejectVendor = useServerFn(rejectVendorRequest);
  const fetchEnrichments = useServerFn(listEnrichmentSuggestions);
  const runApproveEnrichment = useServerFn(approveEnrichment);
  const runRejectEnrichment = useServerFn(rejectEnrichment);
  const fetchPendingReview = useServerFn(listPendingReviewItems);
  const runApproveReview = useServerFn(approvePendingReviewItem);
  const runRejectReview = useServerFn(rejectPendingReviewItem);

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

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["vendor-requests", clientId] }),
      queryClient.invalidateQueries({ queryKey: ["enrichment-suggestions", clientId] }),
      queryClient.invalidateQueries({ queryKey: ["pending-review", clientId] }),
      queryClient.invalidateQueries({ queryKey: ["client-contacts", clientId] }),
      queryClient.invalidateQueries({ queryKey: ["run-items", clientId] }),
    ]);
  };

  // approvePendingReviewItem doesn't throw when the actual Lexware booking
  // fails (a locked/406/etc. voucher is a normal, expected outcome, not a
  // server error) — it resolves with { ok: false, error }. Trusting "the
  // call didn't throw" as "it succeeded" meant the success toast fired
  // even when the voucher was never actually booked. Check the resolved
  // value for that shape before deciding which toast to show; anything
  // that doesn't look like a ResumeResult (vendor/enrichment actions)
  // keeps behaving exactly as before.
  const withBusy = async (id: string, fn: () => Promise<unknown>, successMsg: string) => {
    setBusyId(id);
    try {
      const result = await fn();
      if (
        result &&
        typeof result === "object" &&
        "ok" in result &&
        (result as { ok: unknown }).ok === false
      ) {
        const errMsg =
          "error" in result && typeof (result as { error: unknown }).error === "string"
            ? (result as { error: string }).error
            : t("clientDetail.reviewQueue.actionFailed");
        toast.error(errMsg);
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
                  <div>
                    <p className="text-sm font-medium">
                      {diffs.map((d) => `${d.field}: ${d.local ?? "–"} → ${d.proposed}`).join(", ")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("clientDetail.reviewQueue.evidenceCount", { count: s.evidence_count })}
                    </p>
                  </div>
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
            {pendingReview!.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
              >
                <div>
                  <p className="text-sm font-medium">
                    {item.vendor_name_extracted ?? "–"} → {item.category_name ?? "–"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {item.total_gross != null ? formatEur(item.total_gross) : ""}
                    {item.blocked_reason ? ` · ${item.blocked_reason}` : ""}
                  </p>
                </div>
                <ActionButtons
                  busy={busyId === item.id}
                  onApprove={() =>
                    void withBusy(
                      item.id,
                      () => runApproveReview({ data: { itemId: item.id } }),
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
            ))}
          </CardContent>
        </Card>
      )}

      <Badge variant="outline" className="text-xs">
        {t("clientDetail.reviewQueue.totalWaiting", { count: totalCount })}
      </Badge>
    </div>
  );
}
