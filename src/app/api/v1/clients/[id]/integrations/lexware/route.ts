import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { connectLexware } from "@/lib/sync/engine";
import { lexwareMode } from "@/lib/lexware";

export const GET = croute(ALL, async (c) => {
  const conn = await db.integrationConnection.findUnique({ where: { clientId: c.client.id } });
  const firm = await db.firm.findUniqueOrThrow({ where: { id: c.s.firmId } });
  if (!conn) return { connection: null, mode: lexwareMode() };
  const { credentialsRef, webhookSecret, syncLog, ...safe } = conn; // never expose the vault ref / webhook secret
  const remaining = Math.max(0, conn.syncTotal - conn.syncDone);
  return { mode: lexwareMode(), connection: { ...safe, tierGap: conn.sourceSystem === "lexoffice" && conn.businessFeatures.length > 0 && !conn.businessFeatures.includes("BOOKKEEPING"), stale: !!conn.lastSyncedAt && Date.now() - conn.lastSyncedAt.getTime() > firm.staleSyncThresholdHours * 36e5, backfilling: conn.syncPhase === "queued" || conn.syncPhase === "backfill_recent", etaMinutes: Math.ceil(remaining / 120), webhooks: await db.webhookSubscription.count({ where: { clientId: c.client.id, status: "active" } }) } };
});

// Save a (previously tested) key and run the connect flow: profile -> vault -> webhooks -> backfill enqueued.
export const PUT = croute(["admin"], async (c) => {
  const { apiKey } = z.object({ apiKey: z.string().trim().min(1, "Pflichtfeld") }).parse(await c.req.json());
  try {
    const r = await connectLexware(c.client.id, c.s.firmId, apiKey);
    c.audit({ action: "integration.reauthenticated", targetRef: `client/${c.client.id}`, after: { company: r.profile.companyName, tierGap: r.tierGap } });
    return { connected: true, companyName: r.profile.companyName, tierGap: r.tierGap, nameMismatch: r.nameMismatch, features: r.profile.businessFeatures };
  } catch (e: any) { throw new HttpError(422, e.message ?? "Verbindung fehlgeschlagen"); }
});
