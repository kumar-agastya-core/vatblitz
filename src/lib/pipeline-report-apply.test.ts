import { describe, expect, it, vi, beforeEach } from "vitest";

// applyPipelineReport dynamically imports supabaseAdmin, so the mock has to
// be registered before the module under test is imported below.
//
// A generic thenable chain: any method call (.select/.eq/.ilike/.order/...)
// just returns the same chain again, and awaiting it anywhere resolves to
// `resolveValue` — good enough for every table this function touches
// (pending_contacts, contacts, run_items, exceptions) except pipeline_runs,
// which needs real behavior since that's what's under test here.
function genericChain(resolveValue: unknown): unknown {
  const handler: ProxyHandler<() => void> = {
    get(_target, prop) {
      if (prop === "then") {
        const promise = Promise.resolve(resolveValue);
        return promise.then.bind(promise);
      }
      return () => genericChain(resolveValue);
    },
  };
  return new Proxy(() => {}, handler);
}

let capturedPatch: Record<string, unknown> | undefined;
const selectSingle = vi.fn();
const updateEq = vi.fn();

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: vi.fn((table: string) => {
      if (table !== "pipeline_runs") return genericChain({ data: [], error: null });
      return {
        select: vi.fn(() => ({ eq: vi.fn(() => ({ single: selectSingle })) })),
        update: vi.fn((patch: Record<string, unknown>) => {
          capturedPatch = patch;
          return { eq: updateEq };
        }),
        insert: vi.fn(() => ({ select: vi.fn(() => ({ single: vi.fn() })) })),
      };
    }),
  },
}));

const { applyPipelineReport } = await import("./pipeline-report-apply.server");

const RUN_ID = "11111111-1111-1111-1111-111111111111";
const CLIENT_ID = "22222222-2222-2222-2222-222222222222";

const EXISTING_ROW = {
  pdfs_found: 20,
  pdfs_booked: 15,
  pdfs_skipped: 3,
  pdfs_failed: 2,
  tokens_used_total: 5000,
  tokens_input_total: 3000,
  tokens_output_total: 2000,
};

const batchStats = {
  pdfsFound: 5,
  pdfsBooked: 3,
  pdfsSkipped: 1,
  pdfsFailed: 1,
  tokensUsedTotal: 500,
  tokensInputTotal: 300,
  tokensOutputTotal: 200,
};

describe("applyPipelineReport — batched accumulation", () => {
  beforeEach(() => {
    capturedPatch = undefined;
    selectSingle.mockReset().mockResolvedValue({ data: EXISTING_ROW, error: null });
    updateEq.mockReset().mockResolvedValue({ error: null });
  });

  it("adds this batch's stats onto the existing row instead of overwriting", async () => {
    await applyPipelineReport({
      clientId: CLIENT_ID,
      runId: RUN_ID,
      status: "completed",
      stats: batchStats,
      items: [],
      pendingContacts: [],
      exceptions: [],
      isFinalBatch: false,
    });

    expect(capturedPatch?.["pdfs_found"]).toBe(EXISTING_ROW.pdfs_found + batchStats.pdfsFound);
    expect(capturedPatch?.["pdfs_booked"]).toBe(EXISTING_ROW.pdfs_booked + batchStats.pdfsBooked);
    expect(capturedPatch?.["pdfs_skipped"]).toBe(
      EXISTING_ROW.pdfs_skipped + batchStats.pdfsSkipped,
    );
    expect(capturedPatch?.["pdfs_failed"]).toBe(EXISTING_ROW.pdfs_failed + batchStats.pdfsFailed);
    expect(capturedPatch?.["tokens_used_total"]).toBe(
      EXISTING_ROW.tokens_used_total + batchStats.tokensUsedTotal,
    );
  });

  it("keeps status 'running' and omits finished_at on a non-final batch", async () => {
    await applyPipelineReport({
      clientId: CLIENT_ID,
      runId: RUN_ID,
      status: "completed", // deliberately ignored — isFinalBatch:false must win
      stats: batchStats,
      items: [],
      pendingContacts: [],
      exceptions: [],
      isFinalBatch: false,
    });

    expect(capturedPatch?.["status"]).toBe("running");
    expect(capturedPatch?.["finished_at"]).toBeUndefined();
  });

  it("sets the real terminal status and finished_at on the final batch (default isFinalBatch)", async () => {
    await applyPipelineReport({
      clientId: CLIENT_ID,
      runId: RUN_ID,
      status: "completed_with_errors",
      stats: batchStats,
      items: [],
      pendingContacts: [],
      exceptions: [],
      // isFinalBatch omitted — must default to true, same as every
      // pre-existing caller that never knew this field existed.
    });

    expect(capturedPatch?.["status"]).toBe("completed_with_errors");
    expect(capturedPatch?.["finished_at"]).toBeDefined();
    expect(capturedPatch?.["pdfs_found"]).toBe(EXISTING_ROW.pdfs_found + batchStats.pdfsFound);
  });
});
