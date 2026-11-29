import { db } from "@/lib/db";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { enqueue } from "@/lib/jobs";
import { automationRunnable } from "@/lib/automation/config";

// Manual trigger: same job the scheduler enqueues (the worker serializes runs per client).
export const POST = croute(["admin", "bookkeeper"], async (c) => {
  if (!automationRunnable()) throw new HttpError(409, "Mock-Modus: die Rechnungs-Automatisierung läuft nur gegen die echte Lexware-API");
  const conn = await db.integrationConnection.findUnique({ where: { clientId: c.client.id } });
  if (!conn || conn.sourceSystem !== "lexoffice" || conn.status === "not_connected") throw new HttpError(409, "Lexware ist nicht verbunden");
  const active = await db.job.count({ where: { clientId: c.client.id, type: "invoice_automation", status: { in: ["queued", "running"] } } });
  if (active) throw new HttpError(429, "Bitte kurz warten – Synchronisierung läuft bereits");
  const job = await enqueue("invoice_automation", c.client.id, { trigger: "manual" }, { priority: 2 });
  c.audit({ action: "automation.triggered", targetRef: `client/${c.client.id}`, after: { jobId: job.id } });
  return { jobId: job.id, status: "queued" };
});
