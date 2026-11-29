import { db } from "@/lib/db";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { enqueue } from "@/lib/jobs";

// Manual re-sync = safety-net poll. updatedDateFrom is taken from the stored watermark, so it can never regress.
export const POST = croute(["admin", "bookkeeper"], async (c) => {
  const conn = await db.integrationConnection.findUnique({ where: { clientId: c.client.id } });
  if (!conn || conn.sourceSystem !== "lexoffice" || conn.status === "not_connected") throw new HttpError(409, "Lexware ist nicht verbunden");
  if (conn.status === "needs_reauth") throw new HttpError(409, "Neuer API-Schlüssel erforderlich");
  const recent = await db.job.findFirst({ where: { clientId: c.client.id, type: "safety_poll", createdAt: { gt: new Date(Date.now() - 15_000) } } }); // keeps the 2 req/s ceiling safe
  if (recent) throw new HttpError(429, "Bitte kurz warten – Synchronisierung läuft bereits");
  const job = await enqueue("safety_poll", c.client.id, {}, { priority: 2 });
  c.audit({ action: "integration.sync", targetRef: `client/${c.client.id}`, after: { jobId: job.id } });
  return { jobId: job.id, status: "queued" };
});
