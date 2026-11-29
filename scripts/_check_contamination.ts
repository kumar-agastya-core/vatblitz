// Run this yourself on your Mac (this sandbox can't reach your local Postgres
// or run the darwin-built Prisma engine): npx tsx --env-file=.env scripts/_check_contamination.ts
import { db } from "../src/lib/db";
async function main() {
  const accounts = await db.bankAccount.findMany({
    orderBy: { lastSyncedAt: "desc" },
    take: 10,
    include: { client: { select: { name: true } } },
  });
  for (const a of accounts) {
    const txCount = await db.bankTransaction.count({ where: { bankAccountId: a.id } });
    console.log(JSON.stringify({
      bankAccountId: a.id,
      client: a.client.name,
      externalAccountId: a.externalAccountId,
      ibanMasked: a.ibanMasked,
      provider: a.provider,
      lastSyncedAt: a.lastSyncedAt,
      transactionCount: txCount,
    }));
  }
  await db.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
