// Lieferando (yd.yourdelivery GmbH) weekly settlement PDF -> NormalizedBatch, via the shared AI-extraction call
// (delivery-ai-extract.ts). File-upload only, never polled — fetchBatches is a required no-op so the plugin stays
// registry-compatible with the existing plugin_poll job without any special-casing there.
import { IncomePlugin, NormalizedBatch } from "./contract";
import { extractDeliveryPdf } from "./delivery-ai-extract";

export async function parseLieferandoReport(pdf: Buffer, apiKey: string): Promise<NormalizedBatch[]> {
  return extractDeliveryPdf(
    "Lieferando (yd.yourdelivery GmbH) restaurant settlement document - either a single weekly invoice (titled like \"TAKEAWAY EXPORT - WK NN.pdf\") or a monthly collective voucher (\"Sammelbeleg\") that bundles several weekly invoices, each with its own invoice number, into one PDF",
    "lieferando",
    [pdf],
    apiKey,
  );
}

export const lieferandoPlugin: IncomePlugin = {
  slug: "lieferando-finances", label: "Lieferando",
  async fetchBatches() { return []; }, // upload-driven; see src/app/.../lieferando upload route
};
