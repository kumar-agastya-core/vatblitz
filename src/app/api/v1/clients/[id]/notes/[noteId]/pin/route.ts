import { z } from "zod";
import { db } from "@/lib/db";
import { croute, WRITERS } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
export const PATCH = croute(WRITERS, async (c) => {
  const { pinned } = z.object({ pinned: z.boolean() }).parse(await c.req.json());
  const n = await db.clientNote.findFirst({ where: { id: c.params.noteId, clientId: c.client.id } });
  if (!n) throw new HttpError(404, "Notiz nicht gefunden");
  if (pinned) await db.clientNote.updateMany({ where: { clientId: c.client.id, pinned: true }, data: { pinned: false } }); // one handoff note per client
  const after = await db.clientNote.update({ where: { id: n.id }, data: { pinned } });
  c.audit({ action: pinned ? "note.pinned" : "note.unpinned", targetRef: `client/${c.client.id}` });
  return after;
});
