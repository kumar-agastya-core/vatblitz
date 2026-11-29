import { croute, ALL } from "@/lib/client-route";
import { bwa, comparePeriod, parsePeriod } from "@/lib/reports";
export const GET = croute(ALL, async (c) => {
  const p = parsePeriod(c.req.nextUrl.searchParams); const cp = comparePeriod(p, c.req.nextUrl.searchParams.get("compare"));
  return { current: await bwa(c.client.id, p), compare: cp ? await bwa(c.client.id, cp) : null };
});
