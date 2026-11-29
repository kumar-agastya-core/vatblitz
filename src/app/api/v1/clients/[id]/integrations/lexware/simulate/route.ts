import { db } from "@/lib/db";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { getSecret } from "@/lib/vault";
import { lexwareMode } from "@/lib/lexware";
import { mockAddVoucher, mockEmitWebhook, mockOrganizationId } from "@/lib/lexware/mock";
import { webhookToken, appUrl } from "@/lib/sync/engine";

// Demo helper (mock mode only): create a voucher in the mock Lexware account and deliver a signed webhook for it.
export const POST = croute(["admin"], async (c) => {
  if (lexwareMode() !== "mock") throw new HttpError(404, "Nur im Mock-Modus verfügbar");
  const conn = await db.integrationConnection.findUnique({ where: { clientId: c.client.id } });
  if (!conn?.webhookSecret) throw new HttpError(409, "Lexware ist nicht verbunden");
  const { apiKey } = await getSecret(conn.credentialsRef); const v = mockAddVoucher(apiKey);
  await mockEmitWebhook(apiKey, `${appUrl()}/webhooks/lexware/${c.client.id}/${webhookToken(conn.webhookSecret, c.client.id)}`, "voucher.created", v.id, mockOrganizationId(apiKey));
  c.audit({ action: "integration.simulated_event", targetRef: `client/${c.client.id}`, after: { voucher: v.voucherNumber } });
  return { voucherId: v.id, voucherNumber: v.voucherNumber };
});
