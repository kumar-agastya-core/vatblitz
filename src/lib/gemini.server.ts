// Server-only: Gemini Flash client for Stage 2 (extraction). Direct fetch,
// no SDK — same reasoning as anthropic.server.ts / lexware.server.ts (no
// extra dependency, Workers-runtime-safe). See
// VatBlitz_Target_Solution.md §3 Stage 2 Path B for the schema this returns.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

import { getGeminiKeyRow } from "./data/admin";
import { decryptSecret } from "./crypto.server";

const GEMINI_API_ROOT = "https://generativelanguage.googleapis.com/v1beta";

// No timeout on this fetch used to mean a genuinely hung request (network
// stall, Google's API never responding) froze the entire pipeline run
// forever — nothing downstream could recover from a fetch() that simply
// never resolves. This converts silence past 90s into a normal, already
// -handled failure (falls through to Claude, same as any other Gemini error).
const GEMINI_FETCH_TIMEOUT_MS = 90_000;
// gemini-2.5-flash was retired for new users (404 "no longer available to
// new users", pointing callers at this replacement — confirmed directly
// from Google's own API error, not guessed). This is only the last-resort
// fallback anyway — production reads defaultModels.default_gemini_model
// (Settings) first; re-selecting the model there re-syncs it from Google's
// live model list via listGeminiModels.
export const DEFAULT_GEMINI_MODEL = "gemini-3.6-flash";

/** Thrown when Gemini answers 429 and a single retry still 429s — signals
 * quota exhaustion (not a momentary blip) to the orchestrator, which uses
 * this to stop calling Gemini for the rest of the run instead of paying a
 * failed call + retry on every remaining voucher (see the run-freeze bug
 * this fixes: 63 vouchers, every one burning a 429+retry before falling
 * through to Claude, one at a time). */
export class GeminiQuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeminiQuotaError";
  }
}

/** Resolves the Gemini API key: stored (encrypted) key from Settings takes
 * priority, falling back to the GEMINI_API_KEY env var. Mirrors
 * resolveAnthropicApiKey exactly. Returns null if neither is configured —
 * callers fall back to Claude for extraction in that case. */
export async function resolveGeminiApiKey(
  supabase: SupabaseClient<Database>,
): Promise<string | null> {
  const { data: row } = await getGeminiKeyRow(supabase);
  if (row?.gemini_api_key_encrypted) {
    try {
      return await decryptSecret(row.gemini_api_key_encrypted);
    } catch {
      // fall through to env var
    }
  }
  return process.env["GEMINI_API_KEY"] ?? null;
}

export type GeminiModel = { id: string; displayName: string };

/** GET /v1beta/models — used to verify a key before storing it (same
 * pattern as listAvailableModels for Anthropic). */
export async function listGeminiModels(apiKey: string): Promise<GeminiModel[]> {
  const res = await fetch(`${GEMINI_API_ROOT}/models?pageSize=200`, {
    headers: { "x-goog-api-key": apiKey },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Gemini API-Fehler ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    models?: Array<{ name: string; displayName?: string }>;
  };
  return (data.models ?? []).map((m) => ({
    id: m.name.replace(/^models\//, ""),
    displayName: m.displayName ?? m.name,
  }));
}

export type GeminiExtraction = {
  doc_type: "invoice" | "credit_note" | "receipt" | "reminder" | "other";
  vendor: {
    raw_name: string | null;
    legal_name: string | null;
    legal_form: string | null;
    vat_id: string | null;
    tax_number: string | null;
    iban: string | null;
    bic: string | null;
    address: {
      street: string | null;
      zip: string | null;
      city: string | null;
      country: string | null;
    };
    email: string | null;
    website: string | null;
  };
  recipient_name: string | null;
  invoice_number: string | null;
  issue_date: string | null;
  due_date: string | null;
  service_period: string | null;
  currency: string;
  totals: { net: number; tax: number; gross: number };
  tax_lines: Array<{
    rate: number;
    net: number;
    tax: number;
    category_hint?: "goods" | "deposit" | null;
  }>;
  line_items: Array<{ desc: string; qty: number; net: number; rate: number }>;
  description: string;
  bill_kind: string;
  category_group: string;
  flags: string[];
  confidence: number;
};

// A subset-of-OpenAPI schema — Gemini's structured-output contract. Mirrors
// the JSON shape from the target-solution doc's Stage 2 Path B exactly.
const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    doc_type: { type: "STRING", enum: ["invoice", "credit_note", "receipt", "reminder", "other"] },
    vendor: {
      type: "OBJECT",
      properties: {
        raw_name: { type: "STRING", nullable: true },
        legal_name: { type: "STRING", nullable: true },
        legal_form: { type: "STRING", nullable: true },
        vat_id: { type: "STRING", nullable: true },
        tax_number: { type: "STRING", nullable: true },
        iban: { type: "STRING", nullable: true },
        bic: { type: "STRING", nullable: true },
        address: {
          type: "OBJECT",
          properties: {
            street: { type: "STRING", nullable: true },
            zip: { type: "STRING", nullable: true },
            city: { type: "STRING", nullable: true },
            country: { type: "STRING", nullable: true },
          },
        },
        email: { type: "STRING", nullable: true },
        website: { type: "STRING", nullable: true },
      },
      required: ["raw_name"],
    },
    recipient_name: { type: "STRING", nullable: true },
    invoice_number: { type: "STRING", nullable: true },
    issue_date: { type: "STRING", nullable: true },
    due_date: { type: "STRING", nullable: true },
    service_period: { type: "STRING", nullable: true },
    currency: { type: "STRING" },
    totals: {
      type: "OBJECT",
      properties: {
        net: { type: "NUMBER" },
        tax: { type: "NUMBER" },
        gross: { type: "NUMBER" },
      },
      required: ["net", "tax", "gross"],
    },
    tax_lines: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          rate: { type: "NUMBER" },
          net: { type: "NUMBER" },
          tax: { type: "NUMBER" },
          category_hint: { type: "STRING", enum: ["goods", "deposit"], nullable: true },
        },
        required: ["rate", "net", "tax"],
      },
    },
    line_items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          desc: { type: "STRING" },
          qty: { type: "NUMBER" },
          net: { type: "NUMBER" },
          rate: { type: "NUMBER" },
        },
        required: ["desc"],
      },
    },
    description: { type: "STRING" },
    bill_kind: { type: "STRING" },
    category_group: { type: "STRING" },
    flags: { type: "ARRAY", items: { type: "STRING" } },
    confidence: { type: "NUMBER" },
  },
  required: [
    "doc_type",
    "vendor",
    "invoice_number",
    "currency",
    "totals",
    "tax_lines",
    "description",
    "bill_kind",
    "flags",
    "confidence",
  ],
} as const;

