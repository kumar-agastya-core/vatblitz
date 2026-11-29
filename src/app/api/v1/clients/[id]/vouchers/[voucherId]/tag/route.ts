import { z } from "zod";
import { db } from "@/lib/db";
import { croute, WRITERS } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";

// Override lives only in our own overlay column; never pushed to Lexware (no custom field exists there).
const body = z.object({ behavioralTag: z.enum(["fixed", "variable", "semi_variable", "one_off", "owner_related", "vat_passthrough"]).nullable() });
export const PATCH = croute(WRITERS, async (c) => {
  const { behavioralTag } = body.parse(await c.req.json()); // an empty string is invalid; clearing the override is an explicit null
  const v = await db.voucherMirror.findFirst({ where: { id: c.params.voucherId, clientId: c.client.id } });
  if (!v) throw new HttpError(404, "Beleg nicht gefunden");
  const after = await db.voucherMirror.update({ where: { id: v.id }, data: { behavioralTagOverride: behavioralTag } });
  c.audit({ action: "voucher.tag_overridden", targetRef: `client/${c.client.id}`, before: { tag: v.behavioralTagOverride, voucher: v.voucherNumber }, after: { tag: behavioralTag, voucher: v.voucherNumber } });
  return after;
});
