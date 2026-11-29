import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
export const GET = croute(ALL, async (c) => {
  const l = await db.loan.findFirst({ where: { id: c.params.loanId, clientId: c.client.id }, include: { payments: { orderBy: { dueDate: "asc" } } } });
  if (!l) throw new HttpError(404, "Darlehen nicht gefunden");
  return l.payments;
});
