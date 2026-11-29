import { croute, ALL } from "@/lib/client-route";
import { ossAnalytics } from "@/lib/sync/oss-enrich";

// Monthly sales/fees/refunds trend, sales-by-country-and-rate, and a live OSS quarter×country×rate matrix —
// computed from every amazon-finances line on file, not gated on classification completeness (that gate is
// /oss/generate's job; this is the reporting view, same split third-party Amazon bookkeeping tools make between
// an always-available overview and a once-classification-is-clean filing export).
export const GET = croute(ALL, async (c) => ossAnalytics(c.client.id));
