import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";

export const GET = route("any", async (c) => {
  const defs = await db.pluginDefinition.findMany({ where: { firmId: c.s.firmId }, include: { clientPlugins: { where: { client: { firmId: c.s.firmId } }, select: { installedVersion: true, clientId: true } } }, orderBy: { name: "asc" } });
  return defs.map(({ clientPlugins, ...d }) => ({ ...d, clientCount: clientPlugins.length, clientsOnOlderVersion: clientPlugins.filter((x) => x.installedVersion !== d.version).length }));
});

export const POST = route(["admin"], async (c) => {
  const b = z.object({
    slug: z.string().regex(/^[a-z0-9-]+$/), name: z.string().min(1), description: z.string().default(""),
    category: z.enum(["ecommerce", "pos", "payments", "saas_billing"]), version: z.string().regex(/^\d+\.\d+\.\d+$/),
    status: z.enum(["active", "beta", "deprecated"]).default("beta"),
    requiredCredentials: z.array(z.string()), outputContractVersion: z.string(), defaultChannelScope: z.string().regex(/^[a-z0-9_]+$/).optional(),
  }).parse(await c.req.json());
  const p = await db.pluginDefinition.create({ data: { ...b, firmId: c.s.firmId } });
  c.audit({ action: "plugin.registered", targetRef: `plugin/${p.id}`, after: b });
  return p;
});
