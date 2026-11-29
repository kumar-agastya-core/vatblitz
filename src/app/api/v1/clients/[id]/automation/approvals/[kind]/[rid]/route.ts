import { z } from "zod";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { approveEnrichment, approveVendor, rejectEnrichment, rejectVendor } from "@/lib/automation/approvals";

const body = z.object({
  action: z.enum(["approve", "reject"]),
  fields: z.array(z.string()).optional(),
  edits: z.object({ name: z.string().min(3).max(200), vatId: z.string().max(30).nullable(), taxNumber: z.string().max(30).nullable(), street: z.string().max(200).nullable(), zip: z.string().max(20).nullable(), city: z.string().max(100).nullable(), email: z.string().max(200).nullable(), phone: z.string().max(60).nullable() }).partial().optional(),
});

export const POST = croute(["admin", "bookkeeper", "reviewer"], async (c) => {
  const { kind, rid } = c.params; const b = body.parse(await c.req.json());
  if (kind !== "vendor" && kind !== "enrichment") throw new HttpError(404, "Nicht gefunden");
  let out: unknown;
  if (kind === "vendor") out = b.action === "approve" ? await approveVendor(c.client.id, rid, c.s.userId, b.edits) : (await rejectVendor(c.client.id, rid, c.s.userId), { rejected: true });
  else out = b.action === "approve" ? await approveEnrichment(c.client.id, rid, b.fields) : (await rejectEnrichment(c.client.id, rid), { rejected: true });
  c.audit({ action: `approvals.${kind}.${b.action}`, targetRef: `client/${c.client.id}`, after: { id: rid, ...(b.fields ? { fields: b.fields } : {}) } });
  return out;
});
