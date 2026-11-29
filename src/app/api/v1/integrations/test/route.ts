import { z } from "zod";
import { route } from "@/lib/api";
import { HttpError } from "@/lib/permissions";
import { adapterFor } from "@/lib/lexware-legacy";
// Onboarding step 4 "Test connection" — stateless; nothing is stored.
export const POST = route(["admin", "bookkeeper"], async (c) => {
  const b = z.object({ sourceSystem: z.enum(["lexoffice", "lexware_desktop"]), credentials: z.record(z.string(), z.string()) }).parse(await c.req.json());
  const r = await adapterFor(b.sourceSystem).testConnection(b.credentials);
  c.audit({ action: "integration.tested", targetRef: `integration/${b.sourceSystem}`, after: { sourceSystem: b.sourceSystem, ok: r.ok } });
  if (!r.ok) throw new HttpError(422, r.error ?? "Verbindung fehlgeschlagen");
  return { ok: true };
});
