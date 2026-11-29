import { db } from "@/lib/db";
import { route } from "@/lib/api";
export const GET = route(["admin", "reviewer"], async (c) => {
  const us = await db.user.findMany({ where: { firmId: c.s.firmId }, orderBy: { name: "asc" }, include: { assignments: { include: { client: { select: { id: true, name: true } } } } } });
  return us.map(({ passwordHash, assignments, ...u }) => ({ ...u, assignedClientCount: assignments.length, assignedClients: assignments.map((a) => a.client) }));
});
