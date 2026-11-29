// Shared AI-based extraction for restaurant delivery-marketplace settlement PDFs (Lieferando, Wolt, Uber Eats).
// Per the firm's explicit instruction, the PDF is sent straight to Claude via the Anthropic Messages API (same
// call shape as automation/extract.ts's vendor-profile reader - same model default, same "slice between first {
// and last }" JSON parse) rather than a hand-written layout parser: these reports' exact layout isn't stable
// enough across platforms/years to justify maintaining bespoke regex per platform. The API key is the CLIENT's own
// (see client-ai-key.ts) - callers resolve it via getClientAnthropicKey before calling extractDeliveryPdf; this
// module never reads a firm-level env var itself, so usage is always attributable to the right client.
//
// What stays deterministic, and is never left to the model:
//  1. WHICH of the 7 closed RevenueCategory buckets a line belongs to. The model only ever names one of the fixed
//     DeliveryLineType codes below (never a category directly); DELIVERY_LINE_CATEGORY (delivery-income.ts) maps
//     that to a category in code, and an unknown/invalid code the model invents is forced to "misc_adjustment"
//     rather than trusted.
//  2. The arithmetic: ingestBatches's existing mismatch/integrity check (plugin-push.ts) runs on every batch this
//     produces exactly as it does for every other plugin (sum(lines) vs totalNetAmount, tolerance 0.01) - a
//     misread PDF surfaces as a `mismatch` batch + Exception for a human to check, never a silent wrong push.
//  3. SPLITTING: a single uploaded PDF may be a "collective"/summary document that bundles several distinct
//     settlement periods (e.g. a monthly cover page followed by 4 separate weekly invoices, each with its own
//     invoice number, each with its own full line-item breakdown and its own payout). Lieferando's "Sammelbeleg"
//     export is exactly this shape. The model is instructed to return ONE settlement object per distinct
//     invoice/period it finds - never merge several periods into one combined total - and to ignore any
//     cross-period summary/cover-page totals entirely (those are not a settlement of their own). Each returned
//     settlement still goes through the full per-batch validation and sum-vs-payout check independently, so a
//     model that fails to split correctly surfaces as a mismatch on the wrongly-combined entry rather than a
//     silent bad merge.
import { DeliveryLineType, DELIVERY_LINE_CATEGORY, toNormalizedLine } from "./delivery-income";
import { NormalizedBatch, round2 } from "./contract";

const MODEL = () => process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
const LINE_TYPES = Object.keys(DELIVERY_LINE_CATEGORY) as DeliveryLineType[];

/** Thrown when the model's response can't be used at all (not valid JSON / missing required fields) - the upload
 *  is rejected outright rather than silently ingested; a sum/payout MISMATCH is a different, softer case already
 *  handled downstream by ingestBatches (see header comment), so this is only for "unusable", not "looks wrong". */
export class DeliveryExtractParseError extends Error {}

const SCHEMA_PROMPT = (platformLabel: string, fileCount: number) => `You read ${fileCount === 1 ? "ONE" : `${fileCount}`} ${platformLabel} restaurant-delivery settlement document${fileCount === 1 ? "" : "s, all from the SAME settlement period - cross-reference them against each other rather than reading just one"}.

IMPORTANT - this document may bundle MULTIPLE distinct settlement periods into one PDF (for example a monthly "collective"/summary cover page followed by several separate weekly invoices, each with its own invoice number, each fully self-contained with its own line items and its own payout to the bank account). You must:
- Identify every distinct invoice/settlement period in the document by its own invoice number (Rechnungsnummer or equivalent) and its own date range.
- Return ONE separate settlement object per distinct period - NEVER merge two or more periods' figures into a single combined settlement, even if the document itself also prints a combined summary table.
- COMPLETELY IGNORE any page or table that only summarizes/totals across multiple periods (e.g. a cover page listing several invoice numbers with a combined "Gesamt" total) - that is not a settlement of its own and must never become one of your output objects. Only the individual, single-period invoice sections (each with its own invoice number, its own detailed order listing, and its own tips section) become settlement objects.
- If the document genuinely covers only one single period (the normal case), return exactly one settlement object.
${fileCount > 1 ? `- These ${fileCount} files were uploaded together as one settlement period's set of documents (e.g. invoice + payout report + sales report) - combine data from all of them into settlement object(s) for that one period; do not treat the different FILE TYPES as different periods. Only split into multiple settlement objects if the files themselves clearly describe genuinely different date ranges.` : ""}

Return ONLY a JSON object, no prose, no markdown fences:

{
  "settlements": [
    {
      "external_id": "the invoice/report/payout reference number printed for THIS period",
      "period_start": "YYYY-MM-DD, the first day of this settlement period",
      "period_end": "YYYY-MM-DD, or null if the document states only one date for this period",
      "deposit_date": "YYYY-MM-DD, this period's invoice/document date, or null",
      "currency": "ISO 4217, e.g. EUR",
      "total_net_amount": <number>,
      "lines": [
        { "type": "<one of the fixed codes below>", "amount": <number>, "description": "short text from the document", "vat_rate": <number or null> }
      ]
    }
  ]
}

"total_net_amount" is the final net amount paid out / transferred to the restaurant's bank account for THAT period, as printed (positive number).