const EXTRACT_PROMPT = `\
Extract structured invoice/receipt data from the attached PDF. Follow the response schema exactly.
- vendor is the ISSUER of the invoice, never the recipient.
- recipient_name is who the invoice is addressed to (used for a self-exclusion check downstream).
- flags: include any of "reverse_charge_text", "foreign_vendor", "mixed_rates", "no_vat_shown",
  "kleinunternehmer_19UStG", "credit_note" that apply.
- bill_kind: short snake_case label, e.g. monthly_hosting, fuel, office_supplies.
- category_group: one short label for what kind of expense this is (e.g. "Software", "Reisen", "Fahrzeug").
- confidence: your own confidence (0.0-1.0) that every field above is correct.
- Only the first 3 pages and the last page of the document are provided if it was longer than that —
  if totals look incomplete, still report your best extraction and lower confidence accordingly.
- Deposit/Pfand/Leergut charges (returnable packaging/container deposits, common on German retail and
  wholesale receipts) are ALWAYS their own separate tax_lines entry — never merge them into the regular
  goods total, even when they share the same VAT rate. Tag that entry category_hint: "deposit". Tag every
  other tax_lines entry category_hint: "goods" (or omit it).
- tax_lines[].rate is a PERCENT NUMBER, not a fraction — a 19% line is rate: 19 (never 0.19), a 7% line
  is rate: 7 (never 0.07).`;

export type GeminiCallResult = {
  extraction: GeminiExtraction;
  inputTokens: number;
  outputTokens: number;
};

/** Sends a (possibly page-capped) PDF to Gemini Flash with a strict JSON
 * schema. Retries once with the validation error appended on a malformed
 * response; throws after that so the caller can fall back to Claude Haiku
 * (§3 Stage 2 Path B). */
export async function callGeminiExtract(opts: {
  apiKey: string;
  model?: string;
  pdfBase64: string;
}): Promise<GeminiCallResult> {
  const model = opts.model ?? DEFAULT_GEMINI_MODEL;
  let lastError: string | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = lastError
      ? `${EXTRACT_PROMPT}\n\nYour previous response failed validation: ${lastError}\nReturn corrected JSON matching the schema exactly.`
      : EXTRACT_PROMPT;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GEMINI_FETCH_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(`${GEMINI_API_ROOT}/models/${model}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": opts.apiKey, "content-type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { inline_data: { mime_type: "application/pdf", data: opts.pdfBase64 } },
                { text: prompt },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: RESPONSE_SCHEMA,
            temperature: 0,
          },
        }),
        signal: controller.signal,
      });
    } catch (e) {
      const timedOut = e instanceof Error && e.name === "AbortError";
      // Same transient treatment as a 429/5xx below — a hang is just as
      // retryable as an overload response, and either way this falls
      // through to Claude if the retry also fails.
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        continue;
      }
      throw new Error(
        timedOut
          ? `Gemini-Anfrage nach ${GEMINI_FETCH_TIMEOUT_MS / 1000}s ohne Antwort abgebrochen`
          : `Gemini-Anfrage fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      clearTimeout(timeoutId);
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      // Transient (rate-limited / momentarily overloaded) — retry once
      // before giving up to Claude, instead of treating a passing spike
      // in Google's own load the same as a real config/model error.
      const transient = [429, 500, 502, 503, 504].includes(res.status);
      if (transient && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        continue;
      }
      if (res.status === 429) {
        throw new GeminiQuotaError(`Gemini API-Fehler 429: ${body.slice(0, 300)}`);
      }
      throw new Error(`Gemini API-Fehler ${res.status}: ${body.slice(0, 300)}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const text = data.candidates?.[0]?.content?.parts?.find((p) => p.text)?.text ?? "";
    const inputTokens = data.usageMetadata?.promptTokenCount ?? 0;
    const outputTokens = data.usageMetadata?.candidatesTokenCount ?? 0;

    try {
      const parsed = JSON.parse(text) as GeminiExtraction;
      if (!parsed.vendor || !parsed.totals || !Array.isArray(parsed.tax_lines)) {
        throw new Error("missing required top-level fields");
      }
      return { extraction: parsed, inputTokens, outputTokens };
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      if (attempt === 1) throw new Error(`Gemini-Antwort ungültig nach 2 Versuchen: ${lastError}`);
    }
  }
  throw new Error("Gemini retry loop exhausted");
}
