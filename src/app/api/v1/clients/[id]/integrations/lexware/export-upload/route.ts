import { z } from "zod";
import { croute } from "@/lib/client-route";
import { ingestLexwareExports } from "@/lib/automation/lexwareIngest";

// Receives the two export ZIPs directly from the VatBlitz Chrome extension
// (base64-encoded). The extension fetched them itself from Lexware using the
// user's own browser session -- no server-side browser involved in this
// path, which is why it's the preferred route over the CDP-based job
// (lexware_browser_export) whenever the extension is installed.
const body = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  buchungsstapelZipBase64: z.string().min(1),
  kontoumsaetzeZipBase64: z.string().min(1),
});

export const POST = croute(["admin", "bookkeeper"], async (c) => {
  const { month, buchungsstapelZipBase64, kontoumsaetzeZipBase64 } = body.parse(await c.req.json());
  const result = await ingestLexwareExports(
    c.client.id,
    Buffer.from(buchungsstapelZipBase64, "base64"),
    Buffer.from(kontoumsaetzeZipBase64, "base64"),
  );
  c.audit({ action: "lexware.export_sync.uploaded", targetRef: `client/${c.client.id}`, after: { month, ...result } });
  return { status: "done", month, ...result };
});