Rules for each entry in a settlement's "lines":
- "amount" is signed the way it affects the restaurant's cash position: revenue/credits are positive, every fee/commission/deduction is negative - even if the document itself prints that fee without a leading minus sign.
- "amount" must be VAT-inclusive (gross, the real cash-flow figure), never a net-of-VAT figure - compute the gross amount yourself when the document states a line net-of-VAT with VAT broken out separately or combined into one VAT line elsewhere. Set "vat_rate" (percent, e.g. 19) when you can determine the rate that applies to that line, else null.
- "type" must be EXACTLY one of these fixed codes - never invent a new one. If nothing fits, use "misc_adjustment":
${LINE_TYPES.map((t) => `  - ${t}`).join("\n")}
- Include every line that contributes to the arithmetic between the gross order value and the final payout: the sum of every line's "amount" must equal that settlement's "total_net_amount" to the cent. Do not omit a line just because it looks small.
- Never fabricate a figure. If something is illegible or absent, omit that line rather than guessing.`;

interface RawLine { type?: unknown; amount?: unknown; description?: unknown; vat_rate?: unknown }
interface RawSettlement { external_id?: unknown; period_start?: unknown; period_end?: unknown; deposit_date?: unknown; currency?: unknown; total_net_amount?: unknown; lines?: RawLine[] }
interface RawResponse { settlements?: RawSettlement[] }

function toBatch(j: RawSettlement): NormalizedBatch {
  if (typeof j.external_id !== "string" || !j.external_id || typeof j.period_start !== "string" || typeof j.total_net_amount !== "number" || !Array.isArray(j.lines) || j.lines.length === 0) {
    throw new DeliveryExtractParseError(`Modellantwort unvollständig (external_id/period_start/total_net_amount/lines fehlt): ${JSON.stringify(j).slice(0, 300)}`);
  }
  const currency = typeof j.currency === "string" && j.currency ? j.currency : "EUR";
  const lines = j.lines.map((l) => {
    const typeRaw = typeof l.type === "string" ? l.type : "";
    const type: DeliveryLineType = (LINE_TYPES as string[]).includes(typeRaw) ? (typeRaw as DeliveryLineType) : "misc_adjustment"; // model named an unknown code -> deterministic fallback, never trusted blindly
    const amount = typeof l.amount === "number" ? l.amount : Number(l.amount ?? NaN);
    if (Number.isNaN(amount)) throw new DeliveryExtractParseError(`Zeile ohne gültigen Betrag: ${JSON.stringify(l)}`);
    return toNormalizedLine(
      { type, amount, description: typeof l.description === "string" && l.description ? l.description : typeRaw || type, vatRate: typeof l.vat_rate === "number" ? l.vat_rate : undefined },
      currency,
    );
  });
  return {
    externalSettlementId: String(j.external_id),
    periodStart: j.period_start,
    periodEnd: typeof j.period_end === "string" && j.period_end ? j.period_end : null,
    depositDate: typeof j.deposit_date === "string" && j.deposit_date ? j.deposit_date : null,
    totalNetAmount: round2(Number(j.total_net_amount)),
    currency,
    lines,
  };
}

/** Calls Claude on one or more PDF buffers from the SAME settlement-document upload (Wolt splits its report across
 *  up to 3 separate files; Lieferando/Uber Eats pass a single-element array) and returns one NormalizedBatch PER
 *  DISTINCT SETTLEMENT PERIOD found in those files, ready for ingestBatches - a single PDF that bundles several
 *  weekly invoices (see header comment) yields several batches, never one merged batch. `invoiceHint` becomes the
 *  plugin-slug-ish prefix of each externalSettlementId (e.g. "lieferando"), `platformLabel` is the human name used
 *  in the model prompt (e.g. "Lieferando (yd.yourdelivery GmbH)"), `apiKey` is the client's own key (from
 *  getClientAnthropicKey - the caller resolves it, so a missing key fails before any file is even read). */
export async function extractDeliveryPdf(platformLabel: string, invoiceHint: string, pdfs: Buffer[], apiKey: string): Promise<NormalizedBatch[]> {
  if (pdfs.length === 0) throw new DeliveryExtractParseError("Keine Datei zum Auslesen übergeben.");

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: MODEL(),
      max_tokens: 8000,
      messages: [{
        role: "user",
        content: [
          ...pdfs.map((pdf) => ({ type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: pdf.toString("base64") } })),
          { type: "text", text: SCHEMA_PROMPT(platformLabel, pdfs.length) },
        ],
      }],
    }),
  });
  if (!res.ok) throw new Error(`Claude ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const text: string = (await res.json()).content?.find((b: { type: string }) => b.type === "text")?.text ?? "";

  let j: RawResponse;
  try { j = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); }
  catch { throw new DeliveryExtractParseError(`Modellantwort ist kein gültiges JSON: ${text.slice(0, 300)}`); }

  if (!Array.isArray(j.settlements) || j.settlements.length === 0) {
    throw new DeliveryExtractParseError(`Modellantwort enthält keine Abrechnungszeiträume: ${text.slice(0, 300)}`);
  }

  return j.settlements.map((s) => {
    const b = toBatch(s);
    return { ...b, externalSettlementId: `${invoiceHint}:${b.externalSettlementId}` };
  });
}
