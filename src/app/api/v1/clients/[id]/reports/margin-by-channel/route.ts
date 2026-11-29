import { croute, ALL } from "@/lib/client-route";
import { marginByChannel, parsePeriod } from "@/lib/reports";
export const GET = croute(ALL, async (c) => marginByChannel(c.client.id, parsePeriod(c.req.nextUrl.searchParams)));
