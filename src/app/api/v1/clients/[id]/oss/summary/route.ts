import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { ossReviewSummary } from "@/lib/sync/oss-enrich";

// Classification tally + the actual unresolved lines (so the review page can show both "what's left" as a count
// and the concrete lines to act on, in one call rather than two).
export const GET = croute(ALL, async (c) => {
  const summary = await ossReviewSummary(c.client.id);
  const lines = await db.pluginSettlementLine.findMany({
    where: { batch: { clientId: c.client.id, clientPlugin: { plugin: { slug: "amazon-finances-de" } } } },
    include: { batch: true },
    orderBy: { batch: { periodStart: "desc" } },
    take: 500, // review page paginates client-side; 500 is generous for a single review session
  });
  return {
    ...summary,
    lines: lines.map((l) => ({
      id: l.id, description: l.description, amount: Number(l.amount), revenueCategory: l.revenueCategory,
      periodStart: l.batch.periodStart, periodEnd: l.batch.periodEnd,
      countryOfConsumption: l.countryOfConsumption, warehouseCountry: l.warehouseCountry,
      vatRate: l.vatRate ? Number(l.vatRate) : null, vatAmount: l.vatAmount ? Number(l.vatAmount) : null,
      ossClassification: l.ossClassification, classificationConfidence: l.classificationConfidence, classificationNote: l.classificationNote,
    })),
  };
});
