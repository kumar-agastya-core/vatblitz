import fs from "fs";
import path from "path";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { clientDir } from "@/lib/automation/config";
import { enqueue } from "@/lib/jobs";
import { automationRunnable } from "@/lib/automation/config";

// README procedure "Re-running failed invoices": move the PDF from pdf/failed/ back to pdf/inbox/; the next run picks it up.
export const POST = croute(["admin", "bookkeeper"], async (c) => {
  const file = c.params.file;
  if (!automationRunnable()) throw new HttpError(409, "Mock-Modus: die Rechnungs-Automatisierung läuft nur gegen die echte Lexware-API");
  if (!/^[0-9a-f-]{36}\.pdf$/i.test(file)) throw new HttpError(422, "Validierungsfehler"); // voucher-id file names only: no path traversal
  const root = clientDir(c.client.id); const from = path.join(root, "pdf", "failed", file); const to = path.join(root, "pdf", "inbox", file);
  if (!fs.existsSync(from)) throw new HttpError(404, "Dokument nicht gefunden");
  fs.renameSync(from, to);
  const job = await enqueue("invoice_automation", c.client.id, { trigger: "manual" }, { priority: 2 });
  c.audit({ action: "automation.retry", targetRef: `client/${c.client.id}`, after: { file, jobId: job.id } });
  return { moved: true, jobId: job.id };
});
