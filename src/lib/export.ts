import fs from "fs";
import path from "path";
import { db } from "./db";
import { REPORTABLE } from "./sync/mapping";

/** GoBD-style export: complete, audit-ready JSON bundle of a client's books for a date range. */
export async function generateGobdExport(jobId: string) {
  const job = await db.exportJob.findUniqueOrThrow({ where: { id: jobId } });
  const [client, vouchers, locks, bank, log] = await Promise.all([
    db.client.findUniqueOrThrow({ where: { id: job.clientId }, include: { vatProfiles: true } }),
    db.voucherMirror.findMany({ where: { clientId: job.clientId, voucherStatus: { in: [...REPORTABLE] }, voucherDate: { gte: job.dateFrom, lte: job.dateTo } }, orderBy: { voucherDate: "asc" } }),
    db.periodLock.findMany({ where: { clientId: job.clientId } }),
    db.bankTransaction.findMany({ where: { clientId: job.clientId, bookingDate: { gte: job.dateFrom, lte: job.dateTo } } }),
    db.activityLogEntry.findMany({ where: { clientId: job.clientId, createdAt: { gte: job.dateFrom, lte: new Date(job.dateTo.getTime() + 864e5) } }, orderBy: { createdAt: "asc" } }),
  ]);
  const dir = path.join(process.cwd(), ".data", "exports"); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${job.id}.json`);
  fs.writeFileSync(file, JSON.stringify({ generatedAt: new Date(), client, range: { from: job.dateFrom, to: job.dateTo }, vouchers, periodLocks: locks, bankTransactions: bank, auditTrail: log }, null, 1));
  await db.exportJob.update({ where: { id: job.id }, data: { status: "ready", filePath: file } });
}
