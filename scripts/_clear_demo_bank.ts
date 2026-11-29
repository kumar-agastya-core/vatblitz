// Run on your Mac: npx tsx --env-file=.env scripts/_clear_demo_bank.ts
// Deletes the demo/mock bank account found earlier (provider "MockBank",
// Flavero UG, id ae047292-d024-43cd-a419-0f6f3e7eefb2) and its transactions,
// so a real Lexware sync starts from a clean slate. Targeted by exact id
// rather than "delete everything with provider MockBank" -- safer, and we
// already confirmed via the earlier check that this is the only bank account
// row in the whole table.
import { db } from "../src/lib/db";

const BANK_ACCOUNT_ID = "ae047292-d024-43cd-a419-0f6f3e7eefb2";

async function main() {
  const acc = await db.bankAccount.findUnique({ where: { id: BANK_ACCOUNT_ID } });
  if (!acc) { console.log("Not found -- already cleared, or the id changed. Nothing to do."); return; }
  if (acc.provider !== "MockBank") {
    console.log(`Refusing: this account's provider is "${acc.provider}", not "MockBank" -- looks like real data, not demo data. Stopping without deleting anything.`);
    return;
  }
  const txDeleted = await db.bankTransaction.deleteMany({ where: { bankAccountId: BANK_ACCOUNT_ID } });
  await db.bankAccount.delete({ where: { id: BANK_ACCOUNT_ID } });
  console.log(`Deleted bank account ${BANK_ACCOUNT_ID} (provider MockBank) and ${txDeleted.count} transactions.`);
  await db.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
