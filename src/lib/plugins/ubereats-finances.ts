// Uber Eats Germany GmbH weekly "Bestell- und Zahlungsübersicht" settlement PDF -> NormalizedBatch, via the shared
// AI-extraction call (delivery-ai-extract.ts). File-upload only, never polled.
import { IncomePlugin, NormalizedBatch } from "./contract";
import { extractDeliveryPdf } from "./delivery-ai-extract";

export async function parseUberEatsReport(pdf: Buffer, apiKey: string): Promise<NormalizedBatch[]> {
  return extractDeliveryPdf(
    "Uber Eats Germany GmbH settlement PDF - either a single weekly \"Bestell- und Zahlungsübersicht\" (weekly payout statement) or a collective document bundling several such weekly statements into one PDF",
    "ubereats",
    [pdf],
    apiKey,
  );
}

export const uberEatsPlugin: IncomePlugin = {
  slug: "ubereats-finances", label: "Uber Eats",
  async fetchBatches() { return []; },
};
