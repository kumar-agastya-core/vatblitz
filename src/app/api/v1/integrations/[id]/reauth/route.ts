import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { assertClientAccess, HttpError } from "@/lib/permissions";
import { adapterFor } from "@/lib/lexware-legacy";
import { putSecret } from "@/lib/vault";
import { connectLexware } from "@/lib/sync/engine";
export const POST = route(["admin", "bookkeeper"], async (c) => {
  const conn = await db.integrationConnection.findFirst({ where: { id: c.params.id, client: { firmId: c.s.firmId } } });
  if (!conn) throw new HttpError(404, "Verbindung nicht gefunden");
  await assertClientAccess(c.s, conn.clientId, { write: true });
  const { credentials } = z.object({ credentials: z.record(z.string(), z.string()) }).parse(await c.req.json());
  if (conn.sourceSystem === "lexoffice" && credentials.apiKey) {
    try { await connectLexware(conn.clientId, c.s.firmId, credentials.apiKey); } catch (e: any) { await db.integrationConnection.update({ where: { id: conn.id }, data: { status: "needs_reauth", lastError: e.message } }); throw new HttpError(422, e.message ?? "Anmeldung fehlgeschlagen"); }
    c.audit({ action: "integration.reauthenticated", targetRef: `integration/${conn.id}`, clientId: conn.clientId });
    return { ok: true };
  }
  const r = await adapterFor(conn.sourceSystem).testConnection(credentials);
  // Failed re-auth keeps needs_reauth; never silently flips to connected.
  const after = await db.integrationConnection.update({ where: { id: conn.id },
    data: r.ok ? { status: "connected", lastError: null, credentialsRef: await putSecret(c.s.firmId, credentials) } : { status: "needs_reauth", lastError: r.error } });
  c.audit({ action: r.ok ? "integration.reauthenticated" : "integration.reauth_failed", targetRef: `integration/${conn.id}`, before: { status: conn.status }, after: { status: after.status } });
  if (!r.ok) throw new HttpError(422, r.error ?? "Anmeldung fehlgeschlagen");
  const { credentialsRef, ...safe } = after; return safe;
});
