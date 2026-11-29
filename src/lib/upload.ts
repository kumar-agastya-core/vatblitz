// Shared document intake (firm upload and client-portal upload). Lexware's Files endpoint is the only OCR path:
// it creates a blank -> unchecked voucher immediately, which we hold back from reporting until reviewed.
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type { Client } from "@prisma/client";
import { db } from "./db";
import { HttpError } from "./permissions";
import { ctxFor, tracked } from "./sync/engine";
import { resolveAccount, tagFor } from "./sync/mapping";

export const MAX_UPLOAD = 5 * 1024 * 1024; export const UPLOAD_TYPES = ["application/pdf", "image/jpeg", "image/png"];
export async function stageUpload(client: Client, file: File, by: { kind: "firm" | "client"; id: string }) {
  if (!UPLOAD_TYPES.includes(file.type)) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { file: ["Nur PDF, JPG oder PNG erlaubt"] } });
  if (file.size > MAX_UPLOAD) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { file: ["Maximal 5 MB"] } });
  const conn = await db.integrationConnection.findUnique({ where: { clientId: client.id } });
  if (!conn || conn.sourceSystem !== "lexoffice" || conn.status === "not_connected") throw new HttpError(409, "Lexware ist nicht verbunden");
  const ctx = await ctxFor(client.id); const buf = Buffer.from(await file.arrayBuffer());
  const { voucherId } = await tracked(client.id, () => ctx.api.uploadFile(buf, file.name, file.type));
  const v = await tracked(client.id, () => ctx.api.voucher(voucherId));
  const dir = path.join(process.cwd(), ".data", "uploads", client.id); fs.mkdirSync(dir, { recursive: true });
  const ref = path.join(dir, `${randomUUID()}-${file.name.replace(/[^\w.\-]/g, "_")}`); fs.writeFileSync(ref, buf);
  const acct = await resolveAccount(client.firmId, client.skrVersion, v.categoryId);
  const tag = await tagFor(client.firmId, client.skrVersion, acct, null);
  await db.voucherMirror.upsert({ where: { clientId_lexwareVoucherId: { clientId: client.id, lexwareVoucherId: v.id } }, update: {}, create: { clientId: client.id, lexwareVoucherId: v.id, voucherType: v.voucherType, voucherStatus: v.voucherStatus, voucherNumber: v.voucherNumber, voucherDate: new Date(v.voucherDate), contactName: v.contactName, totalAmount: v.totalAmount, openAmount: v.openAmount, lexwareCategoryId: v.categoryId, accountNumber: acct, origin: "manual_upload", lexwareUpdatedAt: new Date(v.updatedDate) } });
  return db.stagedDocument.create({ data: { clientId: client.id, uploadedByUserId: by.id, uploadedBy: by.kind, fileRef: ref, fileName: file.name, lexwareVoucherId: v.id, extractedVendorName: v.contactName, extractedAmount: v.totalAmount, extractedDate: new Date(v.voucherDate), suggestedAccountNumber: acct, suggestedBehavioralTag: tag as any } });
}
