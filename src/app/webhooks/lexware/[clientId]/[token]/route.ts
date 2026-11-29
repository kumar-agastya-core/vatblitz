import { db } from "@/lib/db";
import { enqueue } from "@/lib/jobs";
import { verifyWebhookToken, markNeedsReauth } from "@/lib/sync/engine";
import { verifyLexwareSignature } from "@/lib/lexware/signature";

// Machine-to-machine receiver. Both checks (routing token + X-Lxo-Signature RSA-SHA512) must pass; otherwise the payload is
// dropped and logged, and we still answer 200 so a caller can never learn which check failed.
export async function POST(req: Request, { params }: { params: Promise<{ clientId: string; token: string }> }) {
  const { clientId, token } = await params; const raw = await req.text();
  const conn = await db.integrationConnection.findUnique({ where: { clientId }, include: { client: true } });
  const tokenOk = !!conn?.webhookSecret && verifyWebhookToken(conn.webhookSecret, clientId, token);
  const sigOk = verifyLexwareSignature(raw, req.headers.get("x-lxo-signature"));
  if (!conn || !tokenOk || !sigOk) {
    console.warn(`[webhook] dropped payload for ${clientId} (token ${tokenOk ? "ok" : "bad"}, signature ${sigOk ? "ok" : "bad"})`);
    if (conn) await db.activityLogEntry.create({ data: { firmId: conn.client.firmId, userId: "system", clientId, action: "webhook.dropped", targetRef: `client/${clientId}`, afterValue: { tokenOk, sigOk } as never } });
    return new Response(null, { status: 200 });
  }
  let evt: { eventType?: string; resourceId?: string };
  try { evt = JSON.parse(raw); } catch { return new Response(null, { status: 200 }); }
  if (!evt.eventType) return new Response(null, { status: 200 });
  if (evt.eventType === "token.revoked") await markNeedsReauth(clientId, "token.revoked"); // handled immediately: the key can't be used for a follow-up GET
  else if (evt.resourceId) await enqueue("webhook_fetch", clientId, { eventType: evt.eventType, resourceId: evt.resourceId }, { priority: 1 }); // payload is only {orgId,eventType,resourceId,eventDate}: always fetch the real resource
  return new Response(null, { status: 200 });
}
