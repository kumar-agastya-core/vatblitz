import { db } from "@/lib/db";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { enqueue } from "@/lib/jobs";

// "Fetch from Lexware" button: triggers scripts/lexware/browser.ts's export
// pipeline (connects to the user's own already-logged-in Chrome -- see that
// file for the one-time setup) against a real Lexware period, then parses
// and upserts the result. Runs as a background job so this request returns
// immediately; GET below reports progress.
const body = (raw: any): { month: string } => {
  if (!raw?.month || !/^\d{4}-\d{2}$/.test(raw.month)) throw new HttpError(400, "month must be YYYY-MM");
  return { month: raw.month };
};

export const POST = croute(["admin", "bookkeeper"], async (c) => {
  const { month } = body(await c.req.json());
  const active = await db.job.findFirst({ where: { clientId: c.client.id, type: "lexware_browser_export", status: { in: ["queued", "running"] } } });
  if (active) throw new HttpError(429, "Ein Lexware-Export läuft bereits für diesen Mandanten");
  const job = await enqueue("lexware_browser_export", c.client.id, { month }, { priority: 2 });
  c.audit({ action: "lexware.export_sync.triggered", targetRef: `client/${c.client.id}`, after: { jobId: job.id, month } });
  return { jobId: job.id, status: "queued" };
});

// Polled by the Fetch button: latest lexware_browser_export job for this client.
export const GET = croute(["admin", "bookkeeper", "reviewer", "read_only"], async (c) => {
  const job = await db.job.findFirst({
    where: { clientId: c.client.id, type: "lexware_browser_export" },
    orderBy: { createdAt: "desc" },
  });
  if (!job) return { status: "none" };
  return { jobId: job.id, status: job.status, lastError: job.lastError, payload: job.payload, updatedAt: job.updatedAt };
});
