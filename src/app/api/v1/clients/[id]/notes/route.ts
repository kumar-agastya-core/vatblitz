import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL, WRITERS } from "@/lib/client-route";

export const GET = croute(ALL, async (c) => {
  const [notes, users] = await Promise.all([db.clientNote.findMany({ where: { clientId: c.client.id }, orderBy: [{ pinned: "desc" }, { createdAt: "desc" }] }), db.user.findMany({ where: { firmId: c.s.firmId, status: "active" }, select: { id: true, name: true } })]);
  return { users, items: notes.map((n) => ({ ...n, author: users.find((u) => u.id === n.authorUserId)?.name ?? "–" })) };
});
export const POST = croute(WRITERS, async (c) => {
  const { content } = z.object({ content: z.string().trim().min(1).max(5000) }).parse(await c.req.json());
  const users = await db.user.findMany({ where: { firmId: c.s.firmId, status: "active" } });
  const mentioned = users.filter((u) => content.toLowerCase().includes("@" + u.name.toLowerCase())).map((u) => u.id); // "@Ben Buchhalter"
  const n = await db.clientNote.create({ data: { clientId: c.client.id, authorUserId: c.s.userId, content, mentionedUserIds: mentioned } });
  c.audit({ action: "note.added", targetRef: `client/${c.client.id}`, after: { mentions: mentioned.length } });
  return n;
});
