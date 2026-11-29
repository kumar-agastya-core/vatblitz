import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";

// EU member states this classifier supports today (see eu-vat.ts's EU_COUNTRIES) — kept in sync manually since this
// is an input-validation list, not business logic.
const VAT_COUNTRIES = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"] as const;

export const GET = croute(ALL, async (c) => {
  return db.vatRegistration.findMany({ where: { clientId: c.client.id }, orderBy: [{ country: "asc" }, { effectiveFrom: "desc" }] });
});

// admin-only, matching CAN.vat in can.ts — the same permission that already gates the VAT profile itself.
export const POST = croute(["admin"], async (c) => {
  const b = z.object({
    country: z.enum(VAT_COUNTRIES),
    type: z.enum(["domestic", "oss_union", "oss_import", "local_fba"]),
    vatNumber: z.string().trim().optional(),
    effectiveFrom: z.string().refine((s) => !isNaN(Date.parse(s)), "Ungültiges Datum"),
    effectiveTo: z.string().nullable().optional(),
  }).parse(await c.req.json());
  const row = await db.vatRegistration.create({ data: { clientId: c.client.id, country: b.country, type: b.type, vatNumber: b.vatNumber || null, effectiveFrom: new Date(b.effectiveFrom), effectiveTo: b.effectiveTo ? new Date(b.effectiveTo) : null, source: "declared" } });
  c.audit({ action: "vat_registration.created", targetRef: `client/${c.client.id}`, after: { country: b.country, type: b.type } });
  return row;
});
