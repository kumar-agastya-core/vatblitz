import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";

const ci = (v: string) => ({ contains: v, mode: "insensitive" as const });

// Read-only view of what Lexware has for this client: contacts + posting categories (mirrors kept by the sync engine). "Sync now" refreshes them.
export const GET = croute(ALL, async (c) => {
  const kind = c.req.nextUrl.searchParams.get("kind") === "categories" ? "categories" : "contacts"; const q = (c.req.nextUrl.searchParams.get("q") ?? "").trim();
  if (kind === "contacts") {
    const where = { clientId: c.client.id, ...(q ? { OR: [{ displayName: ci(q) }, { vatId: ci(q) }, { email: ci(q) }] } : {}) };
    const [items, total, last] = await Promise.all([db.contactMirror.findMany({ where, orderBy: { displayName: "asc" }, take: 200 }), db.contactMirror.count({ where: { clientId: c.client.id } }), db.contactMirror.aggregate({ where: { clientId: c.client.id }, _max: { syncedAt: true } })]);
    return { kind, items, total, syncedAt: last._max.syncedAt };
  }
  const where = { clientId: c.client.id, ...(q ? { OR: [{ name: ci(q) }, { groupName: ci(q) }] } : {}) };
  const [items, total, last] = await Promise.all([db.postingCategory.findMany({ where, orderBy: [{ type: "asc" }, { groupName: "asc" }, { name: "asc" }], take: 500 }), db.postingCategory.count({ where: { clientId: c.client.id } }), db.postingCategory.aggregate({ where: { clientId: c.client.id }, _max: { syncedAt: true } })]);
  return { kind, items, total, syncedAt: last._max.syncedAt };
});

export const POST = croute(["admin", "bookkeeper"], async (c) => {
  const { kind } = z.object({ kind: z.enum(["contacts", "categories"]) }).parse(await c.req.json());
  const conn = await db.integrationConnection.findUnique({ where: { clientId: c.client.id } });
  if (!conn || conn.sourceSystem !== "lexoffice" || conn.status === "not_connected") throw new HttpError(409, "Lexware ist nicht verbunden");
  const { ctxFor, syncContacts, syncCategories } = await import("@/lib/sync/engine"); const ctx = await ctxFor(c.client.id);
  const count = kind === "contacts" ? (await syncContacts(ctx), await db.contactMirror.count({ where: { clientId: c.client.id } })) : await syncCategories(ctx);
  c.audit({ action: `directory.sync.${kind}`, targetRef: `client/${c.client.id}`, after: { count } });
  return { synced: count };
});
