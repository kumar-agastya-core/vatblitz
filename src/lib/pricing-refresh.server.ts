// Auto-refreshes ai_model_pricing from each provider's own public pricing
// page — no vendor exposes a JSON pricing API, so this is a best-effort
// HTML scrape of the real, live docs pages, not an official feed. Verified
// against the real live pages before writing this (both are genuinely
// server-rendered with a stable table structure, not JS-only), but a
// future page redesign could break it — a failed/partial parse never
// overwrites a model's existing price with a wrong or missing one, and
// the refresh status/summary is always recorded so a break is visible in
// Settings rather than silently wrong.
import { listModelPricing, upsertModelPricing } from "./data/ai-pricing";
import { updatePricingRefreshStatus } from "./data/admin";
import { listAvailableModels, resolveAnthropicApiKey } from "./anthropic.server";
import { listGeminiModels, resolveGeminiApiKey } from "./gemini.server";
import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";

type DB = SupabaseClient<Database>;

const ANTHROPIC_PRICING_URL = "https://platform.claude.com/docs/en/about-claude/pricing";
const GEMINI_PRICING_URL = "https://ai.google.dev/gemini-api/docs/pricing";

/** Builds a friendly-name -> real API model ID map from the live
 * GET /v1/models list (Anthropic's own display_name field, which matches
 * the pricing table's row names) rather than a hardcoded list of the few
 * models this app happens to use today — this way every model actually
 * available on the configured key gets priced, including ones added to
 * the account/pricing page later, with zero manual updates here. A row on
 * the pricing page with no match in this map (e.g. a model this account
 * doesn't have access to) is just skipped, never fabricated. */
