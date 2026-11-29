import { db } from "./db";
import type { Role, Session } from "./auth";

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) { super(message); }
}

/** Bookkeepers act only on assigned clients; admin/reviewer on all. Always firm-scoped. */
export async function assertClientAccess(s: Session, clientId: string, _opts: { write?: boolean } = {}) {
  const client = await db.client.findFirst({ where: { id: clientId, firmId: s.firmId } });
  if (!client) throw new HttpError(404, "Mandant nicht gefunden");
  if (s.role === "bookkeeper") {
    const a = await db.clientAssignment.findFirst({ where: { clientId, userId: s.userId } });
    if (!a) throw new HttpError(403, "Mandant ist Ihnen nicht zugewiesen");
  }
  return client;
}

export function requireRole(s: Session, roles: Role[]) {
  if (!roles.includes(s.role)) throw new HttpError(403, "Keine Berechtigung");
}

export async function assignedClientIds(s: Session): Promise<string[] | null> {
  if (s.role !== "bookkeeper") return null;
  const rows = await db.clientAssignment.findMany({ where: { userId: s.userId, firmId: s.firmId } });
  return rows.map((r) => r.clientId);
}
