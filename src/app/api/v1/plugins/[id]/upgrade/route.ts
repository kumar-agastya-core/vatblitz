import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { HttpError } from "@/lib/permissions";

// Upgrade every client's installation of this plugin to the current registry version.
export const POST = route(["admin"], async (c) => {
  const p = await db.pluginDefinition.findFirst({ where: { id: c.params.id, firmId: c.s.firmId } });
  if (!p) throw new HttpError(404, "Plugin nicht gefunden");
  const r = await db.clientPlugin.updateMany({ where: { pluginId: p.id, client: { firmId: c.s.firmId }, NOT: { installedVersion: p.version } }, data: { installedVersion: p.version } });
  c.audit({ action: "plugin.upgraded", targetRef: `plugin/${p.id}`, after: { version: p.version, clients: r.count } });
  return { upgraded: r.count, version: p.version };
});
