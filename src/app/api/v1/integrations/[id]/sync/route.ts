import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { assertClientAccess, HttpError } from "@/lib/permissions";
import { adapterFor } from "@/lib/lexware-legacy";
import { getSecret } from "@/lib/vault";
import { enqueue } from "@/lib/jobs";
export const POST = route(["admin", "bookkeeper"], async (c) => {
  const conn = await db.integrationConnection.findFirst({ where: { id: c.params.id, client: { firmId: c.s.firmId } } });
  if (!conn) throw new HttpError(404, "Verbindung nicht gefunden");
  await assertClientAccess(c.s, conn.clientId, { write: true });
  if (conn.sourceSystem === "lexoffice") { const job = await enqueue("safety_poll", conn.clientId, {}, { priority: 2 }); c.audit({ action: "integration.sync", targetRef: `integration/${conn.id}`, clientId: conn.clientId, after: { jobId: job.id } }); return { jobId: job.id, status: "queued" }; }
  const a = adapterFor(conn.sourceSystem); const creds = await getSecret(conn.credentialsRef);
  const t = await a.testConnection(creds);
  const log = [{ at: new Date().toISOString(), pulled: 0, pushed: 0, errors: t.ok ? [] : [t.error] }, ...((conn.syncLog as any[]) ?? [])].slice(0, 50);
  if (!t.ok) { await db.integrationConnection.update({ where: { id: conn.id }, data: { status: "error", lastError: t.error, syncLog: log } }); throw new HttpError(422, t.error!); }
  const r = await a.sync(creds); log[0] = { ...log[0], pulled: r.pulled, pushed: r.pushed };
  await db.integrationConnection.update({ where: { id: conn.id }, data: { status: "connected", lastError: null, lastSyncedAt: new Date(), syncLog: log } });
  c.audit({ action: "integration.sync", targetRef: `integration/${conn.id}`, after: r });
  return { jobId: conn.id, status: "done", ...r }; // mock adapter finishes synchronously
});
