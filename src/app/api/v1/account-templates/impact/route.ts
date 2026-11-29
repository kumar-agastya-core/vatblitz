import { db } from "@/lib/db";
import { route } from "@/lib/api";
// Affected client count shown in the publish confirmation modal.
export const GET = route("any", async (c) => {
  const skr = c.req.nextUrl.searchParams.get("skrVersion") ?? "SKR03";
  return { skrVersion: skr, affectedClients: await db.client.count({ where: { firmId: c.s.firmId, archived: false, skrVersion: skr as any } }) };
});
