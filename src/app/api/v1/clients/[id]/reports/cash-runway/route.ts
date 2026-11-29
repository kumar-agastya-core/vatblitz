import { croute, ALL } from "@/lib/client-route";
import { cashRunway } from "@/lib/reports";
export const GET = croute(ALL, async (c) => cashRunway(c.client.id));
