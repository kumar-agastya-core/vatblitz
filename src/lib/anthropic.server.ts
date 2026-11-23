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
// converts silence past the timeout into a normal, already-handled failure
// instead.
//
// Kept well under Cloudflare's ~100s edge-to-origin connection limit —
// confirmed live that a 90s per-attempt timeout sits too close to that
// ceiling: the platform can kill the whole request (isolate and all,
// including any pending in-process setTimeout) before the app's own 90s
// timer ever gets a chance to fire, so NOTHING gets logged, not even the
// retry/error path that's supposed to make a hang visible. 20s/attempt with
// a short backoff keeps the full 3-attempt ladder's worst case (see
// `attempt < 3` below) comfortably under that ceiling, so a hang always
// produces at least one logged retry before the platform could ever cut
// the connection.
const CLAUDE_FETCH_TIMEOUT_MS = 20_000;

export const DEFAULT_CLAUDE_MODEL = "claude-haiku-4-5-20251001";

// Real-limit-aware pacing instead of a guessed fixed gap: processor.py's
// flat 15s-between-every-call rule (ported here unchanged) had no relation
// to this key's actual Anthropic rate limit — too slow on a generous tier
// (every voucher now needs a Claude call since Gemini was removed from the
// extraction cascade, so 15s/call adds minutes across a batch for no
// reason), and it wouldn't have been tight enough to avoid a 429 on a
// stingier one either, since it isn't based on anything Anthropic actually
// reports. Anthropic's own response headers
// (anthropic-ratelimit-<resource>-remaining/-reset) say exactly how much
// headroom is left on every resource (requests, tokens, …) and when it
// resets — tracked here and only waited on for real once one of them is
// actually exhausted, never on a guess.
type RateLimitState = { remaining: number; resetAt: number };
let rateLimitState: RateLimitState | null = null;
let lastClaudeCallAt = 0;

// A stale/bad reading should never stall a voucher for minutes by itself —
// the 429 retry ladder below is the real safety net for that. This just
// caps how long the proactive wait can ever be.
const MAX_PROACTIVE_WAIT_MS = 20_000;
// Floor only — guarantees two calls in the same tick never literally
// overlap. Everything else is paced by the real remaining-quota reading
// above, not a fixed interval.
const MIN_GAP_FLOOR_MS = 250;

const RATE_LIMIT_RESOURCES = ["requests", "tokens", "input-tokens", "output-tokens"];

/** Reads whichever of Anthropic's per-resource rate-limit header pairs are
 * present on this response and keeps whichever is most restrictive right
 * now — any single one hitting 0 is what actually triggers a 429, so the
 * tightest one is the one that matters for pacing the next call. */
function captureRateLimitHeaders(headers: Headers): void {
  let tightest: RateLimitState | null = null;
  for (const resource of RATE_LIMIT_RESOURCES) {
    const remainingHeader = headers.get(`anthropic-ratelimit-${resource}-remaining`);
    const resetHeader = headers.get(`anthropic-ratelimit-${resource}-reset`);
    if (remainingHeader == null || resetHeader == null) continue;
    const remaining = Number(remainingHeader);
    const resetAt = new Date(resetHeader).getTime();
    if (!Number.isFinite(remaining) || !Number.isFinite(resetAt)) continue;
    if (!tightest || remaining < tightest.remaining) tightest = { remaining, resetAt };
  }
  if (tightest) rateLimitState = tightest;
}

