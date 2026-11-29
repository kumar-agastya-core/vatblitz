import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { HttpError } from "@/lib/permissions";

export const GET = route("any", async (c) => db.reportTemplate.findMany({ where: { firmId: c.s.firmId }, orderBy: { name: "asc" } }));

const SECTIONS = ["cash_runway", "margin_by_channel", "cost_ratios", "benchmarking", "anomalies"] as const;
export const POST = route(["admin"], async (c) => {
  const b = z.object({
    id: z.string().optional(), name: z.string().min(1), appliesTo: z.string().default("all"),
    sections: z.array(z.enum(SECTIONS)).min(1, "Mindestens ein Abschnitt erforderlich"), sectionOrder: z.array(z.string()),
    brandingLogoUrl: z.string().nullable().optional(), brandingColor: z.string().nullable().optional(),
    footerDisclaimer: z.string().nullable().optional(), isDefault: z.boolean().default(false), status: z.enum(["active", "draft"]).default("draft"),
  }).parse(await c.req.json());
  if (b.brandingLogoUrl?.startsWith("data:") && b.brandingLogoUrl.length * 0.75 > 2 * 1024 * 1024)
    throw new HttpError(422, "Validierungsfehler", { fieldErrors: { brandingLogoUrl: ["Maximal 2 MB, nur Bilddateien"] } });
  if (b.brandingLogoUrl?.startsWith("data:") && !b.brandingLogoUrl.startsWith("data:image/"))
    throw new HttpError(422, "Validierungsfehler", { fieldErrors: { brandingLogoUrl: ["Nur Bilddateien erlaubt"] } });
  const { id, ...data } = b;
  const before = id ? await db.reportTemplate.findFirst({ where: { id, firmId: c.s.firmId } }) : null;
  if (id && !before) throw new HttpError(404, "Vorlage nicht gefunden");
  if (b.isDefault) await db.reportTemplate.updateMany({ where: { firmId: c.s.firmId }, data: { isDefault: false } });
  const t = id ? await db.reportTemplate.update({ where: { id }, data }) : await db.reportTemplate.create({ data: { ...data, firmId: c.s.firmId } });
  c.audit({ action: id ? "report_template.updated" : "report_template.created", targetRef: `report_template/${t.id}`, before, after: t });
  return t;
});
