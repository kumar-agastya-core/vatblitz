import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { isoDate, optionalIsoDate } from "@/lib/validation";

export const GET = croute(ALL, async (c) => {
  const [profiles, conn] = await Promise.all([db.vatProfile.findMany({ where: { clientId: c.client.id }, orderBy: { effectiveFrom: "desc" } }), db.integrationConnection.findUnique({ where: { clientId: c.client.id } })]);
  const cur = profiles.find((p) => !p.effectiveTo);
  // Lexware only knows "now": a disagreement is flagged, never auto-overwritten on either side.
  return { profiles, lexwareDrift: conn?.smallBusiness !== null && conn?.smallBusiness !== undefined && !!cur && cur.kleinunternehmer !== conn.smallBusiness ? { lexware: conn.smallBusiness, ours: cur.kleinunternehmer } : null };
});
export const POST = croute(["admin"], async (c) => {
  const b = z.object({ filingFrequency: z.enum(["monthly", "quarterly", "annual"]), kleinunternehmer: z.boolean(), effectiveFrom: isoDate, effectiveTo: optionalIsoDate, standardRate: z.number().default(19), reducedRate: z.number().default(7) }).parse(await c.req.json());
  const from = new Date(b.effectiveFrom), to = b.effectiveTo ? new Date(b.effectiveTo) : null; if (to && to < from) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { effectiveTo: ["Ende liegt vor dem Beginn"] } });
  const existing = await db.vatProfile.findMany({ where: { clientId: c.client.id } }); let close: string | null = null;
  for (const e of existing) {
    if (!e.effectiveTo && e.effectiveFrom < from) { close = e.id; continue; } // open-ended current profile is closed the day before the new one starts
    const eEnd = e.effectiveTo?.getTime() ?? Infinity, nEnd = to?.getTime() ?? Infinity;
    if (e.effectiveFrom.getTime() <= nEnd && from.getTime() <= eEnd) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { effectiveFrom: [`Zeiträume überschneiden sich: ${e.effectiveFrom.toISOString().slice(0, 10)} / ${e.effectiveTo?.toISOString().slice(0, 10) ?? "–"}`] } });
  }
  if (close) await db.vatProfile.update({ where: { id: close }, data: { effectiveTo: new Date(from.getTime() - 864e5) } });
  const p = await db.vatProfile.create({ data: { clientId: c.client.id, ...b, effectiveFrom: from, effectiveTo: to } });
  c.audit({ action: "vat_profile.added", targetRef: `client/${c.client.id}`, after: { from: b.effectiveFrom, kleinunternehmer: b.kleinunternehmer } });
  return p;
});