async function throttleClaude(): Promise<void> {
  const elapsed = Date.now() - lastClaudeCallAt;
  if (elapsed < MIN_GAP_FLOOR_MS) {
    await new Promise((resolve) => setTimeout(resolve, MIN_GAP_FLOOR_MS - elapsed));
  }
  if (rateLimitState && rateLimitState.remaining <= 0) {
    const waitMs = Math.min(
      Math.max(rateLimitState.resetAt - Date.now(), 0),
      MAX_PROACTIVE_WAIT_MS,
    );
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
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
  /** Fired right before each retry wait — without this, a run's Debug tab
   * showed the "Claude Extraktion" checkpoint and then total silence for
   * however long the retry ladder took (up to ~10 minutes worst case across
   * 4 attempts), with no way to tell a timeout from a 429 from a 5xx. */
  onRetry?:
    | ((info: {
        attempt: number;
        reason: "timeout" | "network_error" | "rate_limited" | "server_error";
        waitMs: number;
        status?: number;
      }) => void)
    | undefined;
}): Promise<ClaudeExtractResult> {
  const model = opts.model ?? DEFAULT_CLAUDE_MODEL;
  // Short initial backoff, same ceiling-margin reasoning as
  // CLAUDE_FETCH_TIMEOUT_MS above — the old 60s start meant even a single
  // retry's wait alone could exceed Cloudflare's ~100s connection limit.
  let wait = 3_000;

  // 3 attempts, not 4 — worst case is now 3×20s (timeouts) + 3s + 4.5s
  // (backoffs) ≈ 67.5s, comfortably under the platform ceiling instead of
  // flirting with it.
  for (let attempt = 0; attempt < 3; attempt++) {
    await throttleClaude();
    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    // Racing an independent timer instead of relying solely on
    // controller.abort() actually interrupting the fetch — confirmed live
    // that it doesn't always: the same voucher's PDF-extraction call hung
    // past 90s on every run with controller.signal wired in, no AbortError
    // ever thrown, no retry logged (some runtimes don't reliably cancel a
    // connection stalled before/during the handshake). This guarantees the
    // attempt moves on after CLAUDE_FETCH_TIMEOUT_MS regardless of whether
    // the underlying fetch implementation honors the abort signal; .abort()
    // is still called too, as best-effort cleanup.
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        controller.abort();
        const err = new Error(`Claude-Anfrage ohne Antwort nach ${CLAUDE_FETCH_TIMEOUT_MS / 1000}s`);
        err.name = "AbortError";
        reject(err);
      }, CLAUDE_FETCH_TIMEOUT_MS);
    });
    try {
      const res = await Promise.race([
        fetch(ANTHROPIC_API_BASE, {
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
        }),
        timeoutPromise,
      ]);

      // Capture on every response, success or not — this is what makes the
      // NEXT call's throttleClaude() pacing decision reflect Anthropic's
      // actual current state instead of a guess.
      captureRateLimitHeaders(res.headers);

      if (res.status === 429 || res.status >= 500) {
        if (attempt >= 2) {
          const body = await res.text().catch(() => "");
          throw new Error(`Claude API-Fehler ${res.status} nach 3 Versuchen: ${body.slice(0, 200)}`);
        }
        // Honor Retry-After when Anthropic sends one (same pattern already
        // used for Lexware's 429 handling) — only fall back to the fixed
        // escalating ladder when it doesn't.
        const retryAfterHeader = Number(res.headers.get("retry-after"));
        const waitMs =
          Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
            ? retryAfterHeader * 1000
            : wait;
        opts.onRetry?.({
          attempt: attempt + 1,
          reason: res.status === 429 ? "rate_limited" : "server_error",
          waitMs,
          status: res.status,
        });
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        wait *= 1.5;
        lastClaudeCallAt = Date.now();
        continue;
      }

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Claude API-Fehler ${res.status}: ${body.slice(0, 300)}`);
      }

      // res.json() races the SAME timeoutPromise — fetch() resolves once
      // HEADERS arrive, not once the body is fully read, so a response that
      // stalls mid-body needs the same independent-timer protection as the
      // fetch call itself.
      const data = (await Promise.race([res.json(), timeoutPromise])) as {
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
    } catch (e) {
      const timedOut = e instanceof Error && e.name === "AbortError";
      if (attempt >= 2) {
        throw new Error(
          timedOut
            ? `Claude-Anfrage nach ${CLAUDE_FETCH_TIMEOUT_MS / 1000}s ohne Antwort abgebrochen (3 Versuche)`
            : e instanceof Error && e.message.startsWith("Claude API-Fehler")
              ? e.message
              : `Claude-Anfrage fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
      if (e instanceof Error && e.message.startsWith("Claude API-Fehler")) {
        // Already handled/retried above (429/5xx) — reaching here only on
        // the final non-retryable `!res.ok` branch, which is a hard failure.
        throw e;
      }
      // Same backoff-and-retry treatment as a 429/5xx — a hang (whether
      // during the fetch itself or while streaming the body) is just as
      // transient/retryable as an overload response.
      opts.onRetry?.({
        attempt: attempt + 1,
        reason: timedOut ? "timeout" : "network_error",
        waitMs: wait,
      });
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait *= 1.5;
      lastClaudeCallAt = Date.now();
      continue;
    } finally {
      clearTimeout(timeoutId);
    }
  }
  throw new Error("Claude retry loop exhausted");
}

/** Sends a PDF (base64) + prompt to Claude in one combined call. `system`
 * accepts either a plain string (uncached, legacy) or an array of blocks
 * with cache_control markers (prompt caching). */
/** Turns an onRetry callback into a human-readable warn-level log line —
 * shared across every call site instead of each one formatting it slightly
 * differently. Takes any logger shaped like RunLogger.forVoucher()'s
 * return value (vlog) or RunLogger itself (log), both of which already
 * expose warn(step, message, detail). */
export function logClaudeRetry(
  logger: { warn: (step: string, message: string, detail?: Record<string, unknown>) => void },
): NonNullable<Parameters<typeof callClaudeMessages>[0]["onRetry"]> {
  return (info) => {
    const reasonText =
      info.reason === "timeout"
        ? `Zeitüberschreitung nach ${CLAUDE_FETCH_TIMEOUT_MS / 1000}s`
        : info.reason === "rate_limited"
          ? "Rate-Limit (429)"
          : info.reason === "server_error"
            ? `Server-Fehler (${info.status})`
            : "Netzwerkfehler";
    logger.warn(
      "claude",
      `Claude-Anfrage wird wiederholt (Versuch ${info.attempt}/4) — ${reasonText}, warte ${Math.round(info.waitMs / 1000)}s`,
      { attempt: info.attempt, reason: info.reason, waitMs: info.waitMs, status: info.status },
    );
  };
}

export async function callClaudeWithPdf(opts: {
  apiKey: string;
  model?: string;
  system: string | SystemBlock[];
  prompt: string;
  pdfBase64: string;
  maxTokens?: number;
  onRetry?: Parameters<typeof callClaudeMessages>[0]["onRetry"] | undefined;
}): Promise<ClaudeExtractResult> {
  return callClaudeMessages({
    apiKey: opts.apiKey,
    model: opts.model,
    system: opts.system,
    maxTokens: opts.maxTokens,
    onRetry: opts.onRetry,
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
  onRetry?: Parameters<typeof callClaudeMessages>[0]["onRetry"] | undefined;
}): Promise<ClaudeExtractResult> {
  return callClaudeMessages({
    apiKey: opts.apiKey,
    model: opts.model,
    system: opts.system,
    maxTokens: opts.maxTokens,
    onRetry: opts.onRetry,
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
