import { db } from "@/lib/db";
import { route } from "@/lib/api";
export const GET = route(["admin"], async (c) => {
  const sp = c.req.nextUrl.searchParams; const where: any = { firmId: c.s.firmId };
  if (sp.get("userId")) where.userId = sp.get("userId");
  if (sp.get("action")) where.action = { in: sp.get("action")!.split(",") };
  if (sp.get("from") || sp.get("to")) where.createdAt = { ...(sp.get("from") ? { gte: new Date(sp.get("from")!) } : {}), ...(sp.get("to") ? { lte: new Date(sp.get("to")!) } : {}) };
  const [total, items] = await Promise.all([db.activityLogEntry.count({ where }), db.activityLogEntry.findMany({ where, orderBy: { createdAt: "desc" }, skip: (c.page - 1) * c.pageSize, take: c.pageSize })]);
  const users = await db.user.findMany({ where: { firmId: c.s.firmId }, select: { id: true, name: true } });
  // Resolve target_ref ("client/<id>") to a display name so the UI never shows raw IDs.
  const ids = (kind: string) => [...new Set(items.filter((i) => i.targetRef.startsWith(kind + "/")).map((i) => i.targetRef.split("/")[1]))];
  const [cl, us, ac, pl, dl, ex, ig, rt] = await Promise.all([
    db.client.findMany({ where: { firmId: c.s.firmId, id: { in: ids("client") } }, select: { id: true, name: true } }),
    db.user.findMany({ where: { firmId: c.s.firmId, id: { in: ids("user") } }, select: { id: true, name: true } }),
    db.accountTemplate.findMany({ where: { firmId: c.s.firmId, id: { in: ids("account_template") } }, select: { id: true, accountNumber: true, accountNameDe: true } }),
    db.pluginDefinition.findMany({ where: { firmId: c.s.firmId, id: { in: ids("plugin") } }, select: { id: true, name: true } }),
    db.deadline.findMany({ where: { client: { firmId: c.s.firmId }, id: { in: ids("deadline") } }, select: { id: true, client: { select: { name: true } } } }),
    db.exception.findMany({ where: { client: { firmId: c.s.firmId }, id: { in: ids("exception") } }, select: { id: true, client: { select: { name: true } } } }),
    db.integrationConnection.findMany({ where: { client: { firmId: c.s.firmId }, id: { in: ids("integration") } }, select: { id: true, client: { select: { name: true } } } }),
    db.reportTemplate.findMany({ where: { firmId: c.s.firmId, id: { in: ids("report_template") } }, select: { id: true, name: true } }),
  ]);
  const nameOf = (ref: string): string | null => {
    const [k, id] = ref.split("/");
    switch (k) {
      case "client": return cl.find((x) => x.id === id)?.name ?? null;
      case "user": return us.find((x) => x.id === id)?.name ?? null;
      case "account_template": { const a = ac.find((x) => x.id === id); return a ? `${a.accountNumber} ${a.accountNameDe}` : null; }
      case "plugin": return pl.find((x) => x.id === id)?.name ?? null;
      case "deadline": return dl.find((x) => x.id === id)?.client.name ?? null;
      case "exception": return ex.find((x) => x.id === id)?.client.name ?? null;
      case "integration": return ig.find((x) => x.id === id)?.client.name ?? null;
      case "report_template": return rt.find((x) => x.id === id)?.name ?? null;
      case "skr": return id;
      default: return null;
    }
  };
  return { total, page: c.page, pageSize: c.pageSize, items: items.map((i) => ({ ...i, userName: users.find((u) => u.id === i.userId)?.name ?? "–", targetName: nameOf(i.targetRef) })) };
});
