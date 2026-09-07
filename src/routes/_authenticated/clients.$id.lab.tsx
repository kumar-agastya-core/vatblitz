// Pipeline Lab — sandbox-only isolated pipeline test panel.
//
// HARD GATE: this page renders for exactly one client id. Not a feature
// flag, not a DB column — a hardcoded string check, first thing in the
// component. It is also not linked from any nav/sidebar — reachable only
// by typing the URL.
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";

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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  labFullChainFn,
  labListPendingVouchersFn,
  labFetchVoucherFn,
  labExtractFn,
  labMatchContactFn,
  labVendorRulesFn,
  labCategorizeFn,
  labDuplicateCheckFn,
  labMathCheckFn,
  labResolveCategoryFn,
  labPreviewPayloadFn,
  labAttachPdfFn,
  labClearTestDataFn,
  labListContactRequestsFn,
  labCreateContactRequestFn,
  labApproveContactRequestFn,
  labRejectContactRequestFn,
  labListEnrichmentSuggestionsFn,
  labCreateEnrichmentSuggestionFn,
  labApproveEnrichmentFn,
  labRejectEnrichmentFn,
  labListPendingReviewFn,
  labApprovePendingReviewFn,
  labRejectPendingReviewFn,
  labDisambiguateFn,
  labCheckCircuitBreakerFn,
} from "@/lib/pipeline-lab.functions";
import { SANDBOX_CLIENT_ID } from "@/lib/pipeline-lab.server";

export const Route = createFileRoute("/_authenticated/clients/$id/lab")({
  // Hard gate, not a feature flag: any client id other than the sandbox one
  // is redirected away before the page (or any of its data calls) ever
  // renders. This runs in beforeLoad, not inline in the component, so the
  // gate can't be bypassed by a conditional-hooks edge case.
  beforeLoad: ({ params }) => {
    if (params.id !== SANDBOX_CLIENT_ID) {
      throw redirect({ to: "/clients/$id", params: { id: params.id } });
    }
  },
  component: PipelineLabPage,
});

type Status = "idle" | "running" | "pass" | "fail" | "warn";

