import { db } from "../db";

export const REPORTABLE = ["open", "paid", "paidoff", "transferred", "sepadebit"] as const; // blank/unchecked/voided never reach Ledger or Reports

/** categoryId -> SKR account via CategoryMapping. Never guessed: null means "create an Exception". */
export async function resolveAccount(firmId: string, skr: "SKR03" | "SKR04", categoryId: string): Promise<string | null> {
  const m = await db.categoryMapping.findUnique({ where: { firmId_skrVersion_lexwareCategoryId: { firmId, skrVersion: skr, lexwareCategoryId: categoryId } } });
  return m?.accountNumber ?? null;
}

/** Effective behavioral tag: transaction-level override, else the firm-wide AccountTemplate tag. */
export async function tagFor(firmId: string, skr: "SKR03" | "SKR04", accountNumber: string | null, override: string | null) {
  if (override) return override;
  if (!accountNumber) return null;
  const a = await db.accountTemplate.findUnique({ where: { firmId_skrVersion_accountNumber: { firmId, skrVersion: skr, accountNumber } } });
  return a?.behavioralTag ?? null;
}
