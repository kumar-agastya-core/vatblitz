// Dedicated throwaway client for self-tests, so they never touch demo clients (Nordlicht etc.). Archived => hidden from normal lists.
import type { PrismaClient } from "@prisma/client";

export const SELFTEST_NAME = "Selftest GmbH (do not use)";

export async function selftestClient(db: PrismaClient) {
  const existing = await db.client.findFirst({ where: { name: SELFTEST_NAME } });
  if (existing) { await db.integrationConnection.updateMany({ where: { clientId: existing.id }, data: { status: "connected", consecutive401: 0 } }); return existing; }
  const tpl = await db.client.findFirstOrThrow({ where: { integration: { sourceSystem: "lexoffice", status: { not: "not_connected" } } }, include: { integration: true } });
  const { id: _i, clientId: _c, ...conn } = tpl.integration!;
  const c = await db.client.create({ data: { firmId: tpl.firmId, name: SELFTEST_NAME, legalForm: tpl.legalForm, accountingMethod: tpl.accountingMethod, skrVersion: tpl.skrVersion, industryTag: tpl.industryTag, status: "inactive", archived: true } });
  await db.integrationConnection.create({ data: { ...conn, status: "connected", consecutive401: 0, clientId: c.id, syncLog: [] } });
  return c;
}
