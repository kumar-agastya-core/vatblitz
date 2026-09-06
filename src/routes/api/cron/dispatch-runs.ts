import { createFileRoute } from "@tanstack/react-router";

import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { listDueClients, updateClientNextRunAt } from "@/lib/data/clients";
import { listRunningClientIds, insertRun } from "@/lib/data/runs";
import { runPipelineForClient } from "@/lib/pipeline-orchestrator.server";

/** Next run time from an automation_schedule value, in the client's own
 * timezone conceptually (Workers has no reliable per-timezone Date math
 * without a library, so this uses UTC offsets — see the known-gap note in
 * the response). "daily" -> +24h, "hourly" -> +1h. */
function nextRunAt(schedule: string, fromIso: string): string {
  const from = new Date(fromIso);
  const hours = schedule === "hourly" ? 1 : 24;
  return new Date(from.getTime() + hours * 60 * 60 * 1000).toISOString();
}

/**
 * §2.5 Scheduling — the cron dispatcher. Not a Cloudflare Cron Trigger
 * directly (this project has no committed wrangler config to add one to);
 * instead this is a Lovable Cloud scheduled-function target, called on
 * whatever interval is configured there, authenticated the same way as
 * the pipeline-report webhook and correction-sync route.
 *
 * Runs each due client's pipeline inline, sequentially, in this same
 * request — the same accepted tradeoff as the manual "Jetzt ausführen"
 * button (no queue/Workflow in this build). A client whose run is cut off
 * by a platform timeout simply stays "running" until the next dispatch
 * tick re-evaluates it, same as today.
 */
export const Route = createFileRoute("/api/cron/dispatch-runs")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticateCronRequest(request);
        if (unauthorized) return unauthorized;

        const nowIso = new Date().toISOString();
        const [{ data: due, error: dueErr }, { data: running, error: runningErr }] =
          await Promise.all([
            listDueClients(supabaseAdmin, nowIso),
            listRunningClientIds(supabaseAdmin),
          ]);
        if (dueErr) return Response.json({ error: dueErr.message }, { status: 500 });
        if (runningErr) return Response.json({ error: runningErr.message }, { status: 500 });

        const runningIds = new Set((running ?? []).map((r) => r.client_id));
        const toRun = (due ?? []).filter((c) => !runningIds.has(c.id));

        const results: Array<{ clientId: string; name: string; status: string }> = [];
        for (const client of toRun) {
          const { data: run, error: insertErr } = await insertRun(supabaseAdmin, client.id);
          if (insertErr || !run) {
            results.push({
              clientId: client.id,
              name: client.name,
              status: `insert_failed: ${insertErr?.message ?? ""}`,
            });
            continue;
          }
          try {
            const result = await runPipelineForClient(supabaseAdmin, client.id, run.id);
            results.push({ clientId: client.id, name: client.name, status: result.status });
          } catch (e) {
            results.push({
              clientId: client.id,
              name: client.name,
              status: `error: ${e instanceof Error ? e.message : String(e)}`,
            });
          }
          await updateClientNextRunAt(
            supabaseAdmin,
            client.id,
            nextRunAt(client.automation_schedule, nowIso),
          );
        }

        return Response.json({
          ok: true,
          dueCount: due?.length ?? 0,
          skippedAlreadyRunning: (due?.length ?? 0) - toRun.length,
          ran: results,
        });
      },
    },
  },
});
