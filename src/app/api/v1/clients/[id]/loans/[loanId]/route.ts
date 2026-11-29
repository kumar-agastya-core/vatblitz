import { z } from "zod";
import { db } from "@/lib/db";
import { croute } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { startOfToday } from "@/lib/dates";
import { optionalIsoDate } from "@/lib/validation";
export const PATCH = croute(["admin", "bookkeeper"], async (c) => {
  const b = z.object({ lenderName: z.string().min(1), interestRate: z.number().min(0).max(100), nextPaymentDate: optionalIsoDate, status: z.enum(["active", "paid_off"]) }).partial().parse(await c.req.json());
  const before = await db.loan.findFirst({ where: { id: c.params.loanId, clientId: c.client.id } });
  if (!before) throw new HttpError(404, "Darlehen nicht gefunden");
  if (b.nextPaymentDate && new Date(b.nextPaymentDate) < startOfToday()) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { nextPaymentDate: ["Muss heute oder in der Zukunft liegen"] } });
  const after = await db.loan.update({ where: { id: before.id }, data: { ...b, nextPaymentDate: b.nextPaymentDate === undefined ? undefined : b.nextPaymentDate ? new Date(b.nextPaymentDate) : null } as never });
  c.audit({ action: "loan.updated", targetRef: `client/${c.client.id}`, before: { lender: before.lenderName, status: before.status }, after: { lender: after.lenderName, status: after.status } });
  return after;
});