function claudeNameToIdMap(models: { id: string; displayName: string }[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of models) map.set(m.displayName.trim().toLowerCase(), m.id);
  return map;
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function firstDollarAmount(text: string): number | null {
  const m = /\$([0-9]+(?:\.[0-9]+)?)/.exec(text);
  return m ? Number(m[1]) : null;
}

export type ParsedPricing = Map<string, { input: number; output: number }>;

/** Parses Anthropic's real pricing table: <table><thead>...Base input
 * tokens...</thead><tbody><tr><td>Model name</td><td>base input</td>
 * <td>5m write</td><td>1h write</td><td>cache hit</td><td>output</td>
 * </tr>...</tbody></table>. Verified against the real live page.
 * `nameToId` maps the table's own friendly names (lowercased) to real API
 * model IDs — build it from the live /v1/models list, not a hardcoded
 * guess, so every model the account actually has gets priced. A row whose
 * name isn't in the map is skipped, never fabricated. */
export function parseAnthropicPricing(html: string, nameToId: Map<string, string>): ParsedPricing {
  const result: ParsedPricing = new Map();
  const tableMatch =
    /<table><thead><tr><th>Model<\/th><th>Base input tokens<\/th>.*?<\/table>/s.exec(html);
  if (!tableMatch) return result;
  const rows = tableMatch[0].match(/<tr>(.*?)<\/tr>/gs) ?? [];
  for (const row of rows.slice(1)) {
    const cells = [...row.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((m) => m[1]!);
    if (cells.length < 6) continue;
    const name = stripTags(cells[0]!)
      .replace(/\s*\([^)]*\)\s*$/, "")
      .trim();
    const id = nameToId.get(name.toLowerCase());
    if (!id) continue;
    const input = firstDollarAmount(stripTags(cells[1]!));
    const output = firstDollarAmount(stripTags(cells[5]!));
    if (input == null || output == null) continue;
    result.set(id, { input, output });
  }
  return result;
}

/** Parses Gemini's real per-model pricing sections: each model has its own
 * <h2 id="{model-id}"> anchor (the exact API model ID), followed by a
 * "Standard" pricing-table with "Input price"/"Output price" rows, each
 * with a Free-Tier cell and a Paid-Tier cell — the Paid-Tier cell's first
 * dollar figure is the one that matters here. Verified against the real
 * live page for gemini-2.5-flash and gemini-2.5-pro. `modelIds` should be
 * the real, live model list for the configured key (not a hardcoded
 * handful) — a model with no matching anchor on the page (no public
 * per-token price, e.g. an embedding model) is just skipped. */
export function parseGeminiPricing(html: string, modelIds: string[]): ParsedPricing {
  const result: ParsedPricing = new Map();
  for (const modelId of modelIds) {
    const anchor = new RegExp(`<h2 id="${modelId}"[^>]*>.*?<\\/h2>`, "s").exec(html);
    if (!anchor) continue;
    const rest = html.slice(anchor.index + anchor[0].length);
    const boundary = /<h3[^>]*data-text="Batch"|<h2 id=/.exec(rest);
    const section = boundary ? rest.slice(0, boundary.index) : rest.slice(0, 4000);
    const inputRow = /<td>Input price<\/td>\s*<td>.*?<\/td>\s*<td>(.*?)<\/td>/s.exec(section);
    const outputRow = /<td>Output price[^<]*<\/td>\s*<td>.*?<\/td>\s*<td>(.*?)<\/td>/s.exec(
      section,
    );
    const input = inputRow ? firstDollarAmount(stripTags(inputRow[1]!)) : null;
    const output = outputRow ? firstDollarAmount(stripTags(outputRow[1]!)) : null;
    if (input == null || output == null) continue;
    result.set(modelId, { input, output });
  }
  return result;
}

export type PricingRefreshResult = {
  status: "ok" | "partial" | "failed";
  summary: string;
};

/** Fetches both providers' live pricing pages, parses them, and upserts
 * whatever was successfully matched into ai_model_pricing — a model this
 * refresh can't confidently find keeps whatever price is already on file
 * rather than being zeroed or removed. Called by both the daily cron
 * route and the manual "refresh now" button in Settings. */
export async function refreshAllModelPricing(supabase: DB): Promise<PricingRefreshResult> {
  const refreshedAt = new Date().toISOString();
  const notes: string[] = [];
  let anyOk = false;
  let anyFail = false;

  let claudePricing: ParsedPricing = new Map();
  try {
    const anthropicKey = await resolveAnthropicApiKey(supabase);
    if (!anthropicKey) {
      notes.push("Claude: kein API-Schlüssel hinterlegt, übersprungen");
    } else {
      const liveModels = await listAvailableModels(anthropicKey);
      const nameToId = claudeNameToIdMap(liveModels);
      const res = await fetch(ANTHROPIC_PRICING_URL, { headers: { "user-agent": "Mozilla/5.0" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      claudePricing = parseAnthropicPricing(await res.text(), nameToId);
      notes.push(`Claude: ${claudePricing.size}/${liveModels.length} Modelle aktualisiert`);
      if (claudePricing.size > 0) anyOk = true;
      if (claudePricing.size < liveModels.length) anyFail = true;
    }
  } catch (e) {
    notes.push(`Claude: Abruf fehlgeschlagen (${e instanceof Error ? e.message : String(e)})`);
    anyFail = true;
  }

  let geminiPricing: ParsedPricing = new Map();
  try {
    const geminiKey = await resolveGeminiApiKey(supabase);
    if (!geminiKey) {
      notes.push("Gemini: kein API-Schlüssel hinterlegt, übersprungen");
    } else {
      const liveModels = await listGeminiModels(geminiKey);
      const modelIds = liveModels.map((m) => m.id);
      const res = await fetch(GEMINI_PRICING_URL, { headers: { "user-agent": "Mozilla/5.0" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      geminiPricing = parseGeminiPricing(await res.text(), modelIds);
      notes.push(`Gemini: ${geminiPricing.size}/${modelIds.length} Modelle aktualisiert`);
      if (geminiPricing.size > 0) anyOk = true;
      if (geminiPricing.size < modelIds.length) anyFail = true;
    }
  } catch (e) {
    notes.push(`Gemini: Abruf fehlgeschlagen (${e instanceof Error ? e.message : String(e)})`);
    anyFail = true;
  }

  for (const [model, { input, output }] of [...claudePricing, ...geminiPricing]) {
    await upsertModelPricing(supabase, {
      model,
      input_usd_per_million: input,
      output_usd_per_million: output,
    });
  }

  const status: PricingRefreshResult["status"] = !anyOk ? "failed" : anyFail ? "partial" : "ok";
  const summary = notes.join(" · ");
  await updatePricingRefreshStatus(supabase, { refreshedAt, status, summary });
  return { status, summary };
}

/** Read-only helper for the Settings page's "current pricing table" view —
 * used only to check whether anything is on file at all before deciding
 * whether to bother auto-seeding. */
export async function hasAnyPricingOnFile(supabase: DB): Promise<boolean> {
  const { data } = await listModelPricing(supabase);
  return (data?.length ?? 0) > 0;
}
