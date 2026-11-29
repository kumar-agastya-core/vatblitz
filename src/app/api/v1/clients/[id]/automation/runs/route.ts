import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";

export const GET = croute(ALL, async (c) => ({ items: await db.automationRun.findMany({ where: { clientId: c.client.id }, orderBy: { startedAt: "desc" }, take: 50, select: { id: true, trigger: true, status: true, reason: true, summary: true, startedAt: true, durationMs: true } }) }));
