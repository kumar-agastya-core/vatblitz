import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";

export const GET = croute(ALL, async (c) => {
  const reports = await db.ossReport.findMany({ where: { clientId: c.client.id }, include: { lines: true }, orderBy: { periodStart: "desc" } });
  return reports.map((r) => ({ ...r, lines: r.lines.map((l) => ({ ...l, vatRate: Number(l.vatRate), netAmount: Number(l.netAmount), vatAmount: Number(l.vatAmount) })) }));
});
