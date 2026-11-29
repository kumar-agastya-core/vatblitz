import { z } from "zod";
import { db } from "@/lib/db";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { ossReviewSummary } from "@/lib/sync/oss-enrich";

// Union OSS returns are filed per CALENDAR QUARTER (not the client's own domestic filing frequency, which can be
// monthly/quarterly/annual and is a separate thing — see VatProfile.filingFrequency) — this endpoint is
// deliberately quarter-only, not reusing the client's VatProfile cadence, because that would silently misfile.
const quarterRange = (year: number, quarter: number) => {
  const startMonth = (quarter - 1) * 3; // 0-based
  return { start: new Date(Date.UTC(year, startMonth, 1)), end: new Date(Date.UTC(year, startMonth + 3, 0)) };
};

// admin-only: generating the filing artifact is the same trust level as editing the VAT profile itself (CAN.vat).
export const POST = croute(["admin"], async (c) => {
  const b = z.object({ year: z.number().int().min(2020).max(2100), quarter: z.number().int().min(1).max(4) }).parse(await c.req.json());
  const summary = await ossReviewSummary(c.client.id);
  if (!summary.readyToGenerate) throw new HttpError(409, "Es gibt noch nicht klassifizierte Zeilen — bitte zuerst alle Ausnahmen in der OSS-Prüfung auflösen.", { unresolvedCount: summary.unresolvedCount });
  const { start, end } = quarterRange(b.year, b.quarter);
  const lines = await db.pluginSettlementLine.findMany({
    where: { batch: { clientId: c.client.id, clientPlugin: { plugin: { slug: "amazon-finances-de" } }, periodStart: { gte: start }, periodEnd: { lte: end } }, ossClassification: "oss_reportable" },
  });
  if (!lines.length) throw new HttpError(422, "Keine OSS-pflichtigen Zeilen in diesem Zeitraum.");
  const byKey = new Map<string, { countryOfConsumption: string; vatRate: number; netAmount: number; vatAmount: number; lineCount: number }>();
  for (const l of lines) {
    const country = l.countryOfConsumption!; const rate = Number(l.vatRate ?? 0);
    const key = `${country}:${rate}`;
    const cur = byKey.get(key) ?? { countryOfConsumption: country, vatRate: rate, netAmount: 0, vatAmount: 0, lineCount: 0 };
    cur.netAmount += Number(l.amount); cur.vatAmount += Number(l.vatAmount ?? Number(l.amount) * rate / 100); cur.lineCount++;
    byKey.set(key, cur);
  }
  const report = await db.ossReport.upsert({
    where: { clientId_periodStart_periodEnd: { clientId: c.client.id, periodStart: start, periodEnd: end } },
    update: { status: "final", generatedAt: new Date(), generatedByUserId: c.s.userId, lines: { deleteMany: {}, create: [...byKey.values()].map((v) => ({ countryOfConsumption: v.countryOfConsumption, vatRate: v.vatRate, netAmount: Math.round(v.netAmount * 100) / 100, vatAmount: Math.round(v.vatAmount * 100) / 100, lineCount: v.lineCount })) } },
    create: { clientId: c.client.id, periodStart: start, periodEnd: end, status: "final", generatedAt: new Date(), generatedByUserId: c.s.userId, lines: { create: [...byKey.values()].map((v) => ({ countryOfConsumption: v.countryOfConsumption, vatRate: v.vatRate, netAmount: Math.round(v.netAmount * 100) / 100, vatAmount: Math.round(v.vatAmount * 100) / 100, lineCount: v.lineCount })) } },
    include: { lines: true },
  });
  c.audit({ action: "oss_report.generated", targetRef: `client/${c.client.id}`, after: { periodStart: start, periodEnd: end, countries: report.lines.length } });
  return report;
});
