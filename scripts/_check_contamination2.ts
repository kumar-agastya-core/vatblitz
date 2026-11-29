// Run on your Mac: npx tsx --env-file=.env scripts/_check_contamination2.ts
import { db } from "../src/lib/db";
async function main() {
  console.log("--- recent lexware_browser_export jobs ---");
  const jobs = await db.job.findMany({ where: { type: "lexware_browser_export" }, orderBy: { createdAt: "desc" }, take: 10 });
  for (const j of jobs) console.log(JSON.stringify({ id: j.id, clientId: j.clientId, status: j.status, lastError: j.lastError, payload: j.payload, createdAt: j.createdAt, updatedAt: j.updatedAt }));

  console.log("--- recent activity log entries mentioning lexware ---");
  const logs = await db.activityLogEntry.findMany({ where: { action: { contains: "lexware", mode: "insensitive" } }, orderBy: { createdAt: "desc" }, take: 10 });
  for (const l of logs) console.log(JSON.stringify({ action: l.action, targetRef: l.targetRef, after: l.afterValue, createdAt: l.createdAt }));

  console.log("--- all ContactMirror rows (across all clients) ---");
  const contacts = await db.contactMirror.findMany({ take: 10, orderBy: { syncedAt: "desc" }, include: { client: { select: { name: true } } } });
  for (const c of contacts) console.log(JSON.stringify({ client: c.client.name, displayName: c.displayName, lexwareContactId: c.lexwareContactId, syncedAt: c.syncedAt }));

  await db.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
