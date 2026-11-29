// Client-side rollup from a monthly series into quarterly/annual, so the backend only ever computes month
// granularity (oss-enrich.ts's monthlyTotals) and every "monthly / quarterly / annual" filter in the UI is just a
// regrouping of the same payload — no extra round-trip per filter change.
export type Granularity = "month" | "quarter" | "year";

export function periodKey(month: string, g: Granularity): string {
  if (g === "month") return month;
  const [y, m] = month.split("-").map(Number);
  if (g === "quarter") return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
  return String(y);
}

/** Rolls up any array of {month: "YYYY-MM", ...numericFields} into the requested granularity, summing every
 *  numeric field except `month` itself (which becomes `period`). Field order of the first row is preserved. */
export function rollupMonthly<T extends { month: string }>(rows: T[], g: Granularity): Array<{ period: string } & Omit<T, "month">> {
  if (g === "month") return rows.map(({ month, ...rest }) => ({ period: month, ...rest })) as any;
  const keys = rows.length ? Object.keys(rows[0]).filter((k) => k !== "month") : [];
  const map = new Map<string, Record<string, number>>();
  for (const row of rows) {
    const period = periodKey(row.month, g);
    const cur = map.get(period) ?? Object.fromEntries(keys.map((k) => [k, 0]));
    for (const k of keys) cur[k] = Math.round(((cur[k] ?? 0) + Number((row as any)[k] ?? 0)) * 100) / 100;
    map.set(period, cur);
  }
  return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([period, vals]) => ({ period, ...vals })) as any;
}

/** Inclusive [from, to] calendar-date bounds (YYYY-MM-DD) for one bucket key at the given granularity - e.g.
 *  ("2026-09", "month") -> the whole of September, ("2026-Q3", "quarter") -> Jul 1 - Sep 30, ("2026", "year") ->
 *  the whole year. Used to turn a UI period filter into a server-side date-range query (delivery-export route). */
export function bucketDateRange(bucket: string, g: Granularity): { from: string; to: string } {
  const pad = (n: number) => String(n).padStart(2, "0");
  if (g === "year") { const y = Number(bucket); return { from: `${y}-01-01`, to: `${y}-12-31` }; }
  if (g === "quarter") {
    const [yStr, qStr] = bucket.split("-Q"); const y = Number(yStr); const q = Number(qStr);
    const startMonth = (q - 1) * 3 + 1; const endMonth = startMonth + 2;
    const lastDay = new Date(y, endMonth, 0).getDate();
    return { from: `${y}-${pad(startMonth)}-01`, to: `${y}-${pad(endMonth)}-${pad(lastDay)}` };
  }
  const [y, m] = bucket.split("-").map(Number); // month: bucket is already "YYYY-MM"
  const lastDay = new Date(y, m, 0).getDate();
  return { from: `${bucket}-01`, to: `${bucket}-${pad(lastDay)}` };
}
