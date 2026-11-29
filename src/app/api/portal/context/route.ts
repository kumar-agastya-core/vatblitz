import { proute } from "@/lib/portal/api";
import { getClientContext } from "@/lib/portal/context";
export const GET = proute(async (c) => getClientContext({ kind: "portal", clientId: c.clientId }, c.clientId));
