import { createFileRoute } from "@tanstack/react-router";

import { applyPipelineReport, reportPayloadSchema } from "@/lib/pipeline-report-apply.server";

/**
 * Ingestion endpoint for an external bookkeeping pipeline worker.
 *
 * Auth: the caller must present the server-only shared secret
 * (LOVABLE_CRON_SECRET) — never shipped to browsers — either as
 * `Authorization: Bearer <secret>` or in the `apikey` / `x-pipeline-token`
 * header. The public Supabase publishable/anon key is explicitly NOT
 * accepted: it is embedded in every client bundle and would let anyone
 * forge pipeline results. Comparison is timing-safe over SHA-256 digests.
 *
 * The in-process orchestrator (`pipeline-orchestrator.server.ts`, wired to
 * `triggerRun`) writes through the same `applyPipelineReport` this route
 * calls, so both paths behave identically.
 */
async function isAuthorizedWorker(request: Request): Promise<boolean> {
  const secret = process.env["LOVABLE_CRON_SECRET"];
  if (!secret) return false;

  const bearer = /^Bearer ([^\s,]+)$/i.exec(request.headers.get("authorization") ?? "");
  const token =
    bearer?.[1] ?? request.headers.get("x-pipeline-token") ?? request.headers.get("apikey");
  if (!token) return false;

  const { createHash, timingSafeEqual } = await import("node:crypto");
  const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();
  return timingSafeEqual(digest(token), digest(secret));
}

export const Route = createFileRoute("/api/public/hooks/pipeline-report")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await isAuthorizedWorker(request))) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        let payload: ReturnType<typeof reportPayloadSchema.parse>;
        try {
          payload = reportPayloadSchema.parse(await request.json());
        } catch {
          return Response.json({ error: "Invalid payload" }, { status: 400 });
        }

        try {
          const { runId } = await applyPipelineReport(payload);
          return Response.json({ ok: true, runId });
        } catch {
          return Response.json({ error: "Report could not be processed" }, { status: 500 });
        }
      },
    },
  },
});
