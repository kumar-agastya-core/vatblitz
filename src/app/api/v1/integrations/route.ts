import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { clientWhere } from "@/lib/scope";
export const GET = route("any", async (c) => {
  const firm = await db.firm.findUniqueOrThrow({ where: { id: c.s.firmId } });
  const rows = await db.integrationConnection.findMany({ where: { client: await clientWhere(c.s) }, include: { client: { select: { id: true, name: true } } } });
  const stale = Date.now() - firm.staleSyncThresholdHours * 36e5;
  return { staleSyncThresholdHours: firm.staleSyncThresholdHours, items: rows.map(({ credentialsRef, ...r }) => ({ ...r, stale: !r.lastSyncedAt || r.lastSyncedAt.getTime() < stale })) };
});
