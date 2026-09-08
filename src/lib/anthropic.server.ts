// Server-only: minimal Claude client via direct fetch (no SDK — keeps the
// same Workers-compat guarantee as lexware.server.ts's lexwareFetch, and
// avoids adding a dependency for one call site).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

import { getAnthropicKeyRow } from "./data/admin";
import { decryptSecret } from "./crypto.server";

const ANTHROPIC_API_ROOT = "https://api.anthropic.com/v1";
const ANTHROPIC_API_BASE = `${ANTHROPIC_API_ROOT}/messages`;
const ANTHROPIC_VERSION = "2023-06-01";

// No timeout on this fetch used to mean a genuinely hung request (network
// stall, provider never responding) froze the entire run forever — nothing
// downstream (the 429/5xx retry loop below, the per-voucher loop, the cron
// dispatcher) can recover from a fetch() that simply never resolves. This
// converts silence past 90s into a normal, already-handled failure instead.
const CLAUDE_FETCH_TIMEOUT_MS = 90_000;

export const DEFAULT_CLAUDE_MODEL = "claude-haiku-4-5-20251001";

// Mirrors processor.py's _CLAUDE_MIN_GAP — Anthropic rate limits are per-key,
// not per-request-type, so throttle every call from this process the same way.
const CLAUDE_MIN_GAP_MS = 15_000;
let lastClaudeCallAt = 0;

async function throttleClaude(): Promise<void> {
  const elapsed = Date.now() - lastClaudeCallAt;
  if (elapsed < CLAUDE_MIN_GAP_MS) {
    await new Promise((resolve) => setTimeout(resolve, CLAUDE_MIN_GAP_MS - elapsed));
  }
  lastClaudeCallAt = Date.now();
}

export type ClaudeExtractResult = {
  text: string;
  /** input + output — kept for the existing "tokens used" displays. */
  tokensUsed: number;
  inputTokens: number;
  outputTokens: number;
  /** Prompt-cache token counts — cache writes bill at 1.25×, reads at ~0.1×
   * of the input rate. Tracked separately so cost math never silently folds
   * them into the full-price input count. */
  cacheCreationTokens: number;
  cacheReadTokens: number;
};

/** A system block; `cache_control` marks the prompt-cache boundary so the
 * static rule/category text is billed at the cached rate on every call
 * after the first (5-min TTL, refreshed on each hit — the pipeline's one
 * call per ≥15s keeps it warm for the whole run). */
export type SystemBlock = {
  type: "text";
  text: string;
  cache_control?: { type: "ephemeral" };
};

type ClaudeContentBlock =
  | { type: "text"; text: string }
  | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string } };

/** Shared call + retry/backoff logic (mirrors processor.py's
 * _claude_call), used by both the PDF-attached call and the lean
 * text-only calls (categorize-only, same-entity disambiguation). */
