import { db } from "@/lib/db";
import { croute, ALL } from "@/lib/client-route";
import { connectBank } from "@/lib/bank";
export const GET = croute(ALL, async (c) => db.bankAccount.findMany({ where: { clientId: c.client.id } }));
export const POST = croute(["admin"], async (c) => {
  const acc = await connectBank(c.client.id);
  c.audit({ action: "bank.connected", targetRef: `client/${c.client.id}`, after: { provider: acc.provider } });
  return acc;
});
