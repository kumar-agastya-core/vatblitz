import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { HttpError } from "@/lib/permissions";
export const POST = route(["admin"], async (c) => {
  const b = z.object({ skrVersion: z.enum(["SKR03", "SKR04"]), acknowledgedClientCount: z.number() }).parse(await c.req.json());
  const n = await db.client.count({ where: { firmId: c.s.firmId, archived: false, skrVersion: b.skrVersion } });
  if (n !== b.acknowledgedClientCount) throw new HttpError(409, "Betroffene Mandanten haben sich geändert – bitte erneut bestätigen", { affectedClients: n });
  c.audit({ action: "account_template.published", targetRef: `skr/${b.skrVersion}`, after: { affectedClients: n } });
  return { published: true, affectedClients: n };
});
