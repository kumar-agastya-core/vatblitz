// Manually attach a source document to an EXISTING settlement batch - for the batches that predate the
// attachment feature (ingested before this existed, so they have none) or any batch where the user wants to
// back-file a reference document by hand, separate from the automatic attach that happens at upload time
// (delivery-upload/route.ts). Same on-disk convention (.data/uploads/<clientId>/delivery/), same inline-view
// route (../[attachmentId]/route.ts) serves whatever gets attached here too.
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { croute, WRITERS } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";

const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["application/pdf", "image/jpeg", "image/png"]);

export const POST = croute(WRITERS, async (c) => {
  const batch = await db.pluginSettlementBatch.findFirst({ where: { id: c.params.batchId, clientPluginId: c.params.pluginId, clientId: c.client.id } });
  if (!batch) throw new HttpError(404, "Abrechnung nicht gefunden");

  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { file: ["Datei erforderlich"] } });
  if (file.size > MAX_BYTES) throw new HttpError(422, "Datei ist zu groß (max. 20 MB)");
  const mime = file.type && ALLOWED_TYPES.has(file.type) ? file.type : (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : null);
  if (!mime) throw new HttpError(422, "Nur PDF, JPG oder PNG erlaubt");

  const dir = path.join(process.cwd(), ".data", "uploads", c.client.id, "delivery");
  fs.mkdirSync(dir, { recursive: true });
  const ref = path.join(dir, `${randomUUID()}-${file.name.replace(/[^\w.\-]/g, "_")}`);
  fs.writeFileSync(ref, Buffer.from(await file.arrayBuffer()));

  const att = await db.pluginSettlementAttachment.create({ data: { batchId: batch.id, fileRef: ref, fileName: file.name, mimeType: mime } });
  c.audit({ action: "plugin.settlement_attach", targetRef: `client/${c.client.id}`, after: { batchId: batch.id, fileName: file.name } });
  return { id: att.id, fileName: att.fileName };
});
