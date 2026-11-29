// Shared file-upload endpoint for the 3 restaurant delivery-marketplace plugins (Lieferando, Wolt, Uber Eats).
// Unlike every other plugin (API polling via plugin_poll), these are upload-driven: fetchBatches is a no-op, and
// this route is the real ingestion path — read the uploaded PDF(s), run the matching platform parser (which calls
// the Anthropic API — see delivery-ai-extract.ts), then hand the resulting NormalizedBatch to the exact same
// ingestBatches used by every polled plugin, so the sum-vs-payout integrity check, mismatch flagging and
// PluginSeenDescription review all apply identically here.
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { croute, WRITERS } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { ingestBatches } from "@/lib/sync/plugin-push";
import { parseLieferandoReport } from "@/lib/plugins/lieferando-finances";
import { parseWoltReport } from "@/lib/plugins/wolt-finances";
import { parseUberEatsReport } from "@/lib/plugins/ubereats-finances";
import { DeliveryExtractParseError } from "@/lib/plugins/delivery-ai-extract";
import { ClientAiKeyMissingError, getClientAnthropicKey } from "@/lib/client-ai-key";
import type { NormalizedBatch } from "@/lib/plugins/contract";

const DELIVERY_SLUGS = new Set(["lieferando-finances", "wolt-finances", "ubereats-finances"]);
const MAX_FILES = 3;
const MAX_BYTES = 20 * 1024 * 1024; // 20 MB per file, generous for a scanned multi-page settlement PDF

export const POST = croute(WRITERS, async (c) => {
  const cp = await db.clientPlugin.findFirst({ where: { id: c.params.pluginId, clientId: c.client.id }, include: { plugin: true } });
  if (!cp) throw new HttpError(404, "Plugin nicht gefunden");
  if (!DELIVERY_SLUGS.has(cp.plugin.slug)) throw new HttpError(400, "Dieses Plugin erwartet keinen Datei-Upload");
  if (cp.status !== "connected") throw new HttpError(409, "Plugin ist nicht verbunden");

  const form = await c.req.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (files.length === 0) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { files: ["Mindestens eine Datei erforderlich"] } });
  if (files.length > MAX_FILES) throw new HttpError(422, `Höchstens ${MAX_FILES} Dateien pro Upload`);
  for (const f of files) {
    if (f.size > MAX_BYTES) throw new HttpError(422, `Datei "${f.name}" ist zu groß (max. 20 MB)`);
    if (f.type && f.type !== "application/pdf" && !f.name.toLowerCase().endsWith(".pdf")) throw new HttpError(422, `Datei "${f.name}" ist kein PDF`);
  }
  const buffers = await Promise.all(files.map(async (f) => Buffer.from(await f.arrayBuffer())));

  let apiKey: string;
  try { apiKey = await getClientAnthropicKey(c.client.id); }
  catch (e: unknown) { if (e instanceof ClientAiKeyMissingError) throw new HttpError(422, e.message); throw e; }

  let batches: NormalizedBatch[];
  try {
    if (cp.plugin.slug === "lieferando-finances") batches = await parseLieferandoReport(buffers[0], apiKey);
    else if (cp.plugin.slug === "ubereats-finances") batches = await parseUberEatsReport(buffers[0], apiKey);
    else batches = await parseWoltReport(buffers, apiKey); // wolt: 1-3 files together
  } catch (e: unknown) {
    if (e instanceof DeliveryExtractParseError) throw new HttpError(422, `PDF konnte nicht gelesen werden: ${e.message}`);
    throw new HttpError(502, `Auslesen über die KI ist fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
  }

  // The model may split one uploaded PDF into several settlement periods (e.g. a monthly collective voucher that
  // bundles 4 weekly invoices) - dedupe each period independently rather than failing the whole upload if only
  // some of them were already ingested before (ingestBatches itself also re-checks this per batch, atomically).
  const existingIds = new Set(
    (await db.pluginSettlementBatch.findMany({ where: { clientPluginId: cp.id, externalSettlementId: { in: batches.map((b) => b.externalSettlementId) } }, select: { externalSettlementId: true } })).map((x) => x.externalSettlementId),
  );
  const toIngest = batches.filter((b) => !existingIds.has(b.externalSettlementId));
  const duplicates = batches.filter((b) => existingIds.has(b.externalSettlementId));

  const { created, mismatched } = toIngest.length ? await ingestBatches(c.client.id, cp.id, cp.plugin.name, toIngest) : { created: 0, mismatched: 0 };

  // Attach the uploaded source file(s) to every batch this upload produced ("how did that number come about" -
  // the user-facing attachment link). One Lieferando collective-voucher PDF can produce several batches; every one
  // of them points at the same saved file, since that one PDF is genuinely the reference document for each of
  // them. Files are saved once per upload, independent of how many batches came out of it.
  if (toIngest.length) {
    const dir = path.join(process.cwd(), ".data", "uploads", c.client.id, "delivery");
    fs.mkdirSync(dir, { recursive: true });
    const saved = files.map((f, i) => {
      const ref = path.join(dir, `${randomUUID()}-${f.name.replace(/[^\w.\-]/g, "_")}`);
      fs.writeFileSync(ref, buffers[i]);
      return { ref, name: f.name };
    });
    const createdBatches = await db.pluginSettlementBatch.findMany({ where: { clientPluginId: cp.id, externalSettlementId: { in: toIngest.map((b) => b.externalSettlementId) } }, select: { id: true } });
    for (const b of createdBatches) {
      await db.pluginSettlementAttachment.createMany({ data: saved.map((s) => ({ batchId: b.id, fileRef: s.ref, fileName: s.name })) });
    }
  }

  c.audit({ action: "plugin.delivery_upload", targetRef: `client/${c.client.id}`, after: { plugin: cp.plugin.slug, files: files.map((f) => f.name), periods: batches.map((b) => b.externalSettlementId), created, mismatched, duplicates: duplicates.length } });
  return {
    created, mismatched, duplicateCount: duplicates.length,
    periods: batches.map((b) => ({ externalSettlementId: b.externalSettlementId, periodStart: b.periodStart, periodEnd: b.periodEnd, totalNetAmount: b.totalNetAmount, duplicate: existingIds.has(b.externalSettlementId) })),
  };
});
