// Server-only: AES-256-GCM encryption for Lexware API credentials at rest.

async function getAesKey(): Promise<CryptoKey> {
  const secret = process.env["CREDENTIAL_ENCRYPTION_KEY"];
  if (!secret) throw new Error("CREDENTIAL_ENCRYPTION_KEY ist nicht konfiguriert");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function encryptSecret(plain: string): Promise<string> {
  const key = await getAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plain),
  );
  const payload = new Uint8Array(iv.length + ciphertext.byteLength);
  payload.set(iv);
  payload.set(new Uint8Array(ciphertext), iv.length);
  return toBase64(payload);
}

export async function decryptSecret(payload: string): Promise<string> {
  const raw = fromBase64(payload);
  const iv = raw.slice(0, 12);
  const data = raw.slice(12);
  const key = await getAesKey();
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(plain);
}

export function maskSecret(plain: string): string {
  const tail = plain.slice(-4);
  return `••••••••${tail}`;
}
