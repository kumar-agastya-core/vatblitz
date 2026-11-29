import { db } from "./db";

/** Resolve target_ref ("client/<id>") to display names so no UI ever shows a raw id. */
export async function decorateEntries<T extends { userId: string; targetRef: string }>(firmId: string, items: T[]) {
  const ids = (kind: string) => [...new Set(items.filter((i) => i.targetRef.startsWith(kind + "/")).map((i) => i.targetRef.split("/")[1]))];
  const [users, cl, us, ac, pl, dl, ex, ig, rt] = await Promise.all([
    db.user.findMany({ where: { firmId }, select: { id: true, name: true } }),
    db.client.findMany({ where: { firmId, id: { in: ids("client") } }, select: { id: true, name: true } }),
    db.user.findMany({ where: { firmId, id: { in: ids("user") } }, select: { id: true, name: true } }),
    db.accountTemplate.findMany({ where: { firmId, id: { in: ids("account_template") } }, select: { id: true, accountNumber: true, accountNameDe: true } }),
    db.pluginDefinition.findMany({ where: { firmId, id: { in: ids("plugin") } }, select: { id: true, name: true } }),
    db.deadline.findMany({ where: { client: { firmId }, id: { in: ids("deadline") } }, select: { id: true, client: { select: { name: true } } } }),
    db.exception.findMany({ where: { client: { firmId }, id: { in: ids("exception") } }, select: { id: true, client: { select: { name: true } } } }),
    db.integrationConnection.findMany({ where: { client: { firmId }, id: { in: ids("integration") } }, select: { id: true, client: { select: { name: true } } } }),
    db.reportTemplate.findMany({ where: { firmId, id: { in: ids("report_template") } }, select: { id: true, name: true } }),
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
  return items.map((i) => ({ ...i, userName: users.find((u) => u.id === i.userId)?.name ?? "–", targetName: nameOf(i.targetRef) }));
}
