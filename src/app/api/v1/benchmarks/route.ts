import { db } from "@/lib/db";
import { route } from "@/lib/api";
export const GET = route("any", async (c) => {
  const sp = c.req.nextUrl.searchParams; const where: any = { cohortSize: { gte: 5 } }; // anonymity floor, server-side
  for (const [q, f] of [["industryTag", "industryTag"], ["sizeBand", "sizeBand"], ["legalForm", "legalForm"], ["metric", "metric"]]) if (sp.get(q)) where[f] = sp.get(q);
  return db.benchmarkSnapshot.findMany({ where, orderBy: [{ periodYear: "asc" }, { periodMonth: "asc" }] });
});
