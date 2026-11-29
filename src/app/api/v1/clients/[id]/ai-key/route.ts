// Per-client Claude API key: test-before-save, same shape as the Lexware connection (integrations/lexware/route.ts)
// and its /test sibling. GET never exposes the stored key itself (only whether one is set + its public key id).
import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { clearClientAnthropicKey, setClientAnthropicKey, testAnthropicKey } from "@/lib/client-ai-key";

const KEY_ID_RE = /^apikey_[A-Za-z0-9]+$/;

export const GET = croute(ALL, async (c) => {
  const client = await db.client.findUniqueOrThrow({ where: { id: c.client.id }, select: { anthropicKeyRef: true, anthropicKeyId: true } });
  return { configured: !!client.anthropicKeyRef, keyId: client.anthropicKeyId };
});

// Validates against the real Anthropic API (GET /v1/models, no token cost) before storing anything.
export const PUT = croute(["admin"], async (c) => {
  const b = z.object({ apiKey: z.string().trim().min(1, "Pflichtfeld"), keyId: z.string().trim().regex(KEY_ID_RE, 'Muss mit "apikey_" beginnen – zu finden in der Anthropic Console unter der API-Keys-Liste') }).parse(await c.req.json());
  try { await testAnthropicKey(b.apiKey); } catch (e: unknown) { throw new HttpError(422, e instanceof Error ? e.message : "Verbindung fehlgeschlagen"); }
  await setClientAnthropicKey(c.client.id, c.s.firmId, b.apiKey, b.keyId);
  c.audit({ action: "client.anthropic_key_set", targetRef: `client/${c.client.id}`, after: { keyId: b.keyId } });
  return { configured: true, keyId: b.keyId };
});

export const DELETE = croute(["admin"], async (c) => {
  await clearClientAnthropicKey(c.client.id);
  c.audit({ action: "client.anthropic_key_cleared", targetRef: `client/${c.client.id}` });
  return { configured: false, keyId: null };
});
