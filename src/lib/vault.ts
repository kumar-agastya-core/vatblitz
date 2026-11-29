import { createCipheriv, createDecipheriv, randomBytes, scryptSync, randomUUID } from "crypto";
import { db } from "./db";
const key = () => scryptSync(process.env.JWT_SECRET!, "vb-vault", 32);

/** Credentials are encrypted and stored here only; records keep an opaque ref. */
export async function putSecret(firmId: string, data: Record<string, string>) {
  const iv = randomBytes(12); const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(data), "utf8"), c.final()]);
  const ref = `vault:${randomUUID()}`;
  await db.secret.create({ data: { ref, firmId, ciphertext: Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64") } });
  return ref;
}
export async function getSecret(ref: string): Promise<Record<string, string>> {
  const row = await db.secret.findUnique({ where: { ref } });
  if (!row) throw new Error("secret missing");
  const b = Buffer.from(row.ciphertext, "base64");
  const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8"));
}
