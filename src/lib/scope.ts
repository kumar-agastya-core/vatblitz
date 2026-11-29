import type { Session } from "./auth";
import { assignedClientIds } from "./permissions";
/** Prisma where-fragment restricting client-scoped rows to the caller's firm (+ assignment for bookkeepers). */
export async function clientScope(s: Session) {
  const ids = await assignedClientIds(s);
  return { client: { firmId: s.firmId, archived: false, ...(ids ? { id: { in: ids } } : {}) } };
}
export const clientWhere = async (s: Session) => (await clientScope(s)).client;
export const REVIEW_ROLES = ["admin", "reviewer"] as const;
