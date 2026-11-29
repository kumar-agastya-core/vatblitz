// Wolt Enterprise GmbH weekly settlement -> NormalizedBatch, via the shared AI-extraction call (delivery-ai-extract.ts).
// Unlike Lieferando/Uber Eats, Wolt spreads one settlement period across up to 3 separate PDFs (a VAT invoice for
// the commission, a payout/transaction report, and a sales report) - none of the three alone states every figure
// the other two do, so all files the user has for a period must be uploaded and read together in one call; the
// upload UI should accept 1-3 files per submission (whichever Wolt documents are on hand for that period) rather
// than forcing exactly one.
import { IncomePlugin, NormalizedBatch } from "./contract";
import { extractDeliveryPdf } from "./delivery-ai-extract";

export async function parseWoltReport(pdfs: Buffer[], apiKey: string): Promise<NormalizedBatch[]> {
  return extractDeliveryPdf(
    "Wolt Enterprise GmbH weekly restaurant settlement documents for ONE settlement period (any combination of: VAT invoice for Wolt's commission, payout/transaction report, sales report)",
    "wolt",
    pdfs,
    apiKey,
  );
}

export const woltPlugin: IncomePlugin = {
  slug: "wolt-finances", label: "Wolt",
  async fetchBatches() { return []; },
};
