import { createSign, createVerify, generateKeyPairSync } from "crypto";

// Live: Lexware's published public key (PEM) from env. Mock: a per-process keypair so the mock can sign real RSA-SHA512 signatures.
const g = globalThis as unknown as { __lxKeys?: { publicKey: string; privateKey: string } };
function mockKeys() {
  return (g.__lxKeys ??= (() => { const k = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } }); return { publicKey: k.publicKey, privateKey: k.privateKey }; })());
}
export const lexwareMode = () => (process.env.LEXWARE_MODE === "live" ? "live" : "mock");
const publicKey = () => (lexwareMode() === "live" ? process.env.LEXWARE_WEBHOOK_PUBLIC_KEY ?? "" : mockKeys().publicKey);

/** Verify X-Lxo-Signature (RSA-SHA512, base64) over the raw request body. */
export function verifyLexwareSignature(rawBody: string, signature: string | null): boolean {
  if (!signature) return false;
  try { const v = createVerify("RSA-SHA512"); v.update(rawBody); return v.verify(publicKey(), Buffer.from(signature, "base64")); } catch { return false; }
}
export function mockSign(rawBody: string): string { const s = createSign("RSA-SHA512"); s.update(rawBody); return s.sign(mockKeys().privateKey, "base64"); }
