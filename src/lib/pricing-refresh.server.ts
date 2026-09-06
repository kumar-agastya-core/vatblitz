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
import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";

type DB = SupabaseClient<Database>;

const ANTHROPIC_PRICING_URL = "https://platform.claude.com/docs/en/about-claude/pricing";
const GEMINI_PRICING_URL = "https://ai.google.dev/gemini-api/docs/pricing";

// Real, confirmed model IDs only (from Anthropic's actual API and this
// session's own environment) — mapped to the friendly names the pricing
// page's table uses. Deliberately not guessing IDs for every row on the
// page (e.g. "Claude Opus 4.8"'s exact API string isn't confirmed here) —
// an unmapped row is just skipped, not fabricated.
const CLAUDE_FRIENDLY_TO_ID: Record<string, string> = {
  "Claude Fable 5": "claude-fable-5",
  "Claude Opus 5": "claude-opus-5",
  "Claude Sonnet 5": "claude-sonnet-5",
  "Claude Haiku 4.5": "claude-haiku-4-5-20251001",
};

// Real Gemini model IDs worth pricing (whatever the live model picker in
// Settings might offer) — matched directly against the page's own
// `<h2 id="...">` anchors, which use the exact API model ID.
const GEMINI_MODEL_IDS = ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.5-flash-lite"];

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
 * </tr>...</tbody></table>. Verified against the real live page. */
export function parseAnthropicPricing(html: string): ParsedPricing {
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
    const id = CLAUDE_FRIENDLY_TO_ID[name];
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
 * live page for gemini-2.5-flash and gemini-2.5-pro. */
export function parseGeminiPricing(html: string): ParsedPricing {
  const result: ParsedPricing = new Map();
  for (const modelId of GEMINI_MODEL_IDS) {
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
    const res = await fetch(ANTHROPIC_PRICING_URL, { headers: { "user-agent": "Mozilla/5.0" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    claudePricing = parseAnthropicPricing(await res.text());
    const expected = Object.keys(CLAUDE_FRIENDLY_TO_ID).length;
    notes.push(`Claude: ${claudePricing.size}/${expected} Modelle aktualisiert`);
    if (claudePricing.size > 0) anyOk = true;
    if (claudePricing.size < expected) anyFail = true;
  } catch (e) {
    notes.push(`Claude: Abruf fehlgeschlagen (${e instanceof Error ? e.message : String(e)})`);
    anyFail = true;
  }

  let geminiPricing: ParsedPricing = new Map();
  try {
    const res = await fetch(GEMINI_PRICING_URL, { headers: { "user-agent": "Mozilla/5.0" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    geminiPricing = parseGeminiPricing(await res.text());
    notes.push(`Gemini: ${geminiPricing.size}/${GEMINI_MODEL_IDS.length} Modelle aktualisiert`);
    if (geminiPricing.size > 0) anyOk = true;
    if (geminiPricing.size < GEMINI_MODEL_IDS.length) anyFail = true;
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
