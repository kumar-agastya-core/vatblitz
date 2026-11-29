// Per-client Anthropic API keys: every Claude-API call this app makes (delivery-plugin PDF parsing, the
// vendor-invoice document extractor, and the automation subsystem's generated .env) uses the CLIENT's own key,
// never a single firm-level one, so usage/cost can be attributed and pulled back per client from Anthropic's own
// Usage & Cost Analytics API. There is deliberately no fallback to a firm-level key: a client with no key configured
// gets a clear blocking error rather than usage silently landing on someone else's key.
import { db } from "./db";
import { getSecret, putSecret } from "./vault";

export class ClientAiKeyMissingError extends Error {}

/** Resolves this client's own Anthropic API key (secret value) from the vault. Throws ClientAiKeyMissingError,
 *  never falls back to a shared key, if the client hasn't had one configured yet. */
export async function getClientAnthropicKey(clientId: string): Promise<string> {
  const client = await db.client.findUniqueOrThrow({ where: { id: clientId }, select: { anthropicKeyRef: true, name: true } });
  if (!client.anthropicKeyRef) throw new ClientAiKeyMissingError(`Für „${client.name}“ ist noch kein eigener Claude-API-Key hinterlegt (Integrationen → Claude API).`);
  const { apiKey } = await getSecret(client.anthropicKeyRef);
  if (!apiKey) throw new ClientAiKeyMissingError(`Der hinterlegte Claude-API-Key für „${client.name}“ ist ungültig – bitte erneut hinterlegen.`);
  return apiKey;
}

/** GET /v1/models is free (no token cost) and fails fast on a bad key - same "test before save" shape as the
 *  Lexware connection flow (lexware/test route). */
export async function testAnthropicKey(apiKey: string): Promise<{ ok: true }> {
  const res = await fetch("https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" } });
  if (!res.ok) {
    if (res.status === 401) throw new Error("Claude-API-Key ist ungültig oder abgelaufen");
    throw new Error(`Claude ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return { ok: true };
}

/** Stores (or replaces) a client's own key + its Console "apikey_..." id. The id is not secret (it identifies the
 *  key for usage/cost reporting, it can't be used to call the API), so it's a plain Client column, not vaulted. */
export async function setClientAnthropicKey(clientId: string, firmId: string, apiKey: string, keyId: string): Promise<void> {
  const ref = await putSecret(firmId, { apiKey });
  await db.client.update({ where: { id: clientId }, data: { anthropicKeyRef: ref, anthropicKeyId: keyId } });
}

export async function clearClientAnthropicKey(clientId: string): Promise<void> {
  await db.client.update({ where: { id: clientId }, data: { anthropicKeyRef: null, anthropicKeyId: null } });
}
