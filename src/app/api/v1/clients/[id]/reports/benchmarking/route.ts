import { croute, ALL } from "@/lib/client-route";
import { costRatios, parsePeriod } from "@/lib/reports";
export const GET = croute(ALL, async (c) => costRatios(c.client.id, parsePeriod(c.req.nextUrl.searchParams)));
