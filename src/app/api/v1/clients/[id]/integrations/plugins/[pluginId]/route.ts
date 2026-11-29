import { z } from "zod";
import { db } from "@/lib/db";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { putSecret } from "@/lib/vault";

// pluginId in POST = PluginDefinition.id; in DELETE = ClientPlugin.id (as in the spec table)
export const POST = croute(["admin"], async (c) => {
  const b = z.object({ credentials: z.record(z.string(), z.string()), channelScope: z.string().trim().min(1, "Pflichtfeld").regex(/^[a-z0-9_]+$/, "Ungültiger Wert") }).parse(await c.req.json());
  const d = await db.pluginDefinition.findFirst({ where: { id: c.params.pluginId, firmId: c.s.firmId } });
  if (!d) throw new HttpError(404, "Plugin nicht gefunden");
  const missing = d.requiredCredentials.filter((k) => !b.credentials[k]?.trim());
  if (missing.length) throw new HttpError(422, "Validierungsfehler", { fieldErrors: Object.fromEntries(missing.map((k) => [k, ["Pflichtfeld"]])) }); // fields come from the definition, never hardcoded
  // Channel ownership: exactly one connected plugin may own a sales channel per client (prevents two plugins posting the same sale).
  const owner = await db.clientPlugin.findFirst({ where: { clientId: c.client.id, channelScope: b.channelScope, status: { not: "disconnected" }, NOT: { pluginId: d.id } }, include: { plugin: true } });
  if (owner) throw new HttpError(409, `Kanal ${b.channelScope} ist bereits durch ${owner.plugin.name} belegt`, { conflictingPlugin: owner.plugin.name, channelScope: b.channelScope });
  const ref = await putSecret(c.s.firmId, b.credentials);
  const cp = await db.clientPlugin.upsert({ where: { clientId_pluginId: { clientId: c.client.id, pluginId: d.id } }, update: { credentialsRef: ref, status: "connected", installedVersion: d.version, channelScope: b.channelScope }, create: { clientId: c.client.id, pluginId: d.id, credentialsRef: ref, status: "connected", installedVersion: d.version, channelScope: b.channelScope } });
  c.audit({ action: "plugin.activated", targetRef: `client/${c.client.id}`, after: { plugin: d.slug, channelScope: b.channelScope } });
  return cp;
});
export const DELETE = croute(["admin"], async (c) => {
  const cp = await db.clientPlugin.findFirst({ where: { id: c.params.pluginId, clientId: c.client.id }, include: { plugin: true } });
  if (!cp) throw new HttpError(404, "Plugin nicht gefunden");
  const after = await db.clientPlugin.update({ where: { id: cp.id }, data: { status: "disconnected" } });
  c.audit({ action: "plugin.disconnected", targetRef: `client/${c.client.id}`, after: { plugin: cp.plugin.slug } });
  return after;
});
