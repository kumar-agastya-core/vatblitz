import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";

/** Pending approvals of one client: new-vendor proposals + contact-enrichment suggestions (the "needs manual review" list is its own endpoint). */
export const GET = croute(ALL, async (c) => {
  const [vendors, enrichments] = await Promise.all([
    db.contactCreationRequest.findMany({ where: { clientId: c.client.id, status: "pending" }, orderBy: { createdAt: "desc" } }),
    db.contactEnrichmentSuggestion.findMany({ where: { clientId: c.client.id, status: "pending" }, orderBy: { createdAt: "desc" } }),
  ]);
  return { vendors, enrichments, counts: { vendors: vendors.length, enrichments: enrichments.length } };
});
