import { createFileRoute } from "@tanstack/react-router";

import { applyPipelineReport, reportPayloadSchema } from "@/lib/pipeline-report-apply.server";

/**
 * Ingestion endpoint for an external bookkeeping pipeline worker.
 * Auth: `apikey` header must match the project's publishable/anon key.
 * The in-process orchestrator (`pipeline-orchestrator.server.ts`, wired to
 * `triggerRun`) writes through the same `applyPipelineReport` this route
 * calls, so both paths behave identically.
 */
export const Route = createFileRoute("/api/public/hooks/pipeline-report")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const apiKey =
          request.headers.get("apikey") ??
          request.headers.get("authorization")?.replace(/^Bearer /i, "");
        const expectedKeys = [
          process.env["SUPABASE_ANON_KEY"],
          process.env["SUPABASE_PUBLISHABLE_KEY"],
        ].filter(Boolean);
        if (!apiKey || !expectedKeys.includes(apiKey)) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        let payload: ReturnType<typeof reportPayloadSchema.parse>;
        try {
          payload = reportPayloadSchema.parse(await request.json());
        } catch (error) {
          return Response.json(
            {
              error: "Invalid payload",
              detail: error instanceof Error ? error.message : String(error),
            },
            { status: 400 },
          );
        }

        try {
          const { runId } = await applyPipelineReport(payload);
          return Response.json({ ok: true, runId });
        } catch (error) {
          return Response.json(
            { error: error instanceof Error ? error.message : String(error) },
            { status: 500 },
          );
        }
      },
    },
  },
});
