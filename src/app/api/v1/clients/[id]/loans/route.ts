import { z } from "zod";
import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { createLoan } from "@/lib/bank";
import { startOfToday } from "@/lib/dates";
import { isoDate, optionalIsoDate } from "@/lib/validation";

export const GET = croute(ALL, async (c) => db.loan.findMany({ where: { clientId: c.client.id }, orderBy: { startDate: "desc" } }));
export const POST = croute(["admin", "bookkeeper"], async (c) => {
  const b = z.object({ lenderName: z.string().min(1), originalAmount: z.number().positive(), interestRate: z.number().min(0).max(100), startDate: isoDate, termMonths: z.number().int().min(1).max(600), nextPaymentDate: optionalIsoDate }).parse(await c.req.json());
  const next = b.nextPaymentDate ? new Date(b.nextPaymentDate) : null;
  if (next && next < startOfToday()) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { nextPaymentDate: ["Muss heute oder in der Zukunft liegen"] } }); // past dates rejected, never left stale
  const loan = await createLoan(c.client.id, c.s.userId, { ...b, startDate: new Date(b.startDate), nextPaymentDate: next });
  c.audit({ action: "loan.created", targetRef: `client/${c.client.id}`, after: { lender: loan.lenderName, amount: Number(loan.originalAmount) } });
  return loan;
});
