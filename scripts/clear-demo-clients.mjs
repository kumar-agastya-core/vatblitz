// One-off: wipe every client and everything scoped to a client (plugins, batches, bank data, documents, portal
// data, exceptions, notes, jobs, ...) while keeping the Firm and all Users (so admin@demo.de / demo1234 still logs
// in). Lists every table that has a clientId column — not just the ones with a formal Prisma @relation to Client —
// since several (ExportJob, AutomationRun, PluginTransactionMapping, PluginSettlementBatch, PortalMessage,
// PortalEvent, ClientContext) store clientId as a plain string with no FK constraint, so a plain
// `TRUNCATE "Client" CASCADE` would silently leave those orphaned. Secret is included too, same as prisma/seed.ts's
// own reset does, since every Secret row right now is a demo-session vault entry (Lexware/plugin/bank credentials)
// with nothing else pointing at it once its owning Client/ClientPlugin/IntegrationConnection is gone.
import { PrismaClient } from "@prisma/client";

const TABLES = [
  "Client", "ClientAssignment", "VatProfile", "VatRegistration", "OssReport", "ClientPlugin", "IntegrationConnection",
  "Deadline", "Exception", "PeriodLock", "ActivityLogEntry", "ExportJob", "VoucherMirror", "ContactMirror",
  "PostingCategory", "ContactCreationRequest", "ContactEnrichmentSuggestion", "AutomationRun", "PaymentMirror",
  "PluginTransactionMapping", "PluginSettlementBatch", "StagedDocument", "BankAccount", "BankTransaction", "Loan",
  "ClientNote", "ClientTask", "SyncWatermark", "WebhookSubscription", "Job", "ClientPortalUser", "PortalMessage",
  "PortalEvent", "ClientContext", "Secret",
];

const db = new PrismaClient();
try {
  const list = TABLES.map((t) => `"${t}"`).join(",");
  await db.$executeRawUnsafe(`TRUNCATE ${list} CASCADE`);
  const [{ count: firms }] = await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "Firm"`);
  const [{ count: users }] = await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "User"`);
  const [{ count: clients }] = await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "Client"`);
  console.log(`Done. Firms: ${firms}, Users: ${users}, Clients: ${clients} (should be 0).`);
} finally {
  await db.$disconnect();
}