async function callClaudeMessages(opts: {
  apiKey: string;
  model?: string | undefined;
  system: string | SystemBlock[];
  content: ClaudeContentBlock[];
  maxTokens?: number | undefined;
}): Promise<ClaudeExtractResult> {
  const model = opts.model ?? DEFAULT_CLAUDE_MODEL;
  let wait = 60_000;

  for (let attempt = 0; attempt < 4; attempt++) {
    await throttleClaude();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), CLAUDE_FETCH_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(ANTHROPIC_API_BASE, {
        method: "POST",
        headers: {
          "x-api-key": opts.apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model,
          max_tokens: opts.maxTokens ?? 1400,
          system: opts.system,
          messages: [{ role: "user", content: opts.content }],
        }),
        signal: controller.signal,
      });
    } catch (e) {
      const timedOut = e instanceof Error && e.name === "AbortError";
      if (attempt >= 3) {
        throw new Error(
          timedOut
            ? `Claude-Anfrage nach ${CLAUDE_FETCH_TIMEOUT_MS / 1000}s ohne Antwort abgebrochen (4 Versuche)`
            : `Claude-Anfrage fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
      // Same backoff-and-retry treatment as a 429/5xx below — a hang is
      // just as transient/retryable as an overload response.
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait *= 1.5;
      lastClaudeCallAt = Date.now();
      continue;
    } finally {
      clearTimeout(timeoutId);
    }

    if (res.status === 429 || res.status >= 500) {
      if (attempt >= 3) {
        const body = await res.text().catch(() => "");
        throw new Error(`Claude API-Fehler ${res.status} nach 4 Versuchen: ${body.slice(0, 200)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait *= 1.5;
      lastClaudeCallAt = Date.now();
      continue;
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Claude API-Fehler ${res.status}: ${body.slice(0, 300)}`);
    }

    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: {
        input_tokens?: number;
        output_tokens?: number;
        cache_creation_input_tokens?: number;
        cache_read_input_tokens?: number;
      };
    };
    const text = data.content?.find((c) => c.type === "text")?.text ?? "";
    const inputTokens = data.usage?.input_tokens ?? 0;
    const outputTokens = data.usage?.output_tokens ?? 0;
    const cacheCreationTokens = data.usage?.cache_creation_input_tokens ?? 0;
    const cacheReadTokens = data.usage?.cache_read_input_tokens ?? 0;
    return {
      text,
      tokensUsed: inputTokens + outputTokens,
      inputTokens,
      outputTokens,
      cacheCreationTokens,
      cacheReadTokens,
    };
  }
  throw new Error("Claude retry loop exhausted");
}

/** Sends a PDF (base64) + prompt to Claude in one combined call. `system`
 * accepts either a plain string (uncached, legacy) or an array of blocks
 * with cache_control markers (prompt caching). */
export async function callClaudeWithPdf(opts: {
  apiKey: string;
  model?: string;
  system: string | SystemBlock[];
  prompt: string;
  pdfBase64: string;
  maxTokens?: number;
}): Promise<ClaudeExtractResult> {
  return callClaudeMessages({
    apiKey: opts.apiKey,
    model: opts.model,
    system: opts.system,
    maxTokens: opts.maxTokens,
    content: [
      {
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: opts.pdfBase64 },
      },
      { type: "text", text: opts.prompt },
    ],
  });
}

/** Text-only call — no PDF attached. Used for the categorize-only Tier C
 * call (extraction already happened via ZUGFeRD/Gemini) and the cheap
 * "same entity?" borderline-match disambiguation, both far smaller and
 * cheaper than re-sending the PDF. */
export async function callClaudeText(opts: {
  apiKey: string;
  model?: string;
  system: string | SystemBlock[];
  prompt: string;
  maxTokens?: number;
}): Promise<ClaudeExtractResult> {
  return callClaudeMessages({
    apiKey: opts.apiKey,
    model: opts.model,
    system: opts.system,
    maxTokens: opts.maxTokens,
    content: [{ type: "text", text: opts.prompt }],
  });
}

export type ClaudeModel = {
  id: string;
  displayName: string;
  createdAt: string | null;
};

/** GET /v1/models — lists the models this API key actually has access to,
 * so a client's model picker only ever offers real, callable options
 * instead of a hardcoded guess that could drift from what Anthropic
 * currently exposes. Same auth as the Messages API. */
export async function listAvailableModels(apiKey: string): Promise<ClaudeModel[]> {
  const res = await fetch(`${ANTHROPIC_API_ROOT}/models?limit=1000`, {
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Claude API-Fehler ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    data?: Array<{ id: string; display_name?: string; created_at?: string }>;
  };
  return (data.data ?? []).map((m) => ({
    id: m.id,
    displayName: m.display_name ?? m.id,
    createdAt: m.created_at ?? null,
  }));
}

/** Resolves the Anthropic API key to actually use: the one stored (encrypted)
 * via Settings takes priority — that's the "swap it from the front end
 * whenever needed" path — falling back to the ANTHROPIC_API_KEY env var so
 * a deploy-time-only setup keeps working unchanged. Returns null if neither
 * is configured; callers decide how to fail (the pipeline writes a clean
 * "failed" report, the model picker shows "not configured"). */
export async function resolveAnthropicApiKey(
  supabase: SupabaseClient<Database>,
): Promise<string | null> {
  const { data: row } = await getAnthropicKeyRow(supabase);
  if (row?.anthropic_api_key_encrypted) {
    try {
      return await decryptSecret(row.anthropic_api_key_encrypted);
    } catch {
      // Falls through to the env var — a corrupt stored key shouldn't take
      // down a run that would otherwise work via the deploy-time fallback.
    }
  }
  return process.env["ANTHROPIC_API_KEY"] ?? null;
}
