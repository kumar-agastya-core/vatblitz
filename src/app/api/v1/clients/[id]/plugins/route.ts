import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { assertClientAccess, HttpError } from "@/lib/permissions";
import { putSecret } from "@/lib/vault";

export const GET = route("any", async (c) => {
  await assertClientAccess(c.s, c.params.id);
  return db.clientPlugin.findMany({ where: { clientId: c.params.id }, include: { plugin: true } });
});

export const POST = route(["admin", "bookkeeper"], async (c) => {
  await assertClientAccess(c.s, c.params.id, { write: true });
  const b = z.object({ pluginId: z.string(), credentials: z.record(z.string(), z.string()), channelScope: z.string().trim().min(1, "Pflichtfeld").regex(/^[a-z0-9_]+$/, "Ungültiger Wert").optional() }).parse(await c.req.json());
  const d = await db.pluginDefinition.findFirst({ where: { id: b.pluginId, firmId: c.s.firmId } });
  if (!d) throw new HttpError(404, "Plugin nicht gefunden");
  const missing = d.requiredCredentials.filter((k) => !b.credentials[k]);
  if (missing.length) throw new HttpError(422, "Validierungsfehler", { fieldErrors: Object.fromEntries(missing.map((k) => [k, ["Pflichtfeld"]])) });
  const scope = b.channelScope ?? d.defaultChannelScope ?? d.slug;
  const owner = await db.clientPlugin.findFirst({ where: { clientId: c.params.id, channelScope: scope, status: { not: "disconnected" }, NOT: { pluginId: d.id } }, include: { plugin: true } });
  if (owner) throw new HttpError(409, `Kanal ${scope} ist bereits durch ${owner.plugin.name} belegt`, { conflictingPlugin: owner.plugin.name, channelScope: scope });
  const ref = await putSecret(c.s.firmId, b.credentials);
  const cp = await db.clientPlugin.upsert({
    where: { clientId_pluginId: { clientId: c.params.id, pluginId: d.id } },
    update: { credentialsRef: ref, status: "connected", installedVersion: d.version, channelScope: scope },
    create: { clientId: c.params.id, pluginId: d.id, credentialsRef: ref, status: "connected", installedVersion: d.version, channelScope: scope },
  });
  c.audit({ action: "plugin.activated", targetRef: `client/${c.params.id}`, after: { plugin: d.slug } }); // never log credentials
  return cp;
});
