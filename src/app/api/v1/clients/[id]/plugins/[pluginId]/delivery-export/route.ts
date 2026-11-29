// CSV export (the firm's own bank-CSV format) for one delivery plugin's settlement batches — see delivery-csv.ts
// for the exact header/format. Exports every batch that isn't already matched to a real bank deposit by default
// (?all=1 includes everything), since an already-reconciled batch has no outstanding transfer to book.
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { generateDeliveryCsv } from "@/lib/delivery-csv";

const DELIVERY_SLUGS = new Set(["lieferando-finances", "wolt-finances", "ubereats-finances"]);

export const GET = croute(ALL, async (c) => {
  const cp = await db.clientPlugin.findFirst({ where: { id: c.params.pluginId, clientId: c.client.id }, include: { plugin: true } });
  if (!cp) throw new HttpError(404, "Plugin nicht gefunden");
  if (!DELIVERY_SLUGS.has(cp.plugin.slug)) throw new HttpError(400, "CSV-Export ist nur für die Liefer-Plattform-Plugins verfügbar");
  const all = c.req.nextUrl.searchParams.get("all") === "1";
  // Optional period filter (same bucket the UI's monthly/quarterly/yearly filter is currently set to) - exporting
  // with a filter active must export only what that filter shows, never the whole history behind it.
  const from = c.req.nextUrl.searchParams.get("from");
  const to = c.req.nextUrl.searchParams.get("to");
  const periodFilter: { gte?: Date; lte?: Date } = {};
  if (from) periodFilter.gte = new Date(from);
  if (to) periodFilter.lte = new Date(to);
  const batches = await db.pluginSettlementBatch.findMany({
    where: { clientPluginId: cp.id, ...(all ? {} : { bankTransactionId: null }), ...(from || to ? { periodStart: periodFilter } : {}) },
    orderBy: { periodStart: "asc" },
  });
  const csv = generateDeliveryCsv(cp.plugin.name, batches.map((b) => ({ depositDate: b.depositDate, periodStart: b.periodStart, periodEnd: b.periodEnd, totalNetAmount: Number(b.totalNetAmount), externalSettlementId: b.externalSettlementId })));
  // croute always JSON-wraps its return value (see api.ts's route()), so the CSV text travels as a JSON string
  // field rather than a raw text/csv response; the frontend turns it into a download via a Blob (see delivery-app.tsx).
  return { csv, filename: `${cp.plugin.slug}-export.csv`, rowCount: batches.length };
});
