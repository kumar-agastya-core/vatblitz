import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { REPORTABLE } from "@/lib/sync/mapping";

export const GET = croute(ALL, async (c) => {
  const v = await db.voucherMirror.findFirst({ where: { id: c.params.voucherId, clientId: c.client.id, voucherStatus: { in: [...REPORTABLE] } }, include: { payment: true } });
  if (!v) throw new HttpError(404, "Beleg nicht gefunden");
  const a = v.accountNumber ? await db.accountTemplate.findFirst({ where: { firmId: c.s.firmId, skrVersion: c.client.skrVersion, accountNumber: v.accountNumber } }) : null;
  const mapping = v.pluginMappingId ? await db.pluginTransactionMapping.findUnique({ where: { id: v.pluginMappingId }, include: { clientPlugin: { include: { plugin: true } } } }) : null;
  return { ...v, accountName: a?.accountNameDe ?? null, behavioralTag: v.behavioralTagOverride ?? a?.behavioralTag ?? null, templateTag: a?.behavioralTag ?? null, lexwareUrl: `https://app.lexware.de/vouchers/${v.lexwareVoucherId}`, pluginMapping: mapping ? { status: mapping.status, plugin: mapping.clientPlugin.plugin.name, pluginTransactionId: mapping.pluginTransactionId } : null };
});
