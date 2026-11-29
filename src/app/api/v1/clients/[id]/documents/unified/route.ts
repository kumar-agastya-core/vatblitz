// A single, findable list across every document the firm has for this client: vendor invoices processed through
// Lexware (StagedDocument) and the source PDFs attached to delivery-plugin settlements (PluginSettlementAttachment,
// e.g. Lieferando/Wolt/Uber Eats settlement reports). The existing per-pipeline pages (Belege & Rechnungen's review
// queue, each plugin's own settlements table) are unchanged and remain where those documents get reviewed or
// corrected - this endpoint only answers "where is that one invoice/voucher from last month" across all of them
// at once. Grouping (month desc, then source) and sorting is left to the frontend, which already has everything
// it needs in flat form; this keeps the endpoint a plain list that's easy to extend with a new document source later.
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";

export const GET = croute(ALL, async (c) => {
  const [invoices, attachments] = await Promise.all([
    db.stagedDocument.findMany({ where: { clientId: c.client.id }, orderBy: { createdAt: "desc" } }),
    db.pluginSettlementAttachment.findMany({
      where: { batch: { clientId: c.client.id } },
      include: { batch: { include: { clientPlugin: { include: { plugin: true } } } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const items = [
    ...invoices.map((d) => ({
      id: d.id,
      kind: "vendor_invoice" as const,
      fileName: d.fileName,
      date: (d.extractedDate ?? d.createdAt).toISOString(),
      source: d.extractedVendorName ?? "–",
      amount: d.extractedAmount != null ? Number(d.extractedAmount) : null,
      status: d.reviewStatus,
      viewHref: `/api/v1/clients/${c.client.id}/documents/${d.id}/pdf`,
    })),
    ...attachments.map((a) => ({
      id: a.id,
      kind: "settlement_attachment" as const,
      fileName: a.fileName,
      date: (a.batch.periodStart ?? a.createdAt).toISOString(),
      source: a.batch.clientPlugin.plugin.name.replace(/\s*\(Transactions\)\s*$/, ""),
      amount: Number(a.batch.totalNetAmount),
      status: a.batch.status,
      viewHref: `/api/v1/clients/${c.client.id}/plugins/${a.batch.clientPluginId}/settlement-batches/${a.batchId}/attachments/${a.id}`,
    })),
  ];

  return { items };
});
