import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { DashboardData } from "./types";

export const getDashboardData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<DashboardData> => {
    const { supabase } = context;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayIso = todayStart.toISOString();
    const last24h = new Date(Date.now() - 86_400_000).toISOString();

    const [clientsRes, bookedRes, openExcRes, runsTodayRes, failedRunsRes, credsRes] =
      await Promise.all([
        supabase.from("clients").select("id, name, status"),
        supabase
          .from("run_items")
          .select("id", { count: "exact", head: true })
          .eq("outcome", "booked")
          .gte("created_at", todayIso),
        supabase
          .from("exceptions")
          .select("id, client_id", { count: "exact" })
          .is("resolved_at", null),
        supabase
          .from("pipeline_runs")
          .select("tokens_used_total")
          .gte("started_at", todayIso),
        supabase
          .from("pipeline_runs")
          .select("client_id, started_at")
          .eq("status", "failed")
          .gte("started_at", last24h),
        supabase
          .from("client_lexware_credentials")
          .select("client_id, last_verify_status"),
      ]);

    const clients = clientsRes.data ?? [];
    const clientNames = new Map(clients.map((c) => [c.id, c.name]));
    const openExceptions = openExcRes.data ?? [];
    const openByClient = new Map<string, number>();
    for (const e of openExceptions) {
      openByClient.set(e.client_id, (openByClient.get(e.client_id) ?? 0) + 1);
    }

    const attention: DashboardData["attention"] = [];
    for (const run of failedRunsRes.data ?? []) {
      attention.push({
        kind: "failed_run",
        clientId: run.client_id,
        clientName: clientNames.get(run.client_id) ?? "Unbekannt",
        detail: `Lauf fehlgeschlagen am ${new Date(run.started_at).toLocaleString("de-DE")}`,
      });
    }
    for (const cred of credsRes.data ?? []) {
      if (cred.last_verify_status === "failed") {
        attention.push({
          kind: "credential_failed",
          clientId: cred.client_id,
          clientName: clientNames.get(cred.client_id) ?? "Unbekannt",
          detail: "Lexware-Verbindung fehlgeschlagen",
        });
      }
    }
    for (const client of clients) {
      if (client.status === "paused" && (openByClient.get(client.id) ?? 0) > 0) {
        attention.push({
          kind: "paused_with_exceptions",
          clientId: client.id,
          clientName: client.name,
          detail: `${openByClient.get(client.id)} offene Ausnahmen bei pausiertem Mandanten`,
        });
      }
    }

    return {
      activeClients: clients.filter((c) => c.status === "active").length,
      totalClients: clients.length,
      bookedToday: bookedRes.count ?? 0,
      openExceptions: openExcRes.count ?? 0,
      tokensToday: (runsTodayRes.data ?? []).reduce(
        (sum, r) => sum + (r.tokens_used_total ?? 0),
        0,
      ),
      attention,
    };
  });
