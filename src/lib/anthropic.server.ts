// Server-only: minimal Claude client via direct fetch (no SDK — keeps the
// same Workers-compat guarantee as lexware.server.ts's lexwareFetch, and
// avoids adding a dependency for one call site).

const ANTHROPIC_API_BASE = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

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

export type ClaudeExtractResult = { text: string; tokensUsed: number };

/** Sends a PDF (base64) + prompt to Claude in one combined call, with
 * exponential backoff on 429/5xx — mirrors processor.py's _claude_call. */
export async function callClaudeWithPdf(opts: {
  apiKey: string;
  model?: string;
  system: string;
  prompt: string;
  pdfBase64: string;
  maxTokens?: number;
}): Promise<ClaudeExtractResult> {
  const model = opts.model ?? "claude-haiku-4-5-20251001";
  let wait = 60_000;

  for (let attempt = 0; attempt < 4; attempt++) {
    await throttleClaude();
    const res = await fetch(ANTHROPIC_API_BASE, {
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
        messages: [
          {
            role: "user",
            content: [
              {
                type: "document",
                source: { type: "base64", media_type: "application/pdf", data: opts.pdfBase64 },
              },
              { type: "text", text: opts.prompt },
            ],
          },
        ],
      }),
    });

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
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = data.content?.find((c) => c.type === "text")?.text ?? "";
    const tokensUsed = (data.usage?.input_tokens ?? 0) + (data.usage?.output_tokens ?? 0);
    return { text, tokensUsed };
  }
  throw new Error("Claude retry loop exhausted");
}
