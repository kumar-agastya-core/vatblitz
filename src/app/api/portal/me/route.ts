import { db } from "@/lib/db";
import { proute } from "@/lib/portal/api";
export const GET = proute(async (c) => {
  const [client, unread] = await Promise.all([db.client.findUniqueOrThrow({ where: { id: c.clientId }, select: { name: true } }), db.portalMessage.count({ where: { clientId: c.clientId, authorType: "firm", readAt: null } })]);
  return { name: c.u.name, clientName: client.name, unreadMessages: unread };
});
