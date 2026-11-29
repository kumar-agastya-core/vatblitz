// One-off cleanup: deletes the single wrongly-combined Lieferando settlement batch (period 2026-08-30 to
// 2026-09-26, net €7,582.40) that was created before the AI-extraction prompt was fixed to split a collective
// "Sammelbeleg" PDF into one batch per weekly invoice instead of merging them all into one. Scoped tightly by
// clientId + plugin slug + exact totalNetAmount + exact period, so it cannot touch any other batch (including the
// 4 correct weekly batches you'll get once you re-upload the same PDF after this runs).
import { PrismaClient } from "@prisma/client";

const CLIENT_ID = "22edf155-eafe-45b4-9b0c-8c4fe10a70f0"; // Flavero UG
const TOTAL_NET = 7582.40;
const PERIOD_START = "2026-08-30";
const PERIOD_END = "2026-09-26";

const db = new PrismaClient();
try {
  const cp = await db.clientPlugin.findFirst({ where: { clientId: CLIENT_ID, plugin: { slug: "lieferando-finances" } } });
  if (!cp) { console.log("No Lieferando plugin connection found for this client - nothing to do."); process.exit(0); }

  const batch = await db.pluginSettlementBatch.findFirst({
    where: {
      clientId: CLIENT_ID,
      clientPluginId: cp.id,
      totalNetAmount: TOTAL_NET,
      periodStart: new Date(PERIOD_START),
      periodEnd: new Date(PERIOD_END),
    },
  });
  if (!batch) { console.log("No matching combined batch found (maybe already removed) - nothing to do."); process.exit(0); }

  console.log("Found batch to delete:", { id: batch.id, externalSettlementId: batch.externalSettlementId, periodStart: batch.periodStart, periodEnd: batch.periodEnd, totalNetAmount: batch.totalNetAmount.toString(), status: batch.status });

  const mappingsDeleted = await db.pluginTransactionMapping.deleteMany({ where: { settlementBatchId: batch.id } });
  console.log(`Deleted ${mappingsDeleted.count} PluginTransactionMapping row(s) for this batch.`);

  await db.pluginSettlementBatch.delete({ where: { id: batch.id } }); // cascades PluginSettlementLine automatically
  console.log("Deleted the batch (its line items were cascade-deleted automatically).");
  console.log("Done. You can now re-upload the same PDF - it will be read as 4 separate weekly settlements instead.");
} finally {
  await db.$disconnect();
}