function statusBadge(status: Status) {
  const map: Record<Status, { label: string; className: string }> = {
    idle: { label: "IDLE", className: "bg-muted text-muted-foreground" },
    running: { label: "RUNNING", className: "bg-blue-500/15 text-blue-600" },
    pass: { label: "PASS", className: "bg-green-500/15 text-green-600" },
    fail: { label: "FAIL", className: "bg-destructive/15 text-destructive" },
    warn: { label: "WARN", className: "bg-amber-500/15 text-amber-600" },
  };
  const s = map[status];
  return (
    <Badge className={s.className}>
      {status === "running" ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
      {s.label}
    </Badge>
  );
}

function OutputBox({ output }: { output: unknown }) {
  if (output === null || output === undefined) return null;
  return (
    <pre className="mt-3 max-h-96 overflow-auto rounded-md border bg-muted p-3 text-xs">
      {typeof output === "string" ? output : JSON.stringify(output, null, 2)}
    </pre>
  );
}

function StepCard({
  number,
  title,
  description,
  children,
}: {
  number: number;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Badge variant="outline">Step {number}</Badge>
          {title}
        </CardTitle>
        <p className="text-sm text-muted-foreground">{description}</p>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(",")[1] ?? "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/** The fetch stage's data carries the raw PDF so the viewer panel can show
 * it — but dumping the whole base64 blob into the visible output box makes
 * it unreadable. Strip it there; the viewer already got its copy. */
function stripPdfBase64(data: unknown): unknown {
  if (data && typeof data === "object" && "pdfBase64" in data) {
    const { pdfBase64: _pdfBase64, ...rest } = data as Record<string, unknown>;
    return { ...rest, pdfBase64: "[omitted — see PDF viewer]" };
  }
  return data;
}

function PipelineLabPage() {
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const fullChain = useServerFn(labFullChainFn);
  const listPendingVouchers = useServerFn(labListPendingVouchersFn);
  const fetchVoucher = useServerFn(labFetchVoucherFn);
  const extract = useServerFn(labExtractFn);
  const matchContact = useServerFn(labMatchContactFn);
  const vendorRules = useServerFn(labVendorRulesFn);
  const categorize = useServerFn(labCategorizeFn);
  const duplicateCheck = useServerFn(labDuplicateCheckFn);
  const mathCheckFn = useServerFn(labMathCheckFn);
  const resolveCategory = useServerFn(labResolveCategoryFn);
  const previewPayload = useServerFn(labPreviewPayloadFn);
  const attachPdf = useServerFn(labAttachPdfFn);
  const clearTestData = useServerFn(labClearTestDataFn);
  const listContactRequests = useServerFn(labListContactRequestsFn);
  const createContactRequest = useServerFn(labCreateContactRequestFn);
  const approveContactRequest = useServerFn(labApproveContactRequestFn);
  const rejectContactRequest = useServerFn(labRejectContactRequestFn);
  const listEnrichmentSuggestions = useServerFn(labListEnrichmentSuggestionsFn);
  const createEnrichmentSuggestion = useServerFn(labCreateEnrichmentSuggestionFn);
  const approveEnrichment = useServerFn(labApproveEnrichmentFn);
  const rejectEnrichment = useServerFn(labRejectEnrichmentFn);
  const listPendingReview = useServerFn(labListPendingReviewFn);
  const approvePendingReview = useServerFn(labApprovePendingReviewFn);
  const rejectPendingReview = useServerFn(labRejectPendingReviewFn);
  const disambiguate = useServerFn(labDisambiguateFn);
  const checkCircuitBreaker = useServerFn(labCheckCircuitBreakerFn);

  function pushPdf(base64: string | null) {
    if (!base64) return;
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const blob = new Blob([bytes as unknown as BlobPart], { type: "application/pdf" });
    setPdfBlobUrl(URL.createObjectURL(blob));
  }

  async function handleClear() {
    setClearing(true);
    try {
      const result = await clearTestData({ data: { clientId: SANDBOX_CLIENT_ID } });
      if (result.ok) toast.success(`Cleared: ${result.tablesCleared.join(", ")}`);
      else toast.error(`Some tables failed to clear: ${JSON.stringify(result.tablesFailed)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Clear failed");
    } finally {
      setClearing(false);
      setClearOpen(false);
    }
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] gap-4 p-4">
      {/* Left panel — PDF viewer */}
      <div className="w-[38%] shrink-0">
        <Card className="h-full">
          <CardHeader>
            <CardTitle className="text-base">PDF Viewer</CardTitle>
          </CardHeader>
          <CardContent className="h-[calc(100%-4rem)]">
            {pdfBlobUrl ? (
              <iframe
                src={pdfBlobUrl}
                className="h-full w-full rounded border"
                title="PDF preview"
              />
            ) : (
              <div className="flex h-full items-center justify-center rounded border border-dashed text-sm text-muted-foreground">
                PDF will appear here when a step produces one
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Right panel — steps */}
      <div className="flex-1 space-y-4 overflow-y-auto pr-2">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <h1 className="text-2xl font-bold">🧪 Pipeline Lab</h1>
            <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
              <AlertDialogTrigger asChild>
                <Button variant="destructive" size="sm">
                  <Trash2 className="mr-1 h-4 w-4" /> Clear Test Data
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Clear all sandbox pipeline data?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Deletes pipeline_runs, run_items, pipeline_run_logs, voucher_extractions,
                    pending_contacts, contact_enrichment_suggestions, booking_patterns, and
                    contact_aliases — scoped strictly to the sandbox client only. Lexware data is
                    not affected. Cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleClear} disabled={clearing}>
                    {clearing ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
                    Yes, clear it
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
          <p className="text-sm text-muted-foreground">
            Sandbox testing environment — each step runs independently and calls the same production
            helpers the real pipeline uses.
          </p>
        </div>

        <FullChainCard
          onList={listPendingVouchers}
          onRun={fullChain}
          onPdf={pushPdf}
          onCreateContactRequest={createContactRequest}
          onApproveContactRequest={approveContactRequest}
        />

        <Step0 onList={listPendingVouchers} onRun={fetchVoucher} onPdf={pushPdf} />
        <Step1 onRun={extract} onPdf={pushPdf} />
        <Step2 onRun={matchContact} />
        <Step3 onRun={vendorRules} />
        <Step4 onRun={categorize} />
        <Step5 onRun={duplicateCheck} />
        <Step6 onRun={mathCheckFn} />
        <Step7 onRun={resolveCategory} />
        <Step8 onRun={previewPayload} />
        <Step9 onRun={attachPdf} onPdf={pushPdf} />

        <div className="pt-2">
          <h2 className="text-lg font-bold">Approval loops & edge cases</h2>
          <p className="text-sm text-muted-foreground">
            Unlike the steps above, these actually write real data when approved — a real Lexware
            contact, a real booking. That's unavoidable: these loops only exist to be
            approved/rejected.
          </p>
        </div>
        <ContactRequestCard
          onList={listContactRequests}
          onCreate={createContactRequest}
          onApprove={approveContactRequest}
          onReject={rejectContactRequest}
        />
        <EnrichmentCard
          onList={listEnrichmentSuggestions}
          onCreate={createEnrichmentSuggestion}
          onApprove={approveEnrichment}
          onReject={rejectEnrichment}
        />
        <SupervisedReviewCard
          onList={listPendingReview}
          onApprove={approvePendingReview}
          onReject={rejectPendingReview}
        />
        <DisambiguationCard onRun={disambiguate} />
        <CircuitBreakerCard onRun={checkCircuitBreaker} />
      </div>
    </div>
  );
}

// Each step below owns its own local state — no shared state except the
// explicit "onPdf" callback for steps that produce a PDF.

type PendingVoucher = {
  id: string;
  voucherType: string;
  voucherStatus: string;
  contactName: string | null;
  voucherDate: string | null;
  totalAmount: number | null;
};

const CHAIN_STAGE_LABELS: Record<string, string> = {
  fetch: "Fetch",
  extraction: "Extraction",
  contactMatch: "Contact Match",
  vendorRules: "Vendor Rules",
  categorize: "Categorize",
  categoryResolve: "Category Resolve",
  payload: "Payload",
};
const CHAIN_STAGE_ORDER = [
  "fetch",
  "extraction",
  "contactMatch",
  "vendorRules",
  "categorize",
  "categoryResolve",
  "payload",
];

type ChainStageResult = { status: "pass" | "warn" | "fail"; data?: unknown; error?: string };

function FullChainCard({
  onList,
  onRun,
  onPdf,
  onCreateContactRequest,
  onApproveContactRequest,
}: {
  onList: (a: { data: { clientId: string } }) => Promise<unknown>;
  onRun: (a: {
    data: { clientId: string; voucherId?: string; pdfBase64?: string; stopAfter?: string };
  }) => Promise<unknown>;
  onPdf: (b64: string | null) => void;
  onCreateContactRequest: (a: { data: Record<string, unknown> }) => Promise<unknown>;
  onApproveContactRequest: (a: {
    data: { clientId: string; requestId: string };
  }) => Promise<unknown>;
}) {
  const [voucherId, setVoucherId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [listStatus, setListStatus] = useState<Status>("idle");
  const [pending, setPending] = useState<PendingVoucher[] | null>(null);
  // How many stages to run this time — the whole point is growing this by
  // one at a time, reading the real output at each boundary, and only then
  // deciding the next stage is worth trusting.
  const [stopAfterIndex, setStopAfterIndex] = useState(0);
  const [result, setResult] = useState<{
    stages: Record<string, ChainStageResult>;
    stoppedAt: string | null;
    haltedByRequest: string | null;
  } | null>(null);

  async function loadZuPruefen() {
    setListStatus("running");
    try {
      const list = (await onList({ data: { clientId: SANDBOX_CLIENT_ID } })) as PendingVoucher[];
      setPending(list);
      setListStatus(list.length > 0 ? "pass" : "warn");
    } catch (e) {
      setPending(null);
      setListStatus("fail");
    }
  }

  async function run(vId?: string) {
    setStatus("running");
    setResult(null);
    try {
      const data: { clientId: string; voucherId?: string; pdfBase64?: string; stopAfter?: string } =
        {
          clientId: SANDBOX_CLIENT_ID,
          stopAfter: CHAIN_STAGE_ORDER[stopAfterIndex] ?? "payload",
        };
      if (vId) {
        data.voucherId = vId;
        setVoucherId(vId);
      } else if (voucherId) data.voucherId = voucherId;
      else if (file) {
        const b64 = await fileToBase64(file);
        data.pdfBase64 = b64;
        // Uploaded directly (no voucherId) — the chain has no "fetch" stage
        // to report a PDF back through in this case, so show it from the
        // local file immediately, same as Step 1/9's own upload handling.
        onPdf(b64);
      }
      const r = (await onRun({ data })) as {
        stages: Record<string, ChainStageResult>;
        stoppedAt: string | null;
        haltedByRequest: string | null;
      };
      setResult(r);
      const fetchStage = r.stages["fetch"] as ChainStageResult | undefined;
      const fetchData = fetchStage?.data as { hasFile?: boolean; pdfBase64?: string } | undefined;
      if (fetchData?.pdfBase64) onPdf(fetchData.pdfBase64);
      else if (fetchData?.hasFile === false) onPdf(null);
      setStatus(r.stoppedAt ? "fail" : "pass");
    } catch (e) {
      setResult(null);
      setStatus("fail");
    }
  }

  return (
    <Card className="border-2 border-primary/30">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Badge>Incremental Chain</Badge>
          Grow the tested prefix one stage at a time
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Always starts from pulling the voucher. Pick how many stages to run below, read the real
          output, judge if it's actually correct yourself — then bump it up by one and re-run to
          check the next stage against real data from the last one, not hand-typed input.
        </p>
      </CardHeader>
      <CardContent>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={loadZuPruefen} disabled={listStatus === "running"}>
            {listStatus === "running" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              "Load Zu prüfen"
            )}
          </Button>
          {listStatus !== "idle" ? statusBadge(listStatus) : null}
        </div>

        {pending && pending.length > 0 ? (
          <div className="mt-3 max-h-64 overflow-auto rounded-md border">
            {pending.map((v) => (
              <button
                key={v.id}
                onClick={() => setVoucherId(v.id)}
                disabled={status === "running"}
                className={`flex w-full items-center justify-between gap-2 border-b px-3 py-2 text-left text-sm last:border-b-0 hover:bg-muted disabled:opacity-50 ${voucherId === v.id ? "bg-muted" : ""}`}
              >
                <span className="truncate">{v.contactName ?? "Unbekannt"}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {v.voucherDate ?? "—"} ·{" "}
                  {v.totalAmount != null ? `€${v.totalAmount.toFixed(2)}` : "—"}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        <details className="mt-3" open={!voucherId}>
          <summary className="cursor-pointer text-xs text-muted-foreground">
            Or set a voucher ID / uploaded PDF directly
          </summary>
          <div className="mt-2 flex flex-wrap gap-2">
            <Input
              placeholder="Voucher ID"
              value={voucherId}
              onChange={(e) => setVoucherId(e.target.value)}
              className="max-w-xs"
            />
            <Input
              type="file"
              accept="application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
        </details>

        <div className="mt-3">
          <p className="mb-1 text-xs font-medium text-muted-foreground">Run through:</p>
          <div className="flex flex-wrap gap-1">
            {CHAIN_STAGE_ORDER.map((name, i) => (
              <button
                key={name}
                onClick={() => setStopAfterIndex(i)}
                className={`rounded-md border px-2 py-1 text-xs ${
                  i === stopAfterIndex
                    ? "border-primary bg-primary text-primary-foreground"
                    : "hover:bg-muted"
                }`}
              >
                {i + 1}. {CHAIN_STAGE_LABELS[name]}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <Button
            onClick={() => void run()}
            disabled={status === "running" || (!voucherId && !file)}
          >
            {status === "running" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              `Run through "${CHAIN_STAGE_LABELS[CHAIN_STAGE_ORDER[stopAfterIndex] ?? "payload"]}"`
            )}
          </Button>
          {status !== "idle" ? statusBadge(status) : null}
        </div>

        {result ? (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              {CHAIN_STAGE_ORDER.map((name) => {
                const stage = result.stages[name];
                return (
                  <div
                    key={name}
                    className="flex items-center gap-1 rounded-md border px-2 py-1 text-xs"
                  >
                    <span>{CHAIN_STAGE_LABELS[name]}</span>
                    {stage ? statusBadge(stage.status) : statusBadge("idle")}
                  </div>
                );
              })}
            </div>
            {result.stoppedAt ? (
              <p className="text-sm font-semibold text-destructive">
                ✗ Broke at "{CHAIN_STAGE_LABELS[result.stoppedAt] ?? result.stoppedAt}" —{" "}
                {(result.stages[result.stoppedAt] as ChainStageResult | undefined)?.error}
              </p>
            ) : (
              <p className="text-sm font-semibold text-green-600">
                ✓ Ran cleanly through "{CHAIN_STAGE_LABELS[result.haltedByRequest ?? ""] ?? "—"}" —
                read the output below and judge if it's actually right.
              </p>
            )}

            {/* Each stage that ran gets its own visible output — this is
                the part that matters: judge correctness yourself, per
                stage, not just "did it throw". */}
            {CHAIN_STAGE_ORDER.map((name) => {
              const stage = result.stages[name];
              if (!stage) return null;
              return (
                <div key={name} className="rounded-md border p-2">
                  <div className="mb-1 flex items-center gap-2 text-sm font-medium">
                    {CHAIN_STAGE_LABELS[name]} {statusBadge(stage.status)}
                  </div>
                  {stage.error ? (
                    <p className="text-sm text-destructive">{stage.error}</p>
                  ) : (
                    <OutputBox output={stripPdfBase64(stage.data)} />
                  )}
                  {name === "contactMatch" &&
                  !stage.error &&
                  !(stage.data as { contactId?: string } | undefined)?.contactId ? (
                    <InlineContactRequestWidget
                      voucherId={voucherId}
                      extraction={
                        (result.stages["extraction"] as ChainStageResult | undefined)?.data as
                          | {
                              result?: {
                                vendorName?: string | null;
                                vatId?: string | null;
                                taxNumber?: string | null;
                                iban?: string | null;
                              };
                            }
                          | undefined
                      }
                      onCreate={onCreateContactRequest}
                      onApprove={onApproveContactRequest}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Step0({
  onList,
  onRun,
  onPdf,
}: {
  onList: (a: { data: { clientId: string } }) => Promise<unknown>;
  onRun: (a: { data: { clientId: string; voucherId: string } }) => Promise<unknown>;
  onPdf: (b64: string | null) => void;
}) {
  const [voucherId, setVoucherId] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<unknown>(null);
  const [listStatus, setListStatus] = useState<Status>("idle");
  const [pending, setPending] = useState<PendingVoucher[] | null>(null);

  async function loadZuPruefen() {
    setListStatus("running");
    try {
      const result = (await onList({ data: { clientId: SANDBOX_CLIENT_ID } })) as PendingVoucher[];
      setPending(result);
      setListStatus(result.length > 0 ? "pass" : "warn");
    } catch (e) {
      setPending(null);
      setListStatus("fail");
      setOutput(e instanceof Error ? e.message : String(e));
    }
  }

  async function run(id: string) {
    setVoucherId(id);
    setStatus("running");
    try {
      const result = (await onRun({ data: { clientId: SANDBOX_CLIENT_ID, voucherId: id } })) as {
        hasFile: boolean;
        pdfBase64: string | null;
      };
      setOutput(result);
      onPdf(result.pdfBase64);
      setStatus(result.hasFile ? "pass" : "warn");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <StepCard
      number={0}
      title="Lexware Fetch"
      description="Pick a voucher currently sitting in Zu prüfen — no UUID typing"
    >
      <div className="flex items-center gap-2">
        <Button variant="outline" onClick={loadZuPruefen} disabled={listStatus === "running"}>
          {listStatus === "running" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            "Load Zu prüfen"
          )}
        </Button>
        {listStatus !== "idle" ? statusBadge(listStatus) : null}
        {pending ? (
          <span className="text-sm text-muted-foreground">{pending.length} voucher(s)</span>
        ) : null}
      </div>

      {pending && pending.length > 0 ? (
        <div className="mt-3 max-h-64 overflow-auto rounded-md border">
          {pending.map((v) => (
            <button
              key={v.id}
              onClick={() => void run(v.id)}
              disabled={status === "running"}
              className="flex w-full items-center justify-between gap-2 border-b px-3 py-2 text-left text-sm last:border-b-0 hover:bg-muted disabled:opacity-50"
            >
              <span className="truncate">{v.contactName ?? "Unbekannt"}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {v.voucherDate ?? "—"} ·{" "}
                {v.totalAmount != null ? `€${v.totalAmount.toFixed(2)}` : "—"}
              </span>
              {voucherId === v.id ? statusBadge(status) : null}
            </button>
          ))}
        </div>
      ) : null}

      <details className="mt-3">
        <summary className="cursor-pointer text-xs text-muted-foreground">
          Or fetch by voucher ID directly
        </summary>
        <div className="mt-2 flex gap-2">
          <Input
            placeholder="Lexware Voucher ID (UUID)"
            value={voucherId}
            onChange={(e) => setVoucherId(e.target.value)}
          />
          <Button onClick={() => void run(voucherId)} disabled={status === "running" || !voucherId}>
            {status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Run"}
          </Button>
          {statusBadge(status)}
        </div>
      </details>

      <OutputBox output={output} />
    </StepCard>
  );
}

function Step1({
  onRun,
  onPdf,
}: {
  onRun: (a: { data: { clientId: string; pdfBase64: string } }) => Promise<unknown>;
  onPdf: (b64: string | null) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<unknown>(null);

  async function run() {
    if (!file) return;
    setStatus("running");
    try {
      const b64 = await fileToBase64(file);
      onPdf(b64);
      const result = (await onRun({ data: { clientId: SANDBOX_CLIENT_ID, pdfBase64: b64 } })) as {
        result: { vendorName: string | null; totalGross: number | null } | null;
      };
      setOutput(result);
      const r = result.result;
      setStatus(r && r.vendorName && r.totalGross != null ? "pass" : r ? "warn" : "fail");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <StepCard
      number={1}
      title="Extraction"
      description="ZUGFeRD → Gemini → Claude fallback cascade"
    >
      <div className="flex gap-2">
        <Input
          type="file"
          accept="application/pdf"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <Button onClick={run} disabled={status === "running" || !file}>
          {status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Run"}
        </Button>
        {statusBadge(status)}
      </div>
      <OutputBox output={output} />
    </StepCard>
  );
}

function Step2({
  onRun,
}: {
  onRun: (a: { data: { clientId: string; vendorName: string } }) => Promise<unknown>;
}) {
  const [vendorName, setVendorName] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<unknown>(null);

  async function run() {
    setStatus("running");
    try {
      const result = (await onRun({ data: { clientId: SANDBOX_CLIENT_ID, vendorName } })) as {
        debug: { matched: boolean; matchedVia: string | null };
      };
      setOutput(result);
      setStatus(
        !result.debug.matched ? "fail" : result.debug.matchedVia === "exact" ? "pass" : "warn",
      );
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <StepCard
      number={2}
      title="Contact Matching"
      description="Exact → normName → alias → fuzzy ladder"
    >
      <div className="flex gap-2">
        <Input
          placeholder="Vendor Name (raw, e.g. Deutsche Post AG)"
          value={vendorName}
          onChange={(e) => setVendorName(e.target.value)}
        />
        <Button onClick={run} disabled={status === "running" || !vendorName}>
          {status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Run"}
        </Button>
        {statusBadge(status)}
      </div>
      <OutputBox output={output} />
    </StepCard>
  );
}

function Step3({
  onRun,
}: {
  onRun: (a: { data: { clientId: string; resolvedContactName: string } }) => Promise<unknown>;
}) {
  const [name, setName] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<unknown>(null);

  async function run() {
    setStatus("running");
    try {
      const result = (await onRun({
        data: { clientId: SANDBOX_CLIENT_ID, resolvedContactName: name },
      })) as {
        totalRulesLoaded: number;
        rulesFired: unknown[];
      };
      setOutput(result);
      setStatus(result.totalRulesLoaded > 0 && result.rulesFired.length === 0 ? "warn" : "pass");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <StepCard
      number={3}
      title="Vendor Rules"
      description="buildVendorRuleBlock() — only the matching vendor's rule(s) fire"
    >
      <div className="flex gap-2">
        <Input
          placeholder="Resolved Contact Name (canonical)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button onClick={run} disabled={status === "running" || !name}>
          {status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Run"}
        </Button>
        {statusBadge(status)}
      </div>
      <OutputBox output={output} />
    </StepCard>
  );
}

function Step4({
  onRun,
}: {
  onRun: (a: { data: { clientId: string; invoiceJson: string } }) => Promise<unknown>;
}) {
  const [json, setJson] = useState(
    '{\n  "vendorName": "",\n  "billKind": "",\n  "totalGross": 0\n}',
  );
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<unknown>(null);

  async function run() {
    setStatus("running");
    try {
      const result = (await onRun({
        data: { clientId: SANDBOX_CLIENT_ID, invoiceJson: json },
      })) as {
        categoryName: string | null;
        tier: string;
      };
      setOutput(result);
      setStatus(!result.categoryName ? "fail" : result.tier === "C" ? "warn" : "pass");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <StepCard
      number={4}
      title="Categorization"
      description="Tier A (pattern) → Tier B (vendor-dominant) → Tier C (Claude)"
    >
      <Textarea
        rows={5}
        value={json}
        onChange={(e) => setJson(e.target.value)}
        className="font-mono text-xs"
      />
      <div className="mt-2 flex gap-2">
        <Button onClick={run} disabled={status === "running"}>
          {status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Run"}
        </Button>
        {statusBadge(status)}
      </div>
      <OutputBox output={output} />
    </StepCard>
  );
}

function Step5({
  onRun,
}: {
  onRun: (a: { data: { clientId: string; invoiceJson: string } }) => Promise<unknown>;
}) {
  const [json, setJson] = useState(
    '{\n  "contactId": "",\n  "invoiceNumber": "",\n  "totalGross": 0,\n  "invoiceDate": ""\n}',
  );
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<unknown>(null);

  async function run() {
    setStatus("running");
    try {
      const result = (await onRun({
        data: { clientId: SANDBOX_CLIENT_ID, invoiceJson: json },
      })) as { data: unknown };
      setOutput(result);
      setStatus(result.data ? "warn" : "pass");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <StepCard
      number={5}
      title="Duplicate Check"
      description="findBookedDuplicate() against run_items"
    >
      <Textarea
        rows={5}
        value={json}
        onChange={(e) => setJson(e.target.value)}
        className="font-mono text-xs"
      />
      <div className="mt-2 flex gap-2">
        <Button onClick={run} disabled={status === "running"}>
          {status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Run"}
        </Button>
        {statusBadge(status)}
      </div>
      <OutputBox output={output} />
    </StepCard>
  );
}

function Step6({ onRun }: { onRun: (a: { data: { invoiceJson: string } }) => Promise<unknown> }) {
  const [json, setJson] = useState('{\n  "totalGross": 0,\n  "totalTax": 0,\n  "taxItems": []\n}');
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<unknown>(null);

  async function run() {
    setStatus("running");
    try {
      const result = (await onRun({ data: { invoiceJson: json } })) as { difference: number };
      setOutput(result);
      setStatus(result.difference < 0.02 ? "pass" : result.difference < 0.5 ? "warn" : "fail");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <StepCard
      number={6}
      title="Math Check"
      description="Line items sum vs. stated total (±€0.05 tolerance)"
    >
      <Textarea
        rows={5}
        value={json}
        onChange={(e) => setJson(e.target.value)}
        className="font-mono text-xs"
      />
      <div className="mt-2 flex gap-2">
        <Button onClick={run} disabled={status === "running"}>
          {status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Run"}
        </Button>
        {statusBadge(status)}
      </div>
      <OutputBox output={output} />
    </StepCard>
  );
}

function Step7({
  onRun,
}: {
  onRun: (a: { data: { clientId: string; categoryName: string } }) => Promise<unknown>;
}) {
  const [name, setName] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<unknown>(null);

  async function run() {
    setStatus("running");
    try {
      const result = (await onRun({
        data: { clientId: SANDBOX_CLIENT_ID, categoryName: name },
      })) as {
        resolvedUuid: string | null;
      };
      setOutput(result);
      setStatus(result.resolvedUuid ? "pass" : "fail");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <StepCard
      number={7}
      title="Live Category Resolution"
      description="getCategoryUuidByName() — live GET /posting-categories"
    >
      <div className="flex gap-2">
        <Input
          placeholder="Category Name (e.g. Bürobedarf)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button onClick={run} disabled={status === "running" || !name}>
          {status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Run"}
        </Button>
        {statusBadge(status)}
      </div>
      <OutputBox output={output} />
    </StepCard>
  );
}

function Step8({
  onRun,
}: {
  onRun: (a: { data: { clientId: string; invoiceJson: string } }) => Promise<unknown>;
}) {
  const [json, setJson] = useState(
    '{\n  "inv": { "taxItems": [], "totalGross": 0, "totalTax": 0, "taxType": "gross" },\n  "contactId": "",\n  "categoryId": "",\n  "categoryName": ""\n}',
  );
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<unknown>(null);

  async function run() {
    setStatus("running");
    try {
      const result = (await onRun({
        data: { clientId: SANDBOX_CLIENT_ID, invoiceJson: json },
      })) as {
        warnings: string[];
      };
      setOutput(result);
      setStatus(result.warnings.length > 0 ? "warn" : "pass");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <StepCard
      number={8}
      title="Payload Preview"
      description="Assembles the PUT payload — never sends it"
    >
      <p className="mb-2 text-sm font-bold text-destructive">
        ⚠ PREVIEW ONLY — NOT SENT TO LEXWARE
      </p>
      <Textarea
        rows={6}
        value={json}
        onChange={(e) => setJson(e.target.value)}
        className="font-mono text-xs"
      />
      <div className="mt-2 flex gap-2">
        <Button onClick={run} disabled={status === "running"}>
          {status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Run"}
        </Button>
        {statusBadge(status)}
      </div>
      <OutputBox output={output} />
    </StepCard>
  );
}

function Step9({
  onRun,
  onPdf,
}: {
  onRun: (a: {
    data: { clientId: string; voucherId: string; pdfBase64: string; filename: string };
  }) => Promise<unknown>;
  onPdf: (b64: string | null) => void;
}) {
  const [voucherId, setVoucherId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<unknown>(null);

  async function run() {
    if (!file) return;
    setStatus("running");
    try {
      const b64 = await fileToBase64(file);
      onPdf(b64);
      const result = (await onRun({
        data: { clientId: SANDBOX_CLIENT_ID, voucherId, pdfBase64: b64, filename: file.name },
      })) as { attachError: string | null; fileFoundAfterAttach: boolean };
      setOutput(result);
      setStatus(result.attachError ? "fail" : result.fileFoundAfterAttach ? "pass" : "warn");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <StepCard
      number={9}
      title="PDF Attachment"
      description="attachVoucherFile() then re-fetch to confirm it landed"
    >
      <div className="flex gap-2">
        <Input
          placeholder="Voucher ID"
          value={voucherId}
          onChange={(e) => setVoucherId(e.target.value)}
          className="max-w-xs"
        />
        <Input
          type="file"
          accept="application/pdf"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <Button onClick={run} disabled={status === "running" || !file || !voucherId}>
          {status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Run"}
        </Button>
        {statusBadge(status)}
      </div>
      <OutputBox output={output} />
    </StepCard>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Approval loops & edge cases — these WRITE real data when approved.
// ─────────────────────────────────────────────────────────────────────────

function MiniCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <p className="text-sm text-muted-foreground">{description}</p>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** Sits right inside the Incremental Chain's contactMatch stage when it
 * came back empty — creates the pending request and approves it (real
 * Lexware contact write) using the vendor data extraction already found,
 * no re-typing anything. After approving, the alias is live in the DB, so
 * re-running the chain from the top picks up the match on its own — this
 * widget doesn't try to hot-patch the already-rendered result. */
function InlineContactRequestWidget({
  voucherId,
  extraction,
  onCreate,
  onApprove,
}: {
  voucherId: string;
  extraction:
    | {
        result?: {
          vendorName?: string | null;
          vatId?: string | null;
          taxNumber?: string | null;
          iban?: string | null;
        };
      }
    | undefined;
  onCreate: (a: { data: Record<string, unknown> }) => Promise<unknown>;
  onApprove: (a: { data: { clientId: string; requestId: string } }) => Promise<unknown>;
}) {
  const [status, setStatus] = useState<Status>("idle");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [output, setOutput] = useState<unknown>(null);

  const inv = extraction?.result;
  const vendorName = inv?.vendorName ?? "";

  async function create() {
    setStatus("running");
    try {
      const r = (await onCreate({
        data: {
          clientId: SANDBOX_CLIENT_ID,
          vendorName,
          vatId: inv?.vatId ?? null,
          taxNumber: inv?.taxNumber ?? null,
          iban: inv?.iban ?? null,
          country: null,
          voucherId,
        },
      })) as { requestId: string };
      setRequestId(r.requestId);
      setOutput(r);
      setStatus("pass");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  async function approve() {
    if (!requestId) return;
    setStatus("running");
    try {
      const r = await onApprove({ data: { clientId: SANDBOX_CLIENT_ID, requestId } });
      setOutput(r);
      setStatus("pass");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2 dark:bg-amber-950/20">
      <p className="text-sm">
        No contact matched for <strong>{vendorName || "this vendor"}</strong>. In production this
        blocks and goes to Approvals. Test that loop right here:
      </p>
      <div className="mt-2 flex items-center gap-2">
        <Button
          size="sm"
          onClick={() => void create()}
          disabled={status === "running" || !vendorName}
        >
          1. Create Request
        </Button>
        <Button
          size="sm"
          onClick={() => void approve()}
          disabled={status === "running" || !requestId}
        >
          2. Approve (creates real contact)
        </Button>
        {status !== "idle" ? statusBadge(status) : null}
      </div>
      {requestId && !output ? null : <OutputBox output={output} />}
      {status === "pass" && output && (output as { contactId?: string }).contactId ? (
        <p className="mt-1 text-xs text-muted-foreground">
          Contact created — re-run the chain above from the top to see it match now.
        </p>
      ) : null}
    </div>
  );
}

function ContactRequestCard({
  onList,
  onCreate,
  onApprove,
  onReject,
}: {
  onList: (a: { data: { clientId: string } }) => Promise<unknown>;
  onCreate: (a: { data: Record<string, unknown> }) => Promise<unknown>;
  onApprove: (a: { data: { clientId: string; requestId: string } }) => Promise<unknown>;
  onReject: (a: { data: { clientId: string; requestId: string } }) => Promise<unknown>;
}) {
  const [requests, setRequests] = useState<unknown[]>([]);
  const [listStatus, setListStatus] = useState<Status>("idle");
  const [form, setForm] = useState({
    vendorName: "",
    vatId: "",
    taxNumber: "",
    iban: "",
    country: "",
    voucherId: "",
  });
  const [createStatus, setCreateStatus] = useState<Status>("idle");
  const [createOutput, setCreateOutput] = useState<unknown>(null);
  const [actionStatus, setActionStatus] = useState<Record<string, Status>>({});
  const [actionOutput, setActionOutput] = useState<Record<string, unknown>>({});

  async function loadRequests() {
    setListStatus("running");
    try {
      const r = await onList({ data: { clientId: SANDBOX_CLIENT_ID } });
      setRequests(r as unknown[]);
      setListStatus("pass");
    } catch (e) {
      setListStatus("fail");
    }
  }

  async function create() {
    setCreateStatus("running");
    try {
      const r = await onCreate({
        data: {
          clientId: SANDBOX_CLIENT_ID,
          vendorName: form.vendorName,
          vatId: form.vatId || null,
          taxNumber: form.taxNumber || null,
          iban: form.iban || null,
          country: form.country || null,
          voucherId: form.voucherId,
        },
      });
      setCreateOutput(r);
      setCreateStatus("pass");
      await loadRequests();
    } catch (e) {
      setCreateOutput(e instanceof Error ? e.message : String(e));
      setCreateStatus("fail");
    }
  }

  async function act(id: string, fn: typeof onApprove) {
    setActionStatus((s) => ({ ...s, [id]: "running" }));
    try {
      const r = await fn({ data: { clientId: SANDBOX_CLIENT_ID, requestId: id } });
      setActionOutput((s) => ({ ...s, [id]: r }));
      setActionStatus((s) => ({ ...s, [id]: "pass" }));
      await loadRequests();
    } catch (e) {
      setActionOutput((s) => ({ ...s, [id]: e instanceof Error ? e.message : String(e) }));
      setActionStatus((s) => ({ ...s, [id]: "fail" }));
    }
  }

  return (
    <MiniCard
      title="New-Vendor Contact Creation"
      description="Create a pending request, approve it — creates the real Lexware contact and books every voucher waiting on it."
    >
      <div className="flex flex-wrap gap-2">
        <Input
          placeholder="Vendor name"
          value={form.vendorName}
          onChange={(e) => setForm({ ...form, vendorName: e.target.value })}
          className="max-w-[180px]"
        />
        <Input
          placeholder="VAT ID"
          value={form.vatId}
          onChange={(e) => setForm({ ...form, vatId: e.target.value })}
          className="max-w-[140px]"
        />
        <Input
          placeholder="Tax number"
          value={form.taxNumber}
          onChange={(e) => setForm({ ...form, taxNumber: e.target.value })}
          className="max-w-[140px]"
        />
        <Input
          placeholder="IBAN"
          value={form.iban}
          onChange={(e) => setForm({ ...form, iban: e.target.value })}
          className="max-w-[180px]"
        />
        <Input
          placeholder="Country"
          value={form.country}
          onChange={(e) => setForm({ ...form, country: e.target.value })}
          className="max-w-[100px]"
        />
        <Input
          placeholder="Voucher ID"
          value={form.voucherId}
          onChange={(e) => setForm({ ...form, voucherId: e.target.value })}
          className="max-w-[180px]"
        />
        <Button
          onClick={() => void create()}
          disabled={createStatus === "running" || !form.vendorName || !form.voucherId}
        >
          {createStatus === "running" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            "Create Request"
          )}
        </Button>
        {createStatus !== "idle" ? statusBadge(createStatus) : null}
      </div>
      <OutputBox output={createOutput} />

      <div className="mt-3 flex items-center gap-2">
        <Button
          variant="outline"
          onClick={() => void loadRequests()}
          disabled={listStatus === "running"}
        >
          {listStatus === "running" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            "Load Pending Requests"
          )}
        </Button>
        {listStatus !== "idle" ? statusBadge(listStatus) : null}
      </div>
      {requests.map((req) => {
        const r = req as { id: string; proposed_profile: { name?: string }; voucher_ids: string[] };
        return (
          <div key={r.id} className="mt-2 rounded-md border p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">
                {r.proposed_profile.name ?? "?"} · {r.voucher_ids.length} voucher(s)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={() => void act(r.id, onApprove)}
                  disabled={actionStatus[r.id] === "running"}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void act(r.id, onReject)}
                  disabled={actionStatus[r.id] === "running"}
                >
                  Reject
                </Button>
                {actionStatus[r.id] ? statusBadge(actionStatus[r.id]!) : null}
              </div>
            </div>
            <OutputBox output={actionOutput[r.id] ?? r} />
          </div>
        );
      })}
    </MiniCard>
  );
}

function EnrichmentCard({
  onList,
  onCreate,
  onApprove,
  onReject,
}: {
  onList: (a: { data: { clientId: string } }) => Promise<unknown>;
  onCreate: (a: { data: Record<string, unknown> }) => Promise<unknown>;
  onApprove: (a: { data: { clientId: string; suggestionId: string } }) => Promise<unknown>;
  onReject: (a: { data: { clientId: string; suggestionId: string } }) => Promise<unknown>;
}) {
  const [suggestions, setSuggestions] = useState<unknown[]>([]);
  const [listStatus, setListStatus] = useState<Status>("idle");
  const [contactId, setContactId] = useState("");
  const [localJson, setLocalJson] = useState('{\n  "vatId": null\n}');
  const [extractedJson, setExtractedJson] = useState('{\n  "vatId": "DE123456789"\n}');
  const [voucherId, setVoucherId] = useState("");
  const [createStatus, setCreateStatus] = useState<Status>("idle");
  const [createOutput, setCreateOutput] = useState<unknown>(null);
  const [actionStatus, setActionStatus] = useState<Record<string, Status>>({});
  const [actionOutput, setActionOutput] = useState<Record<string, unknown>>({});

  async function loadSuggestions() {
    setListStatus("running");
    try {
      const r = await onList({ data: { clientId: SANDBOX_CLIENT_ID } });
      setSuggestions(r as unknown[]);
      setListStatus("pass");
    } catch (e) {
      setListStatus("fail");
    }
  }

  async function create() {
    setCreateStatus("running");
    try {
      const r = await onCreate({
        data: {
          clientId: SANDBOX_CLIENT_ID,
          contactId,
          local: JSON.parse(localJson),
          extracted: JSON.parse(extractedJson),
          voucherId,
        },
      });
      setCreateOutput(r);
      setCreateStatus("pass");
      await loadSuggestions();
    } catch (e) {
      setCreateOutput(e instanceof Error ? e.message : String(e));
      setCreateStatus("fail");
    }
  }

  async function act(id: string, fn: typeof onApprove) {
    setActionStatus((s) => ({ ...s, [id]: "running" }));
    try {
      const r = await fn({ data: { clientId: SANDBOX_CLIENT_ID, suggestionId: id } });
      setActionOutput((s) => ({ ...s, [id]: r }));
      setActionStatus((s) => ({ ...s, [id]: "pass" }));
      await loadSuggestions();
    } catch (e) {
      setActionOutput((s) => ({ ...s, [id]: e instanceof Error ? e.message : String(e) }));
      setActionStatus((s) => ({ ...s, [id]: "fail" }));
    }
  }

  return (
    <MiniCard
      title="Contact Enrichment"
      description="Create a suggestion from a local-vs-extracted diff, approve it — patches the real Lexware contact."
    >
      <div className="flex flex-wrap gap-2">
        <Input
          placeholder="Contact ID"
          value={contactId}
          onChange={(e) => setContactId(e.target.value)}
          className="max-w-[220px]"
        />
        <Input
          placeholder="Voucher ID"
          value={voucherId}
          onChange={(e) => setVoucherId(e.target.value)}
          className="max-w-[220px]"
        />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <div>
          <p className="mb-1 text-xs text-muted-foreground">Local (current contact fields)</p>
          <Textarea
            rows={4}
            value={localJson}
            onChange={(e) => setLocalJson(e.target.value)}
            className="w-64 font-mono text-xs"
          />
        </div>
        <div>
          <p className="mb-1 text-xs text-muted-foreground">Extracted (from this invoice)</p>
          <Textarea
            rows={4}
            value={extractedJson}
            onChange={(e) => setExtractedJson(e.target.value)}
            className="w-64 font-mono text-xs"
          />
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Button
          onClick={() => void create()}
          disabled={createStatus === "running" || !contactId || !voucherId}
        >
          {createStatus === "running" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            "Create Suggestion"
          )}
        </Button>
        {createStatus !== "idle" ? statusBadge(createStatus) : null}
      </div>
      <OutputBox output={createOutput} />

      <div className="mt-3 flex items-center gap-2">
        <Button
          variant="outline"
          onClick={() => void loadSuggestions()}
          disabled={listStatus === "running"}
        >
          {listStatus === "running" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            "Load Pending Suggestions"
          )}
        </Button>
        {listStatus !== "idle" ? statusBadge(listStatus) : null}
      </div>
      {suggestions.map((sug) => {
        const s = sug as { id: string; contact_id: string };
        return (
          <div key={s.id} className="mt-2 rounded-md border p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">Contact {s.contact_id}</span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={() => void act(s.id, onApprove)}
                  disabled={actionStatus[s.id] === "running"}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void act(s.id, onReject)}
                  disabled={actionStatus[s.id] === "running"}
                >
                  Reject
                </Button>
                {actionStatus[s.id] ? statusBadge(actionStatus[s.id]!) : null}
              </div>
            </div>
            <OutputBox output={actionOutput[s.id] ?? s} />
          </div>
        );
      })}
    </MiniCard>
  );
}

function SupervisedReviewCard({
  onList,
  onApprove,
  onReject,
}: {
  onList: (a: { data: { clientId: string } }) => Promise<unknown>;
  onApprove: (a: { data: { clientId: string; itemId: string } }) => Promise<unknown>;
  onReject: (a: { data: { clientId: string; itemId: string } }) => Promise<unknown>;
}) {
  const [items, setItems] = useState<unknown[]>([]);
  const [listStatus, setListStatus] = useState<Status>("idle");
  const [actionStatus, setActionStatus] = useState<Record<string, Status>>({});
  const [actionOutput, setActionOutput] = useState<Record<string, unknown>>({});

  async function load() {
    setListStatus("running");
    try {
      const r = await onList({ data: { clientId: SANDBOX_CLIENT_ID } });
      setItems(r as unknown[]);
      setListStatus("pass");
    } catch (e) {
      setListStatus("fail");
    }
  }

  async function act(id: string, fn: typeof onApprove) {
    setActionStatus((s) => ({ ...s, [id]: "running" }));
    try {
      const r = await fn({ data: { clientId: SANDBOX_CLIENT_ID, itemId: id } });
      setActionOutput((s) => ({ ...s, [id]: r }));
      setActionStatus((s) => ({ ...s, [id]: "pass" }));
      await load();
    } catch (e) {
      setActionOutput((s) => ({ ...s, [id]: e instanceof Error ? e.message : String(e) }));
      setActionStatus((s) => ({ ...s, [id]: "fail" }));
    }
  }

  return (
    <MiniCard
      title="Supervised Review (Tier D)"
      description="Vouchers Claude flagged needsHuman or low-confidence — approve books for real via resumeAndBookVoucher."
    >
      <div className="flex items-center gap-2">
        <Button variant="outline" onClick={() => void load()} disabled={listStatus === "running"}>
          {listStatus === "running" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            "Load Pending Review"
          )}
        </Button>
        {listStatus !== "idle" ? statusBadge(listStatus) : null}
      </div>
      {items.map((it) => {
        const item = it as {
          id: string;
          vendor_name_extracted: string | null;
          category_name: string | null;
        };
        return (
          <div key={item.id} className="mt-2 rounded-md border p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">
                {item.vendor_name_extracted ?? "?"} → {item.category_name ?? "?"}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={() => void act(item.id, onApprove)}
                  disabled={actionStatus[item.id] === "running"}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void act(item.id, onReject)}
                  disabled={actionStatus[item.id] === "running"}
                >
                  Reject
                </Button>
                {actionStatus[item.id] ? statusBadge(actionStatus[item.id]!) : null}
              </div>
            </div>
            <OutputBox output={actionOutput[item.id] ?? item} />
          </div>
        );
      })}
    </MiniCard>
  );
}

function DisambiguationCard({
  onRun,
}: {
  onRun: (a: {
    data: {
      clientId: string;
      nameA: string;
      countryA: string | null;
      nameB: string;
      countryB: string | null;
    };
  }) => Promise<unknown>;
}) {
  const [nameA, setNameA] = useState("");
  const [countryA, setCountryA] = useState("");
  const [nameB, setNameB] = useState("");
  const [countryB, setCountryB] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<unknown>(null);

  async function run() {
    setStatus("running");
    try {
      const r = await onRun({
        data: {
          clientId: SANDBOX_CLIENT_ID,
          nameA,
          countryA: countryA || null,
          nameB,
          countryB: countryB || null,
        },
      });
      setOutput(r);
      setStatus("pass");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <MiniCard
      title="Borderline Disambiguation"
      description="The cheap 'same entity?' Claude call for a 70–92%-confidence fuzzy name match."
    >
      <div className="flex flex-wrap gap-2">
        <Input
          placeholder="Name A"
          value={nameA}
          onChange={(e) => setNameA(e.target.value)}
          className="max-w-[200px]"
        />
        <Input
          placeholder="Country A"
          value={countryA}
          onChange={(e) => setCountryA(e.target.value)}
          className="max-w-[100px]"
        />
        <Input
          placeholder="Name B"
          value={nameB}
          onChange={(e) => setNameB(e.target.value)}
          className="max-w-[200px]"
        />
        <Input
          placeholder="Country B"
          value={countryB}
          onChange={(e) => setCountryB(e.target.value)}
          className="max-w-[100px]"
        />
        <Button onClick={() => void run()} disabled={status === "running" || !nameA || !nameB}>
          {status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Run"}
        </Button>
        {status !== "idle" ? statusBadge(status) : null}
      </div>
      <OutputBox output={output} />
    </MiniCard>
  );
}

function CircuitBreakerCard({
  onRun,
}: {
  onRun: (a: { data: { clientId: string; voucherId: string } }) => Promise<unknown>;
}) {
  const [voucherId, setVoucherId] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState<unknown>(null);

  async function run() {
    setStatus("running");
    try {
      const r = await onRun({ data: { clientId: SANDBOX_CLIENT_ID, voucherId } });
      setOutput(r);
      const wouldTrip = (r as { wouldTripBreaker?: boolean }).wouldTripBreaker;
      setStatus(wouldTrip ? "warn" : "pass");
    } catch (e) {
      setOutput(e instanceof Error ? e.message : String(e));
      setStatus("fail");
    }
  }

  return (
    <MiniCard
      title="Circuit Breaker"
      description="Read-only — shows this voucher's real recent outcome history against the 3-strikes threshold. Never writes fake failures to test it."
    >
      <div className="flex gap-2">
        <Input
          placeholder="Voucher ID"
          value={voucherId}
          onChange={(e) => setVoucherId(e.target.value)}
          className="max-w-xs"
        />
        <Button onClick={() => void run()} disabled={status === "running" || !voucherId}>
          {status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Check"}
        </Button>
        {status !== "idle" ? statusBadge(status) : null}
      </div>
      <OutputBox output={output} />
    </MiniCard>
  );
}
