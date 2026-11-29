import { croute, ALL } from "@/lib/client-route";
import { usTaxAnalytics } from "@/lib/sync/oss-enrich";

// Amazon US dashboard data: monthly revenue/expense trend plus total sales tax Amazon has already collected and
// remitted as marketplace facilitator (informational — no seller-side filing obligation here, unlike the EU side).
export const GET = croute(ALL, async (c) => usTaxAnalytics(c.client.id));
