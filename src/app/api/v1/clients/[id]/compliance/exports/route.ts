import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
export const GET = croute(ALL, async (c) => {
  const [jobs, users] = await Promise.all([db.exportJob.findMany({ where: { clientId: c.client.id }, orderBy: { createdAt: "desc" } }), db.user.findMany({ where: { firmId: c.s.firmId }, select: { id: true, name: true } })]);
  return jobs.map(({ filePath, ...j }) => ({ ...j, requestedBy: users.find((u) => u.id === j.requestedByUserId)?.name ?? "–", clientName: c.client.name }));
});
