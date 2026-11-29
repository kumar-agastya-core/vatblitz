import { croute, ALL } from "@/lib/client-route";
import { listReview } from "@/lib/automation/review";
export const GET = croute(ALL, async (c) => ({ items: listReview(c.client.id) }));
