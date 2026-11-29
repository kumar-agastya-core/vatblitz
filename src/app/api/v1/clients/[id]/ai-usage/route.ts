// Real, per-client Claude-API token usage, pulled live from Anthropic's own Usage & Cost Analytics API
// (https://api.anthropic.com/v1/organizations/analytics/usage) — not a number we compute ourselves from logging
// our own calls. That endpoint is org-wide and requires an Admin API key (sk-ant-admin...), which is firm-level
// (ANTHROPIC_ADMIN_API_KEY in .env, provisioned once by whoever owns the Anthropic org) — a client's own regular
// key (client-ai-key.ts) cannot call it. We filter the org-wide report down to one client via api_key_ids[], using
// the "apikey_..." id stored on Client.anthropicKeyId (not secret — it just names which key to filter by).
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";

const ANTHROPIC_VERSION = "2023-06-01";
const ANALYTICS_BETA = "analytics-usage-cost-2026-08-24";

interface UsageRow {
  starting_at: string; ending_at: string;
  group: { api_key_id: string | null };
  usage: { uncached_input_tokens: number; cache_read_input_tokens: number; cache_creation: { ephemeral_1h_input_tokens: number; ephemeral_5m_input_tokens: number }; output_tokens: number; total_tokens: number; requests: number };
}

export const GET = croute(ALL, async (c) => {
  const client = await db.client.findUniqueOrThrow({ where: { id: c.client.id }, select: { anthropicKeyId: true, name: true } });
  if (!client.anthropicKeyId) return { configured: false, adminKeyConfigured: !!process.env.ANTHROPIC_ADMIN_API_KEY, hours: [], totals: null };

  const adminKey = process.env.ANTHROPIC_ADMIN_API_KEY;
  if (!adminKey) return { configured: true, adminKeyConfigured: false, hours: [], totals: null };

  const hoursBack = Math.min(168, Math.max(1, Number(c.req.nextUrl.searchParams.get("hours")) || 24));
  const endingAt = new Date();
  const startingAt = new Date(endingAt.getTime() - hoursBack * 3600_000);

  const qs = new URLSearchParams();
  qs.set("starting_at", startingAt.toISOString());
  qs.set("ending_at", endingAt.toISOString());
  qs.set("time_bucket_width", "1h");
  qs.set("limit", String(hoursBack));
  qs.append("api_key_ids[]", client.anthropicKeyId);

  const res = await fetch(`https://api.anthropic.com/v1/organizations/analytics/usage?${qs.toString()}`, {
    headers: { "x-api-key": adminKey, "anthropic-version": ANTHROPIC_VERSION, "anthropic-beta": ANALYTICS_BETA },
  });
  if (!res.ok) throw new HttpError(502, `Anthropic Usage API: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const body: { data: UsageRow[]; data_refreshed_at: string | null } = await res.json();

  const hours = body.data.map((bucket) => ({
    startingAt: bucket.starting_at,
    endingAt: bucket.ending_at,
    requests: bucket.usage?.requests ?? 0,
    inputTokens: (bucket.usage?.uncached_input_tokens ?? 0) + (bucket.usage?.cache_read_input_tokens ?? 0) + (bucket.usage?.cache_creation?.ephemeral_1h_input_tokens ?? 0) + (bucket.usage?.cache_creation?.ephemeral_5m_input_tokens ?? 0),
    outputTokens: bucket.usage?.output_tokens ?? 0,
    totalTokens: bucket.usage?.total_tokens ?? 0,
  }));
  const totals = hours.reduce((a, h) => ({ requests: a.requests + h.requests, inputTokens: a.inputTokens + h.inputTokens, outputTokens: a.outputTokens + h.outputTokens, totalTokens: a.totalTokens + h.totalTokens }), { requests: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 });

  return { configured: true, adminKeyConfigured: true, keyId: client.anthropicKeyId, hoursBack, dataRefreshedAt: body.data_refreshed_at ?? null, hours, totals };
});
