import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { computeCostUsd, type ModelPricing } from "./ai-cost";
import { getAdminPreferencesRow } from "./data/admin";
import { listModelPricing } from "./data/ai-pricing";
import { listClientsIdNameStatus, listCredentialStatuses } from "./data/clients";
import { countOpenExceptionsWithClientIds } from "./data/exceptions";
import {
  countBookedRunItemsToday,
  listFailedRunsSince,
  listRunItemsForAnalytics,
  listRunItemsToday,
  listRunsTokensToday,
} from "./data/runs";
import type { DashboardData } from "./types";

// How many days the dashboard's trend line covers — a glance chart, not
// the full-range analytics page (which already has its own date picker).
const TREND_DAYS = 14;

function toDayKey(iso: string): string {
  return iso.slice(0, 10);
}

export const getDashboardData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<DashboardData> => {
    const { supabase } = context;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayIso = todayStart.toISOString();
    const last24h = new Date(Date.now() - 86_400_000).toISOString();
    const trendStart = new Date(todayStart.getTime() - (TREND_DAYS - 1) * 86_400_000);

    const [
      clientsRes,
      bookedRes,
      openExcRes,
      runsTodayRes,
      failedRunsRes,
      credsRes,
      prefsRes,
      trendItemsRes,
      itemsTodayRes,
      pricingRes,
    ] = await Promise.all([
      listClientsIdNameStatus(supabase),
      countBookedRunItemsToday(supabase, todayIso),
      countOpenExceptionsWithClientIds(supabase),
      listRunsTokensToday(supabase, todayIso),
      listFailedRunsSince(supabase, last24h),
      listCredentialStatuses(supabase),
      getAdminPreferencesRow(supabase),
      listRunItemsForAnalytics(supabase, trendStart.toISOString(), new Date().toISOString()),
      listRunItemsToday(supabase, todayIso),
      listModelPricing(supabase),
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

    // "Bei neuen Ausnahmen benachrichtigen" / the escalation threshold on
    // Settings were stored but never actually acted on anywhere — this is
    // the fix: surface clients whose oldest open exception has aged past
    // the configured threshold, right here on the one screen an operator
    // actually looks at.
    const prefs = prefsRes.data;
    if (prefs?.notify_on_exceptions !== false) {
      const thresholdDays = prefs?.exception_age_threshold_days ?? 3;
      const thresholdMs = thresholdDays * 86_400_000;
      const now = Date.now();
      const oldestByClient = new Map<string, { count: number; oldestAgeDays: number }>();
      for (const e of openExceptions) {
        const ageMs = now - new Date(e.created_at).getTime();
        if (ageMs < thresholdMs) continue;
        const entry = oldestByClient.get(e.client_id) ?? { count: 0, oldestAgeDays: 0 };
        entry.count += 1;
        entry.oldestAgeDays = Math.max(entry.oldestAgeDays, Math.floor(ageMs / 86_400_000));
        oldestByClient.set(e.client_id, entry);
      }
      for (const [clientId, { count, oldestAgeDays }] of oldestByClient) {
        attention.push({
          kind: "aging_exception",
          clientId,
          clientName: clientNames.get(clientId) ?? "Unbekannt",
          detail: `${count} Ausnahme(n) seit ${oldestAgeDays} Tagen offen (Schwellenwert: ${thresholdDays})`,
        });
      }
    }

    // Zero-filled day buckets so the trend line doesn't skip days with no
    // activity — a gap in the x-axis reads as missing data, not as zero.
    const bookedByDay = new Map<string, number>();
    for (let i = 0; i < TREND_DAYS; i++) {
      const day = new Date(trendStart.getTime() + i * 86_400_000);
      bookedByDay.set(toDayKey(day.toISOString()), 0);
    }
    for (const item of trendItemsRes.data ?? []) {
      if (item.outcome !== "booked") continue;
      const day = toDayKey(item.created_at);
      if (bookedByDay.has(day)) bookedByDay.set(day, (bookedByDay.get(day) ?? 0) + 1);
    }
    const dailyBooked = Array.from(bookedByDay.entries()).map(([date, booked]) => ({
      date,
      booked,
    }));

    const pricing = new Map<string, ModelPricing>(
      (pricingRes.data ?? []).map((p) => [
        p.model,
        {
          inputUsdPerMillion: p.input_usd_per_million,
          outputUsdPerMillion: p.output_usd_per_million,
        },
      ]),
    );
    const { costUsd: tokensTodayCostUsd, fullyPriced: tokensTodayFullyPriced } = computeCostUsd(
      (itemsTodayRes.data ?? []).map((i) => ({
        model: i.model_used,
        inputTokens: i.input_tokens,
        outputTokens: i.output_tokens,
      })),
      pricing,
    );

    return {
      activeClients: clients.filter((c) => c.status === "active").length,
      totalClients: clients.length,
      bookedToday: bookedRes.count ?? 0,
      openExceptions: openExcRes.count ?? 0,
      tokensToday: (runsTodayRes.data ?? []).reduce(
        (sum, r) => sum + (r.tokens_used_total ?? 0),
        0,
      ),
      tokensTodayCostUsd,
      tokensTodayFullyPriced,
      attention,
      dailyBooked,
    };
  });
