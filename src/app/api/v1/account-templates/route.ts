import { db } from "@/lib/db";
import { route } from "@/lib/api";

export const GET = route("any", async (c) => {
  const skr = c.req.nextUrl.searchParams.get("skrVersion") ?? "SKR03";
  const rows = await db.accountTemplate.findMany({ where: { firmId: c.s.firmId, skrVersion: skr as any }, orderBy: { accountNumber: "asc" } });
  return rows.map((r) => ({ ...r, untagged: r.behavioralTag === null }));
});
