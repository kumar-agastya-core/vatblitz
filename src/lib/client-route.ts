import { route, Ctx } from "./api";
import { assertClientAccess } from "./permissions";
import type { Role } from "./auth";
import type { Client } from "@prisma/client";

export const ALL: Role[] = ["admin", "bookkeeper", "reviewer", "read_only"];
export const WRITERS: Role[] = ["admin", "bookkeeper", "reviewer"];
/** Route under /clients/[id]/…: firm-scoped, assignment-checked for bookkeepers, role-gated, audit-logged on writes. */
export function croute(roles: Role[] | "any", fn: (c: Ctx & { client: Client }) => Promise<unknown>) {
  return route(roles, async (c) => fn({ ...c, client: await assertClientAccess(c.s, c.params.id) }));
}
