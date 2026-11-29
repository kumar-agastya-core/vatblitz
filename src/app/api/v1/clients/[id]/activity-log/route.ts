import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { decorateEntries } from "@/lib/activity";
export const GET = croute(ALL, async (c) => {
  const where = { firmId: c.s.firmId, clientId: c.client.id }; const [total, items] = await Promise.all([db.activityLogEntry.count({ where }), db.activityLogEntry.findMany({ where, orderBy: { createdAt: "desc" }, skip: (c.page - 1) * c.pageSize, take: c.pageSize })]);
  return { total, page: c.page, pageSize: c.pageSize, items: await decorateEntries(c.s.firmId, items) };
});
