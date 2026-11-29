import { z } from "zod";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { lexwareFor } from "@/lib/lexware";

// GET /v1/profile with the candidate key; nothing is stored. Must succeed before the key can be saved.
export const POST = croute(["admin"], async (c) => {
  const { apiKey } = z.object({ apiKey: z.string().trim().min(1, "Pflichtfeld") }).parse(await c.req.json());
  try {
    const p = await lexwareFor(apiKey, c.client.id).profile();
    c.audit({ action: "integration.tested", targetRef: `client/${c.client.id}`, after: { ok: true } });
    return { ok: true, companyName: p.companyName, taxType: p.taxType, smallBusiness: p.smallBusiness, businessFeatures: p.businessFeatures, tierGap: !p.businessFeatures.includes("BOOKKEEPING"), nameMismatch: p.companyName.trim().toLowerCase() !== c.client.name.trim().toLowerCase() };
  } catch (e: any) { throw new HttpError(422, e.message ?? "Verbindung fehlgeschlagen"); }
});
